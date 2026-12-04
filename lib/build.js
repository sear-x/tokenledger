'use strict';
// Reads Claude Code session logs and renders the one-file HTML page.
// Logs are only read, one line at a time. Message text is never kept or written.
const fs = require('fs'), path = require('path'), os = require('os');
const agg = require('./aggregate');
const rates = require('./rates');

// Where Claude Code keeps its logs, in the order we look. Folders that do not exist
// are skipped; the same folder reached twice (for example through a link) counts once.
function candidateRoots(env, home) {
  env = env || process.env; home = home || os.homedir();
  const out = [];
  if (env.CLAUDE_CONFIG_DIR) for (const d of String(env.CLAUDE_CONFIG_DIR).split(',')) if (d.trim()) out.push(path.join(d.trim(), 'projects'));
  out.push(path.join(home, '.claude', 'projects'), path.join(home, '.config', 'claude', 'projects'));
  return out;
}
function discoverRoots(env, home) {
  const tried = [], found = [], seen = new Set();
  for (const c of candidateRoots(env, home)) {
    const abs = path.resolve(c);
    let key = abs;
    try { key = fs.realpathSync.native(abs); } catch {}
    if (process.platform === 'win32') key = key.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key); tried.push(abs);
    try { if (fs.statSync(abs).isDirectory()) found.push(abs); } catch {}
  }
  return { tried, found };
}

function listLogs(root) {
  const out = [];
  (function walk(d) {
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
    }
  })(root);
  return out.sort();
}

// Stream a file and yield its lines, splitting on "\n" only. (Node's readline also
// splits on characters that can appear raw inside the logged text, tearing lines apart.)
async function* lines(file) {
  let rest = '';
  for await (const chunk of fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 })) {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop();
    for (const p of parts) yield p.endsWith('\r') ? p.slice(0, -1) : p;
  }
  if (rest) yield rest;
}

const isSubPath = f => /[\\/]subagents[\\/]/.test(f);

// roots: one folder or a list of folders. opts.since: keep replies from this time (ms) on.
async function collect(roots, opts = {}) {
  roots = [].concat(roots);
  const files = [];
  for (const r of roots) files.push(...listLogs(r));
  const c = agg.createCollector();
  let bytes = 0;
  for (const f of files) {
    try { bytes += fs.statSync(f).size; } catch {}
    for await (const line of lines(f)) {
      if (!line.trim()) continue;
      let o; try { o = JSON.parse(line); } catch { c.badLine(); continue; }
      c.addLine(o, { isSub: isSubPath(f) });
    }
  }
  const data = finishData(c, opts);
  data.stats.files = files.length;
  data.stats.subagentFiles = files.filter(isSubPath).length;
  data.stats.bytes = bytes;
  return data;
}

function finishData(c, opts) {
  const data = c.finish();
  if (opts.since) {
    data.replies = data.replies.filter(r => r.ts >= opts.since);
    data.stats.replies = data.replies.length;
    data.stats.unpricedReplies = data.replies.filter(r => !r.cost.priced).length;
  }
  return data;
}

function niceProject(p, home) {
  home = home === undefined ? os.homedir() : home;
  if (p && home && p.toLowerCase().startsWith(home.toLowerCase())) p = '~' + p.slice(home.length);
  return p;
}

// Compact, text-free payload for the page.
function buildPayload(data, summary, opts = {}) {
  const models = summary.byModel.map(m => m.model);
  const mIdx = new Map(models.map((m, i) => [m, i]));
  const projects = summary.byProject.map(p => niceProject(p.project, opts.home));
  const pIdx = new Map(summary.byProject.map((p, i) => [p.project, i]));
  const sessIds = summary.bySession.slice().sort((a, b) => a.start - b.start);
  const sIdx = new Map(sessIds.map((s, i) => [s.id, i]));
  const sessions = sessIds.map(s => [s.title.slice(0, 120), pIdx.get(s.project), s.prompts]);
  const cols = { t: [], s: [], m: [], i: [], o: [], w: [], r: [], c: [], n: [], a: [] };
  let prevT = data.replies.length ? Math.floor(data.replies[0].ts / 1000) : 0;
  const t0 = prevT;
  const unpriced = {};
  for (const r of data.replies) {
    const sec = Math.floor(r.ts / 1000);
    cols.t.push(sec - prevT); prevT = sec;
    cols.s.push(sIdx.get(r.sid)); cols.m.push(mIdx.get(r.model));
    cols.i.push(r.t.input); cols.o.push(r.t.output); cols.w.push(r.t.w5m + r.t.w1h); cols.r.push(r.t.read);
    cols.c.push(Math.round(r.cost.total * 1e6)); cols.n.push(Math.round(r.cost.noCache * 1e6));
    cols.a.push(r.isSub ? 1 : 0);
    if (!r.cost.priced) unpriced[r.model] = (unpriced[r.model] || 0) + 1;
  }
  let csTotal = 0, csOurs = 0, csSessions = 0;
  const ourBySession = new Map(summary.bySession.map(s => [s.id, s.cost]));
  for (const [sid, v] of data.costState) { csTotal += v; csSessions++; csOurs += ourBySession.get(sid) || 0; }
  return {
    asOf: opts.asOf || Date.now(), t0,
    models, projects, sessions, cols,
    rates: rates.RATES, haikuLong: rates.HAIKU_LONG, pricesAsOf: rates.PRICES_AS_OF,
    plan: opts.plan === undefined ? 100 : opts.plan,
    demo: !!opts.demo,
    unpriced,
    stats: data.stats,
    costState: { sessions: csSessions, theirs: csTotal, ours: csOurs, allOurs: summary.totals.cost },
    oldest: summary.first,
  };
}

function renderHtml(payload) {
  const tpl = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8');
  const json = JSON.stringify(payload).split('<').join(String.fromCharCode(92) + 'u003c'); // so no title can close the <script>
  const periods = fs.readFileSync(path.join(__dirname, 'periods.js'), 'utf8');
  const wins = fs.readFileSync(path.join(__dirname, 'windows.js'), 'utf8');
  return tpl.replace('/*__PERIODS__*/', () => periods).replace('/*__WINDOWS__*/', () => wins).replace('/*__DATA__*/null', () => json);
}

module.exports = { candidateRoots, discoverRoots, listLogs, lines, collect, finishData, niceProject, buildPayload, renderHtml };
