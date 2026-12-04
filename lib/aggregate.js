'use strict';
// Pure aggregation for tokenledger (reads Claude Code log lines, keeps numbers only).
// Input: parsed JSON objects from the session logs (one per line).
// Output: numbers, dates, model names, project paths and session titles only.
// No message text is ever kept.

// Prices live in lib/rates.js.
const { RATES, HAIKU_LONG, HAIKU_LONG_THRESHOLD } = require('./rates');
const SKIP_MODELS = new Set(['<synthetic>']);

function num(x) { return typeof x === 'number' && isFinite(x) && x > 0 ? x : 0; }

// Normalise a usage object into the five token kinds we bill.
function tokensOf(u) {
  u = u || {};
  const cw = num(u.cache_creation_input_tokens);
  const cc = u.cache_creation || {};
  let w1h = num(cc.ephemeral_1h_input_tokens);
  let w5m = num(cc.ephemeral_5m_input_tokens);
  if (w1h + w5m !== cw) { // split missing or inconsistent: anything unexplained counts as 5-minute
    w1h = Math.min(w1h, cw);
    w5m = cw - w1h;
  }
  return { input: num(u.input_tokens), output: num(u.output_tokens), w5m, w1h, read: num(u.cache_read_input_tokens) };
}

function ratesFor(model, t) {
  if (model === 'claude-haiku-5-5' && t.input + t.w5m + t.w1h + t.read > HAIKU_LONG_THRESHOLD) return HAIKU_LONG;
  return RATES[model] || null;
}

// Cost of one reply, split by token kind. Unknown models cost 0 and are flagged.
function costOf(model, t) {
  const r = ratesFor(model, t);
  if (!r) return { input: 0, output: 0, write: 0, read: 0, total: 0, noCache: 0, priced: false };
  const M = 1e6;
  const c = {
    input: t.input * r.input / M,
    output: t.output * r.output / M,
    write: (t.w5m * r.w5m + t.w1h * r.w1h) / M,
    read: t.read * r.read / M,
    priced: true,
  };
  c.total = c.input + c.output + c.write + c.read;
  // "Without caching": every cached token (written or read) billed as plain input.
  c.noCache = c.input + c.output + (t.w5m + t.w1h + t.read) * r.input / M;
  return c;
}

const sumTok = t => t.input + t.output + t.w5m + t.w1h + t.read;

// Is a `type: "user"` line a prompt the person typed? (Tool results, meta lines,
// compaction summaries and subagent prompts are not.) The text is inspected only
// to drop local command echoes; it is never stored.
function isUserPrompt(o) {
  if (o.type !== 'user' || o.isSidechain || o.isMeta || o.isCompactSummary || o.toolUseResult !== undefined) return false;
  const c = o.message && o.message.content;
  if (typeof c === 'string') return !/^\s*<local-command-(stdout|stderr|caveat)/.test(c);
  if (Array.isArray(c)) return c.length > 0 && c.every(b => b && (b.type === 'text' || b.type === 'image'));
  return false;
}

function createCollector() {
  const replies = new Map();   // key -> reply
  const sessions = new Map();  // sessionId -> meta
  const stats = { lines: 0, badLines: 0, assistantLines: 0, duplicateLines: 0, skippedSynthetic: 0, skippedNoUsage: 0, unpricedReplies: 0, prompts: 0 };
  const costState = new Map(); // sessionId -> last totalCostUSD

  const sess = id => {
    let s = sessions.get(id);
    if (!s) sessions.set(id, s = { id, customTitle: null, aiTitle: null, agentName: null, prompts: 0, cwd: null, firstTs: null });
    return s;
  };

  function addLine(o, ctx) {
    stats.lines++;
    if (!o || typeof o !== 'object') { stats.badLines++; return; }
    ctx = ctx || {};
    const sid = typeof o.sessionId === 'string' ? o.sessionId : null;
    switch (o.type) {
      case 'custom-title': if (sid && typeof o.customTitle === 'string') sess(sid).customTitle = o.customTitle; return;
      case 'ai-title': if (sid && typeof o.aiTitle === 'string') sess(sid).aiTitle = o.aiTitle; return;
      case 'agent-name': if (sid && typeof o.agentName === 'string') sess(sid).agentName = o.agentName; return;
      case 'cost-state':
        if (sid && typeof o.totalCostUSD === 'number') costState.set(sid, Math.max(costState.get(sid) || 0, o.totalCostUSD));
        return;
      case 'user':
        if (sid && isUserPrompt(o)) { sess(sid).prompts++; stats.prompts++; }
        if (sid && !o.isSidechain && typeof o.cwd === 'string' && !sess(sid).cwd) sess(sid).cwd = o.cwd;
        return;
      case 'assistant': break;
      default: return;
    }
    stats.assistantLines++;
    const m = o.message || {};
    const model = typeof m.model === 'string' ? m.model : '(unknown)';
    if (SKIP_MODELS.has(model)) { stats.skippedSynthetic++; return; }
    if (!m.usage || !sid) { stats.skippedNoUsage++; return; }
    const ts = Date.parse(o.timestamp);
    if (!isFinite(ts)) { stats.skippedNoUsage++; return; }
    const key = (m.id || o.uuid || '') + '|' + (o.requestId || '');
    const t = tokensOf(m.usage);
    const isSub = !!(ctx.isSub || o.isSidechain);
    const cand = { key, ts, sid, model, t, isSub, cwd: typeof o.cwd === 'string' ? o.cwd : null };
    const prev = replies.get(key);
    if (!prev) { replies.set(key, cand); }
    else {
      // The same API reply is written once per content block, and resumed or forked
      // sessions copy earlier replies. Count it once: keep the largest usage seen
      // (copies sometimes carry zeroed usage) and credit the earliest occurrence.
      stats.duplicateLines++;
      if (sumTok(t) > sumTok(prev.t)) { prev.t = t; prev.model = model; }
      if (ts < prev.ts) { prev.ts = ts; prev.sid = sid; prev.isSub = isSub; prev.cwd = cand.cwd || prev.cwd; }
    }
    if (!isSub && cand.cwd && !sess(sid).cwd) sess(sid).cwd = cand.cwd;
  }

  function badLine() { stats.lines++; stats.badLines++; }

  function finish() {
    const list = [...replies.values()].sort((a, b) => a.ts - b.ts);
    for (const r of list) {
      r.cost = costOf(r.model, r.t);
      if (!r.cost.priced) stats.unpricedReplies++;
      const s = sess(r.sid);
      if (!s.cwd && r.cwd) s.cwd = r.cwd;
    }
    stats.replies = list.length;
    return { replies: list, sessions, stats, costState };
  }

  return { addLine, badLine, finish };
}

// Local calendar helpers (timezone = the process's local zone).
const pad = n => String(n).padStart(2, '0');
function dayKey(ts) { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function monthKey(ts) { return dayKey(ts).slice(0, 7); }

function emptyAcc() { return { cost: 0, noCache: 0, replies: 0, input: 0, output: 0, write: 0, read: 0, costInput: 0, costOutput: 0, costWrite: 0, costRead: 0 }; }
function addTo(acc, r) {
  acc.cost += r.cost.total; acc.noCache += r.cost.noCache; acc.replies++;
  acc.input += r.t.input; acc.output += r.t.output; acc.write += r.t.w5m + r.t.w1h; acc.read += r.t.read;
  acc.costInput += r.cost.input; acc.costOutput += r.cost.output; acc.costWrite += r.cost.write; acc.costRead += r.cost.read;
}

function projectOf(session) { return (session && session.cwd) || '(unknown folder)'; }
function titleOf(s) { return (s && (s.customTitle || s.aiTitle || s.agentName)) || 'Untitled session'; }

// Summaries over a finished collection.
function summarize(data) {
  const { replies, sessions } = data;
  const totals = emptyAcc();
  const byDay = new Map(), byMonth = new Map(), byModel = new Map(), byProject = new Map(), bySession = new Map();
  const sub = emptyAcc(), main = emptyAcc();
  const heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const r of replies) {
    addTo(totals, r);
    addTo(r.isSub ? sub : main, r);
    const d = dayKey(r.ts);
    if (!byDay.has(d)) byDay.set(d, { acc: emptyAcc(), models: {} });
    const day = byDay.get(d); addTo(day.acc, r); day.models[r.model] = (day.models[r.model] || 0) + r.cost.total;
    const mk = monthKey(r.ts); if (!byMonth.has(mk)) byMonth.set(mk, emptyAcc()); addTo(byMonth.get(mk), r);
    if (!byModel.has(r.model)) byModel.set(r.model, emptyAcc()); addTo(byModel.get(r.model), r);
    const s = sessions.get(r.sid);
    const p = projectOf(s);
    if (!byProject.has(p)) byProject.set(p, { acc: emptyAcc(), sessions: new Set(), last: 0 });
    const pj = byProject.get(p); addTo(pj.acc, r); pj.sessions.add(r.sid); pj.last = Math.max(pj.last, r.ts);
    if (!bySession.has(r.sid)) bySession.set(r.sid, { acc: emptyAcc(), sub: 0, start: r.ts, end: r.ts, models: {} });
    const ss = bySession.get(r.sid); addTo(ss.acc, r); if (r.isSub) ss.sub += r.cost.total;
    ss.start = Math.min(ss.start, r.ts); ss.end = Math.max(ss.end, r.ts); ss.models[r.model] = (ss.models[r.model] || 0) + 1;
    const dt = new Date(r.ts); heat[dt.getDay()][dt.getHours()] += r.cost.total;
  }
  const first = replies.length ? replies[0].ts : null, last = replies.length ? replies[replies.length - 1].ts : null;
  const days = first == null ? 0 : (last - first) / 864e5;
  return {
    totals, sub, main, heat, first, last,
    activeDays: byDay.size,
    sessions: bySession.size,
    prompts: data.stats.prompts,
    byDay: [...byDay].map(([day, v]) => ({ day, ...v.acc, models: v.models })).sort((a, b) => a.day < b.day ? -1 : 1),
    byMonth: [...byMonth].map(([month, acc]) => ({ month, ...acc })).sort((a, b) => a.month < b.month ? -1 : 1),
    byModel: [...byModel].map(([model, acc]) => ({ model, ...acc })).sort((a, b) => b.cost - a.cost),
    byProject: [...byProject].map(([project, v]) => ({ project, ...v.acc, sessions: v.sessions.size, last: v.last })).sort((a, b) => b.cost - a.cost),
    bySession: [...bySession].map(([id, v]) => ({ id, title: titleOf(sessions.get(id)), project: projectOf(sessions.get(id)), ...v.acc, sub: v.sub, start: v.start, end: v.end, models: v.models, prompts: (sessions.get(id) || {}).prompts || 0 })).sort((a, b) => b.cost - a.cost),
    spanDays: days,
  };
}

module.exports = { RATES, HAIKU_LONG, HAIKU_LONG_THRESHOLD, tokensOf, ratesFor, costOf, isUserPrompt, createCollector, summarize, dayKey, monthKey, titleOf, projectOf, sumTok };
