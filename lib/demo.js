'use strict';
// Made-up usage for `tokenledger --demo`: screenshots and trying the tool without logs.
// Same shape as real Claude Code log lines, fed through the same collector.
// Seeded, so the same day always gives the same page.
const agg = require('./aggregate');
const { finishData } = require('./build');

const PROJECTS = ['~/code/acme-api', '~/code/garden-planner', '~/code/blog', '~/code/data-pipeline', '~/code/mobile-app', '~/code/infra-scripts', '~/code/recipe-box', '~/code/docs-site', '~/code/chess-engine', '~/code/invoice-tool'];
const TITLES = ['Add rate limiting to login', 'Fix flaky date tests', 'Migrate to the new router', 'Write the onboarding guide', 'Speed up the nightly import', 'Refactor the billing module', 'Add dark mode', 'Investigate memory leak', 'Set up CI caching', 'Plan the v2 schema', 'Clean up unused dependencies', 'Add CSV export', 'Fix timezone bug in reports', 'Build the search page', 'Review the auth flow', 'Port scripts to TypeScript', 'Add retry to webhook sender', 'Draft release notes', 'Improve error messages', 'Prototype offline mode'];
const MODELS = [['claude-opus-5-5', 0.72], ['claude-sonnet-5-5', 0.16], ['claude-fable-5-2', 0.07], ['claude-haiku-5-5', 0.05]];

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function demoData(now, days) {
  now = now || Date.now(); days = days || 75;
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const rand = rng(Math.floor(today.getTime() / 864e5));
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  const model = () => { let x = rand(); for (const [m, p] of MODELS) { if ((x -= p) < 0) return m; } return MODELS[0][0]; };
  const c = agg.createCollector();
  let n = 0;
  for (let d = days - 1; d >= 0; d--) {
    const day = new Date(today); day.setDate(day.getDate() - d);
    const wd = day.getDay(), weekend = wd === 0 || wd === 6;
    if (rand() < (weekend ? 0.6 : 0.12)) continue; // days off
    const growth = 0.6 + 0.8 * (days - d) / days;
    const sessions = Math.max(1, Math.round((weekend ? 1 : 2 + rand() * 2.5) * growth));
    for (let s = 0; s < sessions; s++) {
      const sid = 'demo-' + (++n).toString(16).padStart(8, '0') + '-0000-4000-8000-000000000000';
      const cwd = PROJECTS[Math.min(PROJECTS.length - 1, Math.floor(Math.pow(rand(), 1.6) * PROJECTS.length))];
      const start = new Date(day); start.setHours(8 + Math.floor(rand() * 13), Math.floor(rand() * 60));
      let t = start.getTime();
      if (t > now) continue;
      c.addLine({ type: 'ai-title', aiTitle: pick(TITLES), sessionId: sid });
      const replies = Math.round((20 + rand() * 90) * growth);
      const main = model();
      for (let r = 0; r < replies && t <= now; r++) {
        if (r % 8 === 0) c.addLine({ type: 'user', sessionId: sid, cwd, timestamp: new Date(t).toISOString(), message: { role: 'user', content: 'demo prompt' } });
        const sub = rand() < 0.12, m = rand() < 0.8 ? main : model();
        const read = Math.round(20000 + rand() * 120000 * Math.min(1, r / 30 + 0.2));
        c.addLine({
          type: 'assistant', sessionId: sid, cwd, timestamp: new Date(t).toISOString(), requestId: 'req_' + sid + '_' + r, isSidechain: sub,
          message: { id: 'msg_' + sid + '_' + r, model: m, role: 'assistant', content: [], usage: {
            input_tokens: Math.round(2 + rand() * 40), output_tokens: Math.round(150 + rand() * 1800),
            cache_creation_input_tokens: Math.round(500 + rand() * 4500), cache_read_input_tokens: read } },
        }, { isSub: sub });
        t += Math.round(15000 + rand() * 120000);
      }
    }
  }
  const data = finishData(c, {});
  data.stats.files = 0; data.stats.subagentFiles = 0; data.stats.bytes = 0;
  return data;
}

module.exports = { demoData };
