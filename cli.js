#!/usr/bin/env node
'use strict';
// tokenledger: one HTML page showing your Claude Code use, built from your local logs.
// Reads local files only, makes no network requests, writes one HTML file.

var major = parseInt(process.versions.node.split('.')[0], 10);
if (major < 18) {
  console.error('tokenledger needs Node.js 18 or newer; this is ' + process.version + '. Get it from nodejs.org, then run the command again.');
  process.exit(1);
}

const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');

const HELP = `tokenledger: see what your Claude Code use would cost at API prices.

Usage: npx github:sear-x/tokenledger [options]
       node cli.js [options]

Options:
  --out <file>     Where to write the page (default: ./claude-usage.html)
  --no-open        Don't open the page in the browser
  --dir <path>     Read logs from this folder instead of looking for them
                   (the "projects" folder inside Claude Code's config folder)
  --since <date>   Only count usage from this date on (YYYY-MM-DD)
  --plan <n>       Plan to compare with first: 20, 100, 200 or none (default 100)
  --demo           Build from made-up data (no logs needed)
  -h, --help       Show this help

Reads local files only. Makes no network requests. Uploads nothing.`;

function parseArgs(argv) {
  const o = { out: null, open: true, dir: null, since: null, plan: 100, demo: false, help: false };
  const need = (i, flag) => { if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(flag + ' needs a value. Try --help.'); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i], v = null;
    const eq = a.indexOf('=');
    if (a.startsWith('--') && eq > 0) { v = a.slice(eq + 1); a = a.slice(0, eq); }
    const val = () => { if (v !== null) return v; const x = need(i, a); i++; return x; };
    switch (a) {
      case '--out': o.out = val(); break;
      case '--no-open': o.open = false; break;
      case '--dir': o.dir = val(); break;
      case '--since': {
        const s = val(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        const d = m && new Date(+m[1], +m[2] - 1, +m[3]);
        if (!d || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) throw new Error('--since wants a date like 2026-01-31, not "' + s + '".');
        o.since = d.getTime(); break;
      }
      case '--plan': {
        const s = String(val()).replace(/^\$/, '').toLowerCase();
        const p = s === 'none' || s === '0' ? 0 : +s;
        if (![0, 20, 100, 200].includes(p)) throw new Error('--plan must be 20, 100, 200 or none, not "' + s + '".');
        o.plan = p; break;
      }
      case '--demo': o.demo = true; break;
      case '-h': case '--help': o.help = true; break;
      default: throw new Error('Unknown option "' + argv[i] + '". Try --help.');
    }
  }
  return o;
}

// Open a file in the default browser without a shell string or any package.
function openFile(file) {
  let cmd, args, opts = { detached: true, stdio: 'ignore' };
  if (process.platform === 'darwin') { cmd = 'open'; args = [file]; }
  else if (process.platform === 'win32') { cmd = 'cmd'; args = ['/c', 'start', '""', '"' + file + '"']; opts.windowsVerbatimArguments = true; }
  else { cmd = 'xdg-open'; args = [file]; }
  try { const p = spawn(cmd, args, opts); p.on('error', () => {}); p.unref(); return true; } catch { return false; }
}

function noLogsMessage(tried) {
  return [
    'No Claude Code logs found. Looked in:',
    ...tried.map(t => '  ' + t),
    '',
    'If Claude Code keeps its files somewhere else, point to them:',
    '  npx github:sear-x/tokenledger --dir /path/to/.claude/projects',
    'On WSL, the Windows logs are under /mnt/c/Users/<your name>/.claude/projects.',
    'To try the page without logs: add --demo',
  ].join('\n');
}

async function main(argv, io) {
  io = io || { log: console.log, error: console.error };
  let o;
  try { o = parseArgs(argv); } catch (e) { io.error(e.message); return 2; }
  if (o.help) { io.log(HELP); return 0; }
  const build = require('./lib/build'), agg = require('./lib/aggregate');
  const t = Date.now();
  let data;
  if (o.demo) {
    data = require('./lib/demo').demoData(Date.now());
  } else {
    let roots;
    if (o.dir) {
      const d = path.resolve(o.dir);
      if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) { io.error('No folder at ' + d + '.'); return 1; }
      roots = [d];
    } else {
      const r = build.discoverRoots(process.env, os.homedir());
      if (!r.found.length) { io.error(noLogsMessage(r.tried)); return 1; }
      roots = r.found;
    }
    data = await build.collect(roots, { since: o.since });
    if (!data.replies.length) {
      io.error(data.stats.files ? 'Found ' + data.stats.files + ' log files in ' + roots.join(', ') + ' but no replies with token counts' + (o.since ? ' since that date' : '') + '.' : noLogsMessage(roots));
      return 1;
    }
  }
  const summary = agg.summarize(data);
  const payload = build.buildPayload(data, summary, { plan: o.plan, demo: o.demo });
  const html = build.renderHtml(payload);
  const out = path.resolve(o.out || 'claude-usage.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  const s = data.stats;
  io.log((o.demo ? 'Demo data (made up): ' : 'Read ' + s.files + ' log files: ') + s.replies.toLocaleString('en-US') + ' replies, ' + summary.sessions + ' sessions, $' + summary.totals.cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' at API list prices.');
  if (s.unpricedReplies) io.log('Warning: ' + s.unpricedReplies + ' replies from models without a known price are counted as $0. See "Updating prices" in the README.');
  io.log('Wrote ' + out + ' in ' + ((Date.now() - t) / 1000).toFixed(1) + ' s.');
  if (o.open) { if (!openFile(out)) io.log('Open that file in your browser.'); }
  return 0;
}

if (require.main === module) main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e && e.stack || e); process.exitCode = 1; });
module.exports = { main, parseArgs, openFile, HELP };
