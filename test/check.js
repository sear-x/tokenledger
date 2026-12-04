// Checks for tokenledger. Run: node test/check.js (or npm test)
process.env.TZ = 'UTC'; // fixture day/hour buckets are hand-computed in UTC
const path = require('path'), assert = require('assert'), fs = require('fs');
const { execFileSync } = require('child_process');
const agg = require('../lib/aggregate');
const build = require('../lib/build');

let passed = 0;
const near = (a, b, msg) => { assert.ok(Math.abs(a - b) < 1e-9, `${msg}: got ${a}, want ${b}`); passed++; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); passed++; };

(async () => {
  execFileSync(process.execPath, [path.join(__dirname, 'make_fixtures.js')]);

  // 1. Cost math, one hand-computed case per token kind (USD per million tokens).
  const t = (input, output, w5m, w1h, read) => ({ input, output, w5m, w1h, read });
  near(agg.costOf('claude-opus-5-5', t(1e6, 0, 0, 0, 0)).total, 4, 'opus input $4/M');
  near(agg.costOf('claude-opus-5-5', t(0, 1e6, 0, 0, 0)).total, 20, 'opus output $20/M');
  near(agg.costOf('claude-opus-5-5', t(0, 0, 1e6, 0, 0)).total, 5, 'opus 5-min cache write 1.25x');
  near(agg.costOf('claude-opus-5-5', t(0, 0, 0, 1e6, 0)).total, 8, 'opus 1-hour cache write 2x');
  near(agg.costOf('claude-opus-5-5', t(0, 0, 0, 0, 1e6)).total, 0.2, 'opus cache read $0.20/M');
  near(agg.costOf('claude-fable-5-2', t(1e6, 1e6, 1e6, 1e6, 1e6)).total, 8 + 40 + 10 + 16 + 0.2, 'fable all kinds');
  near(agg.costOf('claude-sonnet-5-5', t(1e6, 1e6, 1e6, 1e6, 1e6)).total, 2 + 10 + 2.5 + 4 + 0.1, 'sonnet all kinds');
  near(agg.costOf('claude-haiku-5-5', t(50000, 1e6, 0, 0, 0)).total, 0.005 + 0.5, 'haiku short prompt');
  near(agg.costOf('claude-haiku-5-5', t(1e6, 1e6, 0, 0, 0)).total, 0.5 + 2.5, 'haiku long prompt tier (>100K)');
  near(agg.costOf('claude-opus-5-5', t(1, 1, 1, 1, 1e6)).noCache, (1 + 1 + 1 + 1e6) * 4 / 1e6 + 20 / 1e6, 'no-cache counterfactual');
  eq(agg.costOf('claude-future-9', t(5, 5, 0, 0, 0)).priced, false, 'unknown model is flagged, not guessed');
  eq(agg.tokensOf({ cache_creation_input_tokens: 100 }), { input: 0, output: 0, w5m: 100, w1h: 0, read: 0 }, 'missing 5m/1h split counts as 5-minute');

  // 2. Fixture run: de-dup, skips, totals.
  const data = await build.collect(path.join(__dirname, 'fixtures', 'projects'));
  const s = data.stats;
  eq(s.files, 3, 'files'); eq(s.subagentFiles, 1, 'subagent files');
  eq(s.badLines, 1, 'malformed line counted and skipped');
  eq(s.assistantLines, 12, 'assistant lines');
  eq(s.skippedSynthetic, 1, '<synthetic> skipped');
  eq(s.duplicateLines, 4, 'duplicates dropped: 2 extra block lines + 2 copies in the forked session');
  eq(s.replies, 7, 'unique replies');
  eq(s.unpricedReplies, 1, 'unknown model counted once');
  eq(s.prompts, 3, 'typed prompts (tool results, meta, local echoes, subagent prompts excluded)');

  const sum = agg.summarize(data);
  const T = sum.totals;
  eq([T.input, T.output, T.write, T.read], [2128, 4810, 3400, 211000], 'exact token totals by kind');
  const want = 0.04004 + 0.01202 + 0.0062 + 0.0006 + 0.013 + 0.008824;
  near(T.cost, want, 'total cost (hand-computed)');
  near(T.costInput + T.costOutput + T.costWrite + T.costRead, T.cost, 'cost kinds add up to total');
  eq(sum.sessions, 2, 'sessions'); eq(sum.activeDays, 3, 'active days');

  // The copied reply is credited to its original (earliest) session.
  const r1 = data.replies.find(r => r.key === 'msg_r1|req_r1');
  eq(r1.sid.startsWith('aaaaaaaa'), true, 'copied reply credited to original session');
  eq(r1.t.output, 1000, 'copied reply keeps the full usage, not the zeroed copy');

  // Per-day, per-month, per-project, per-model sums.
  const day = Object.fromEntries(sum.byDay.map(d => [d.day, d.cost]));
  near(day['2026-11-10'], 0.04004 + 0.01202 + 0.0062, 'day 2026-11-10');
  near(day['2026-11-12'], 0.0006 + 0.013, 'day 2026-11-12');
  near(day['2026-12-01'], 0.008824, 'day 2026-12-01');
  const month = Object.fromEntries(sum.byMonth.map(m => [m.month, m.cost]));
  near(month['2026-11'], 0.04004 + 0.01202 + 0.0062 + 0.0006 + 0.013, 'month 2026-11');
  const proj = Object.fromEntries(sum.byProject.map(p => [p.project, p]));
  near(proj['C:\\work\\alpha'].cost, 0.04004 + 0.01202 + 0.0062, 'project alpha');
  near(proj['C:\\work\\beta'].cost, 0.0006 + 0.013 + 0.008824, 'project beta');
  eq(proj['C:\\work\\alpha'].sessions, 1, 'alpha sessions');
  near(sum.sub.cost, 0.0062, 'subagent cost'); near(sum.main.cost + sum.sub.cost, T.cost, 'main + subagents = total');
  const model = Object.fromEntries(sum.byModel.map(m => [m.model, m]));
  eq(model['claude-opus-5-5'].replies, 2, 'opus replies'); near(model['claude-haiku-5-5'].cost, 0.0136, 'haiku cost');

  // Parts equal the whole, for every breakdown.
  const tot = arr => arr.reduce((a, x) => a + x.cost, 0);
  for (const [name, arr] of [['days', sum.byDay], ['months', sum.byMonth], ['projects', sum.byProject], ['models', sum.byModel], ['sessions', sum.bySession]]) near(tot(arr), T.cost, name + ' add up to total');
  near(sum.heat.flat().reduce((a, b) => a + b, 0), T.cost, 'heatmap adds up to total');
  eq(sum.heat[2][9] > 0, true, 'Tuesday 09:00 UTC cell has the alpha replies');
  eq(sum.bySession.map(x => x.title).sort(), ['Alpha work', 'Beta tidy'], 'session titles (last custom title wins)');
  near(sum.bySession.find(x => x.title === 'Alpha work').sub, 0.0062, 'session subagent share');

  // 3. Payload and HTML: aggregates only, no message text, no network.
  const payload = build.buildPayload(data, sum, { asOf: 0 });
  near(payload.cols.c.reduce((a, b) => a + b, 0) / 1e6, T.cost, 'embedded rows add up to total (microdollar rounding)');
  eq(payload.cols.t.length, 7, 'one row per unique reply');
  const html = build.renderHtml(payload);
  for (const w of ['FAKE PROMPT', 'FAKE REPLY', 'FAKE TOOL', 'FAKE META', 'FAKE SUBAGENT']) eq(html.includes(w), false, 'no message text: ' + w);
  eq(/https?:\/\/|<link|<script src/i.test(html), false, 'no external URLs');
  eq(html.includes('"Alpha work"'), true, 'titles are embedded');
  const evil = build.renderHtml({ x: '</script><b>' });
  eq(evil.includes('</script><b>'), false, 'a title cannot close the data script');
  eq(JSON.parse(evil.match(/const DATA=(.*);<\/script>/)[1]).x, '</script><b>', 'escaped title survives intact');
  near(payload.costState.theirs, 0.058, 'cost-state: last (largest) value per session');

  // 4. date ranges, previous-period deltas, month-end projection (lib/periods.js, also inlined into the page).
  const P = require('../lib/periods');
  const U = s => Date.parse(s);
  const first = data.replies[0].ts; // 2026-11-10T09:00Z
  const asOf = U('2026-12-01T20:10:00Z');
  let r = P.rangeFor('7d', asOf, first);
  eq([r.start, r.prevStart, r.prevEnd, r.prevOk], [U('2026-11-25T00:00:00Z'), U('2026-11-18T00:00:00Z'), U('2026-11-25T00:00:00Z'), true], '7d range and its previous week');
  r = P.rangeFor('30d', asOf, first);
  eq([r.start, r.prevStart, r.prevOk], [U('2026-11-02T00:00:00Z'), U('2026-10-03T00:00:00Z'), false], '30d range; previous 30 days not covered by logs');
  r = P.rangeFor('month', asOf, first);
  eq([r.start, r.prevStart, r.prevEnd, r.prevOk], [U('2026-12-01T00:00:00Z'), U('2026-11-01T00:00:00Z'), U('2026-11-01T20:10:00Z'), false], 'this month vs the same span of last month (logs start 10 Nov, so no delta)');
  r = P.rangeFor('all', asOf, first);
  eq([r.start, r.prevStart, r.prevOk], [U('2026-11-10T00:00:00Z'), null, false], 'all: from the first log day, no previous period');
  const TSs = data.replies.map(x => x.ts), COST = data.replies.map(x => x.cost.total);
  const sumIn = (a, b) => data.replies.reduce((s, x) => s + (x.ts >= a && x.ts <= b ? x.cost.total : 0), 0);
  r = P.rangeFor('7d', asOf, first);
  near(sumIn(r.start, r.end), 0.008824, 'cost inside the 7d range (r6 + unpriced r7)');
  near(sumIn(P.rangeFor('30d', asOf, first).start, asOf), T.cost, '30d range holds every fixture reply');
  // Deltas
  eq(P.delta(2, 1), 1, 'delta +100%'); eq(P.delta(1, 0), null, 'no delta against zero'); eq(P.delta(1, null), null, 'no delta without a previous period');
  // Projection, case 1: early December, window inside the logs.
  let pr = P.project(TSs, COST, () => true, asOf, first);
  near(pr.mtd, 0.008824, 'month-to-date cost');
  near(pr.span, 14, '14-day window'); near(pr.rate, 0.008824 / 14, 'rate = cost in last 14 days / 14');
  near(pr.remaining, 30 + (3 * 60 + 50) / 1440, 'days left = next month start - as-of');
  near(pr.projected, 0.008824 + 0.008824 / 14 * pr.remaining, 'projected = MTD + rate x days left');
  eq(pr.daysInMonth, 31, 'December has 31 days');
  // Projection, case 2: logs younger than 14 days, so the window shrinks to what exists.
  pr = P.project(TSs, COST, () => true, U('2026-11-12T15:00:00Z'), first);
  near(pr.span, 2.625, 'window starts at the first log day');
  near(pr.projected, 0.07186 * 8, 'projected with a short window (hand-computed: MTD x (1 + 18.375 / 2.625))');
  // Projection respects filters (project alpha only: no December cost, no cost in window after 11-17).
  pr = P.project(TSs, COST, k => data.replies[k].sid.startsWith('aaaaaaaa'), asOf, first);
  near(pr.projected, 0, 'projection follows the project filter');
  // The page carries the same periods code.
  eq(html.includes('function rangeFor(preset, asOf, firstTs)'), true, 'periods.js is inlined into the page');


  // 5. The tool (cli.js, log discovery, options, demo, unknown models).
  const os = require('os');
  const cli = require('../cli');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-test-'));
  try {
    // Discovery order, comma-separated CLAUDE_CONFIG_DIR, missing folders skipped, duplicates once.
    const home = path.join(tmp, 'home'), cfg1 = path.join(tmp, 'cfg1'), cfg2 = path.join(tmp, 'cfg2');
    for (const d of [path.join(home, '.claude', 'projects'), path.join(cfg1, 'projects')]) fs.mkdirSync(d, { recursive: true });
    let dr = build.discoverRoots({ CLAUDE_CONFIG_DIR: cfg1 + ',' + cfg2 + ',' + cfg1 }, home);
    eq(dr.tried.map(p => path.relative(tmp, p)), [path.join('cfg1', 'projects'), path.join('cfg2', 'projects'), path.join('home', '.claude', 'projects'), path.join('home', '.config', 'claude', 'projects')], 'discovery order, duplicate config dir tried once');
    eq(dr.found.map(p => path.relative(tmp, p)), [path.join('cfg1', 'projects'), path.join('home', '.claude', 'projects')], 'only existing folders are used');
    dr = build.discoverRoots({ CLAUDE_CONFIG_DIR: path.join(home, '.claude') }, home);
    eq(dr.found.length, 1, 'the same folder reached twice counts once');
    eq(build.discoverRoots({}, path.join(tmp, 'nobody')).found, [], 'no logs anywhere: nothing found');

    // Options.
    const po = cli.parseArgs([]);
    eq([po.open, po.plan, po.demo, po.out, po.since], [true, 100, false, null, null], 'defaults');
    eq(cli.parseArgs(['--plan', 'none']).plan, 0, '--plan none'); eq(cli.parseArgs(['--plan=200']).plan, 200, '--plan=200');
    eq(cli.parseArgs(['--no-open', '--out', 'x.html']).open, false, '--no-open');
    eq(cli.parseArgs(['--since', '2026-11-12']).since, new Date(2026, 10, 12).getTime(), '--since is local midnight');
    for (const bad of [['--plan', '50'], ['--since', '2026-13-01'], ['--since'], ['--frobnicate']]) {
      let threw = false; try { cli.parseArgs(bad); } catch { threw = true; } eq(threw, true, 'rejects ' + bad.join(' '));
    }

    // --since filters replies; unknown models are reported, not hidden.
    const since = await build.collect(path.join(__dirname, 'fixtures', 'projects'), { since: Date.parse('2026-11-12T00:00:00Z') });
    eq(since.replies.length, 4, '--since keeps replies from that day on');
    const pay2 = build.buildPayload(since, agg.summarize(since), { plan: 20 });
    eq(pay2.unpriced, { 'claude-future-9': 1 }, 'unknown model listed in the payload');
    eq(pay2.plan, 20, 'plan choice reaches the page'); eq(typeof pay2.pricesAsOf, 'string', 'prices date in the payload');
    eq('tz' in pay2, false, 'no time zone baked in: the page uses the viewer\'s');
    eq(build.niceProject('/home/someone/code/x', '/home/someone'), '~/code/x', 'home folder shortened to ~');

    // CLI runs: demo, no logs, empty folder, a real folder.
    const io = () => { const o = { out: [], err: [] }; o.log = s => o.out.push(s); o.error = s => o.err.push(s); return o; };
    let o = io(), out = path.join(tmp, 'demo.html');
    eq(await cli.main(['--demo', '--no-open', '--out', out], o), 0, 'demo build exits 0');
    const dh = fs.readFileSync(out, 'utf8');
    eq(o.out.some(l => l.includes(out)), true, 'prints the path');
    eq(/https?:\/\/|<link|<script src/i.test(dh), false, 'demo page: no external URLs');
    const dp = JSON.parse(dh.match(/const DATA=(.*);<\/script>/)[1].split(String.fromCharCode(92) + 'u003c').join('<'));
    eq(dp.demo && dp.cols.t.length > 1000 && dp.projects.every(p => p.startsWith('~/code/')), true, 'demo has plenty of made-up rows and made-up projects');
    o = io(); const empty = path.join(tmp, 'empty'); fs.mkdirSync(empty);
    eq(await cli.main(['--dir', empty, '--no-open', '--out', path.join(tmp, 'e.html')], o), 1, 'empty folder: exit 1, no crash');
    eq(/No Claude Code logs found/.test(o.err.join('\n')), true, 'empty folder: friendly message');
    o = io(); eq(await cli.main(['--dir', path.join(tmp, 'missing'), '--no-open'], o), 1, 'missing folder: exit 1');
    o = io(); const fx = path.join(tmp, 'fx.html');
    eq(await cli.main(['--dir', path.join(__dirname, 'fixtures', 'projects'), '--no-open', '--out', fx, '--plan', '200'], o), 0, 'fixture logs via --dir');
    eq(o.out.some(l => /Warning: 1 replies from models without a known price/.test(l)), true, 'CLI warns about the unknown model');
    eq(fs.readFileSync(fx, 'utf8').includes('"plan":200'), true, '--plan reaches the page');
    o = io(); eq(await cli.main(['--bogus'], o), 2, 'bad option: exit 2'); eq(/Unknown option/.test(o.err[0]), true, 'bad option: message');
    o = io(); eq(await cli.main(['--help'], o), 0, '--help'); eq(o.out[0].includes('--demo'), true, 'help lists options');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }


  // 6. Layout stays put across plan choices and views (the page source; screenshots measure the rest).
  {
    const page = fs.readFileSync(path.join(__dirname, '..', 'lib', 'page.html'), 'utf8');
    const src = page.slice(page.indexOf('function frame('), page.indexOf('\n', page.indexOf('function frame(')));
    const frame = new Function(src + '; return frame;')();
    for (const W of [700, 900]) eq(frame(W, 320).mR, 104, 'right label gutter reserved at width ' + W);
    eq(frame(400, 260).mR, 8, 'narrow charts put labels inside instead');
    eq(frame(734, 320), { narrow: false, mL: 48, mR: 104, mT: 20, mB: 24, PW: 582, PH: 276 }, 'plot box: the numbers the screenshots measured');
    eq(/function frame\(W, H\)/.test(src) && !/plan|ref/.test(src), true, 'the frame does not depend on the plan or the reference line');
    eq((page.match(/frame\(W, H\)/g) || []).length, 5, 'the running total, the bar charts and both window charts use the frame');
    eq(/mR = opt\.ref|mR = narrow \? 8 : 96/.test(page), false, 'no chart picks its own right margin any more');
    eq((page.match(/plotRect\(F\)/g) || []).length, 4, 'every chart marks its plot area');
    eq(page.includes('<span class="slot" aria-hidden="true">'), true, 'legend keeps a hidden plan slot when no plan is drawn');
    eq(/#mainS\{min-height:3em\}/.test(page) && /\.legend\{[^}]*min-height:18px/.test(page), true, 'subtitle and legend keep fixed heights');
    // v6: one value line instead of the plan panel; the usage windows section in its place.
    eq(/id="verdict"|function verdict\(/.test(page), false, 'the plan panel is gone');
    eq(/<p class="value" id="value"><\/p>/.test(page) && /\.value\{[^}]*white-space:nowrap[^}]*min-height:1\.5em/.test(page), true, 'the value line is one fixed-height line');
    eq(/plan\s*\? '<b>Your \$' \+ plan \+ ' plan gave you ' \+ fm\(A\.cost\) \+ ' of use at API prices<\/b>/.test(page) && page.includes(": '<b>' + fm(A.cost) + ' of use at API prices</b>"), true, 'value line: with a plan and with None');
    // The value line shows the same number, in the same format, as the API-equivalent cost tile.
    const fnBody = name => { const i = page.indexOf('function ' + name + '('); return page.slice(i, page.indexOf('\n}', i)); };
    eq(/fm = usd;/.test(fnBody('valueLine')) && (fnBody('valueLine').match(/fm\(A\.cost\)/g) || []).length === 2, true, 'value line formats A.cost with usd, with a plan and with None');
    eq(fnBody('tiles').includes("['API-equivalent cost', usd(A.cost)"), true, 'the cost tile formats A.cost with usd too');
    const usd = new Function(page.slice(page.indexOf('const usd ='), page.indexOf('\n', page.indexOf('const usd ='))) + '; return usd;')();
    eq([382.51, 1982.14, 19.71].map(usd), ['$383', '$1,982', '$19.71'], 'so the value line and the tile both read $383 for the demo, $1,982 for 1982.14');
    // Tooltips use their group's format, so a hover never disagrees with the row or note beside it.
    eq(['usageWindows', 'models', 'projects'].filter(f => /'<b>' \+ usd\(/.test(fnBody(f))), [], 'window, week, model and project tooltips use their group format');
    eq(page.includes('<section class="c12" id="winSec">') && page.includes('<section class="c12 top">'), true, 'usage windows under the tiles; the cost chart takes the full width');
    eq(page.includes("while (rows.length < 5) rows.push("), true, 'the busiest-windows table always has five rows');
    eq(/\.wnote\{[^}]*min-height:3em/.test(page) && /\.slg\{[^}]*min-height:1\.5em/.test(page), true, 'window notes and share legends keep fixed heights');
    eq(page.includes("Anthropic doesn't publish exact plan limits"), true, 'says the limits are not published');
    eq(/% of your (plan )?limit|of your limit used/i.test(page), false, 'never claims a share of the real limit');
    eq(page.includes('<b>5-hour windows</b>: ') && page.includes('<b>Weeks</b> start Monday 00:00 local time'), true, 'Assumptions state the window rule and the week start');
    eq(page.includes('.notice[hidden]{display:none}'), true, 'the retention notice can be hidden');
    eq(page.includes('cleanupPeriodDays": 365') && page.includes('%USERPROFILE%'), true, 'retention notice gives the setting and both paths');
    // One money format per group.
    const usdG = new Function(page.slice(page.indexOf('const usdG'), page.indexOf('\n', page.indexOf('const usdG'))) + '; return usdG;')();
    eq([1963, 19.71, 98.56].map(usdG([1963, 19.71, 98.56])), ['$1,963', '$20', '$99'], 'group with $1,000+: whole dollars');
    eq([482.85, 19.71, 0.004].map(usdG([482.85, 19.71, 0.004])), ['$482.85', '$19.71', '<$0.01'], 'smaller group: cents for all');
  }

  // 7. Usage windows and weeks (lib/windows.js, also inlined into the page). Local time.
  {
    const W = require('../lib/windows');
    const t = (d, h, m = 0, sec = 0) => new Date(2026, 10, d, h, m, sec).getTime(); // November 2026; 30 Nov is a Monday
    const win = (ts, inc) => W.windows(ts, inc).map(w => [w.start, w.end, w.rows]);
    eq(win([t(3, 10, 37)]), [[t(3, 10), t(3, 15), [0]]], 'a single reply: one window from the hour it falls in');
    eq(win([t(3, 10, 30), t(3, 14, 59, 59)]), [[t(3, 10), t(3, 15), [0, 1]]], 'a reply one second before the end stays in the window');
    eq(win([t(3, 10, 30), t(3, 15)]), [[t(3, 10), t(3, 15), [0]], [t(3, 15), t(3, 20), [1]]], 'a reply exactly 5 hours after the start opens the next window');
    eq(win([t(3, 10), t(3, 15, 20)]).map(w => w[0]), [t(3, 10), t(3, 15)], 'the next window starts at its first reply, rounded down to the hour');
    eq(win([t(3, 9, 5), t(3, 22, 15)]), [[t(3, 9), t(3, 14), [0]], [t(3, 22), t(4, 3), [1]]], 'gaps have no windows');
    eq(win([t(3, 22, 10), t(4, 2, 30), t(4, 3)]), [[t(3, 22), t(4, 3), [0, 1]], [t(4, 3), t(4, 8), [2]]], 'a window crosses midnight');
    eq(win([t(29, 23), t(30, 1)]).length, 1, 'a window crosses the week start (Sunday into Monday)');
    eq(W.weekStart(t(29, 23)) === t(23, 0) && W.weekStart(t(30, 1)) === t(30, 0), true, 'weeks start Monday 00:00 local');
    eq(win([]), [], 'no replies, no windows');
    // Totals equal the sum of the windows, and of the weeks.
    const ts = [], val = [];
    for (let i = 0; i < 400; i++) { ts.push(t(1, 0) + Math.floor(i * 2.7e6 + (i % 7) * 4e6)); val.push((i % 13) + 0.25); }
    ts.sort((a, b) => a - b);
    const total = val.reduce((a, b) => a + b, 0), ws = W.windows(ts);
    eq(ws.reduce((a, w) => a + w.rows.length, 0), ts.length, 'every reply is in exactly one window');
    near(ws.reduce((a, w) => a + w.rows.reduce((b, k) => b + val[k], 0), 0), total, 'window totals add up to the total');
    eq(ws.every((w, i) => w.end - w.start === 5 * W.HOUR && w.start % W.HOUR === new Date(w.start).getTimezoneOffset() * -60000 % W.HOUR && (i === 0 || w.start >= ws[i - 1].end)), true, 'windows are 5 hours, start on the hour, never overlap');
    const wk = W.weekTotals(ts, k => val[k]);
    near(wk.reduce((a, w) => a + w.total, 0), total, 'week totals add up to the total');
    eq(wk.every((w, i) => i === 0 || w.start === wk[i - 1].end), true, 'weeks are back to back, empty weeks included');
    // Filters: a filtered-out reply neither counts nor opens a window.
    const odd = k => k % 2 === 1, wf = W.windows(ts, odd);
    eq(wf.every(w => w.rows.every(odd)), true, 'filtered windows hold only matching replies');
    near(wf.reduce((a, w) => a + w.rows.reduce((b, k) => b + val[k], 0), 0), val.reduce((a, v, k) => a + (odd(k) ? v : 0), 0), 'filtered window totals add up to the filtered total');
    eq(win([t(3, 9), t(3, 13), t(3, 16)], k => k !== 0), [[t(3, 13), t(3, 18), [1, 2]]], 'with the first reply filtered out, the window starts at the next one');
    // Typical week: median of full weeks only (not the partial first week or the current one).
    eq([W.median([3, 1, 2]), W.median([4, 1, 3, 2]), W.median([])], [2, 2.5, null], 'median: odd, even, empty');
    const weeks = [[9, 2], [16, 10], [23, 30], [30, 20]].map(([d, v]) => ({ start: t(d, 0), end: t(d + 7, 0), total: v }));
    eq(W.typicalWeek(weeks, t(11, 15), t(30, 12)), { median: 20, full: 2 }, 'typical week skips the partial first week and this week');
    eq(W.typicalWeek(weeks, t(9, 0), t(30, 12)), { median: 10, full: 3 }, 'a first week fully covered by the logs counts');
    eq(W.typicalWeek(weeks.slice(-1), t(30, 1), t(30, 12)), { median: null, full: 0 }, 'no full week yet');
    const zf = W.weekTotals([t(2, 10)], () => 1, null, t(2, 10), t(20, 0));
    eq(zf.map(w => w.total), [1, 0, 0], 'weeks with no use are zero-filled up to now');
    // The page runs this same file.
    const html = build.renderHtml({});
    eq(html.includes('root.Windows = api') && !html.includes('/*__WINDOWS__*/'), true, 'windows.js is inlined into the page');
  }

  console.log(`all checks passed (${passed} assertions)`);
})().catch(e => { console.error('CHECK FAILED:', e.message); process.exit(1); });
