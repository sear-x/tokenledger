// Takes screenshots of a tokenledger page with Edge or Chrome in headless mode (no packages;
// uses Node's built-in WebSocket and the browser's DevTools protocol). Opens only the local file.
//   node test/screenshots.js [page.html] [out folder] [set: all|chart|readme|plans|sweep|design]
// Defaults: ./claude-usage.html in the repo, PNGs to screenshots/ (git-ignored).
// It captures WHATEVER page you give it: a page built from your own logs shows your real
// project names and costs. Only commit screenshots of --demo pages (docs/ uses those).
// Browser path: EDGE env var, else the usual Windows Edge location. SHOT_TZ sets the time zone.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const EDGE = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const root = path.join(__dirname, '..');
const pageFile = path.resolve(process.argv[2] || path.join(root, 'claude-usage.html')), out = path.resolve(process.argv[3] || path.join(root, 'screenshots')), SET = process.argv[4] || 'all';
const page = 'file:///' + pageFile.replace(/\\/g, '/').replace(/ /g, '%20');
const PORT = 9339;
const click = sel => "document.querySelector('" + sel + "').click();";
const CHART = [
  ...[20, 100, 200, 0].map(p => ({ name: 'chart-running-' + (p ? p : 'none'), w: 1440, scheme: 'light', full: false, act: click('#plans [data-plan=\"' + p + '\"]') })),
  { name: 'chart-daily', w: 1440, scheme: 'light', full: false, act: click('#views [data-v=\"day\"]') },
  { name: 'chart-monthly', w: 1440, scheme: 'light', full: false, act: click('#views [data-v=\"month\"]') },
  { name: 'chart-running-375', w: 375, scheme: 'light', full: false, mobile: true, h: 1100 },
];
// Every chart view x every plan choice, with layout measurements (see MEASURE).
const PREFIX = process.env.SHOT_PREFIX || '';
const PLANS = [];
for (const v of ['cum', 'month', 'day']) for (const p of [20, 100, 200, 0])
  PLANS.push({ name: PREFIX + 'plans-' + ({ cum: 'running', month: 'monthly', day: 'daily' })[v] + '-' + (p || 'none'), w: 1440, scheme: 'light', full: false, measure: true,
    act: click('#views [data-v=\"' + v + '\"]') + click('#plans [data-plan=\"' + p + '\"]') });
// Boxes (left, top, width, height) of the parts that must not move between plan choices.
// "plot" is the chart's plot area: the .plot rect if the page has one, else the first grid line's x span.
const MEASURE = "(() => { const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(v => Math.round(v * 10) / 10); };" +
  " const svg = document.querySelector('#main svg'), pr = svg.querySelector('.plot'), g = svg.querySelector('line');" +
  " const plot = pr ? ['x', 'y', 'width', 'height'].map(a => +pr.getAttribute(a)) : g ? [+g.getAttribute('x1'), null, +g.getAttribute('x2') - +g.getAttribute('x1'), null] : null;" +
  " return JSON.stringify({ plot, main: r(document.getElementById('main')), legend: r(document.getElementById('mainL')), title: r(document.getElementById('mainT')), sub: r(document.getElementById('mainS')), value: r(document.getElementById('value')), windows: r(document.getElementById('winSec')), w5: r(document.getElementById('w5')), wk: r(document.getElementById('wk')), wtop: r(document.getElementById('wtop')) }); })()";
// Page-wide sweep: the same page in many states, with the boxes of its main parts.
const MEASURE_PAGE = "(() => { const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top + scrollY, b.width, b.height].map(v => Math.round(v * 10) / 10); };" +
  " const q = sel => [...document.querySelectorAll(sel)].map(r);" +
  " return JSON.stringify({ header: r(document.querySelector('header')), ctx: r(document.getElementById('ctx')), notice: r(document.getElementById('hist')), tiles: q('#tiles .tile'), tileDl: q('#tiles .dl'), mainSec: r(document.getElementById('main').closest('section')), plot: (p => p && ['x','y','width','height'].map(a => +p.getAttribute(a)))(document.querySelector('#main .plot')), money: [document.querySelector('#value b').textContent.split(' of use')[0].split(' ').pop(), document.querySelector('#tiles .val').textContent], value: r(document.getElementById('value')), windows: r(document.getElementById('winSec')), wtop: r(document.getElementById('wtop')), burn: r(document.getElementById('burn')), models: r(document.getElementById('models')), mtracks: q('#models .r .tr'), heat: r(document.getElementById('heat')), projects: r(document.getElementById('projects')), ptracks: q('#projects .r .tr'), sess: r(document.getElementById('sess')), sessT: r(document.getElementById('sessT')), tk: r(document.getElementById('tk')), dialog: r(document.getElementById('dlg').open ? document.querySelector('#dlg .dlg') : null) }); })()";
const sw = (name, act, extra) => Object.assign({ name: PREFIX + 'sweep-' + name, w: 1440, scheme: 'light', full: true, measure: 'page', act }, extra || {});
const SWEEP = [
  sw('base', ''),
  sw('7d', click('#presets [data-p=\"7d\"]')),
  sw('month', click('#presets [data-p=\"month\"]')),
  sw('all', click('#presets [data-p=\"all\"]')),
  sw('project', click('#projects button[data-p]')),
  sw('model', click('#models button[data-m]')),
  sw('hide', click('#hide')),
  sw('dark', '', { scheme: 'dark' }),
  sw('notice-closed', click('#histX')),
  sw('sort-cost', click('#sess th button[data-k=\"c\"]')),
  sw('search-empty', "const q = document.getElementById('q'); q.value = 'zzzz-no-match'; q.dispatchEvent(new Event('input'));"),
  sw('show-all', click('#sessMore')),
  sw('dialog', click('#sess tbody tr[data-s]'), { full: false }),
  sw('375-base', '', { w: 375, mobile: true }),
  sw('375-none', click('#plans [data-plan=\"0\"]'), { w: 375, mobile: true }),
  sw('375-monthly', click('#views [data-v=\"month\"]'), { w: 375, mobile: true }),
];
// crop: [first element, last element] (CSS selectors); the shot runs from the top of the first
// one's section to the bottom of the last one's, plus a fixed margin, never cutting a heading.
const README = [
  { name: 'demo-overview', w: 1280, scheme: 'light', crop: ['header', '#winSec'] },
  { name: 'demo-charts', w: 1280, scheme: 'light', crop: ['#main', '#heat'] },
  { name: 'demo-overview-dark', w: 1280, scheme: 'dark', crop: ['header', '#winSec'] },
];
const CROP = c => "(() => { const box = sel => { const e = document.querySelector(sel); const s = e.closest('section, header') || e; return s.getBoundingClientRect(); };" +
  " const a = box(" + JSON.stringify(c[0]) + "), b = box(" + JSON.stringify(c[1]) + "); const els = [...document.querySelectorAll('header, main section, main .value, main .tiles')].map(e => e.getBoundingClientRect()).filter(r => r.top >= a.top - 1 && r.bottom <= b.bottom + 1);" +
  " const bottom = Math.max(b.bottom, ...els.map(r => r.bottom)); return JSON.stringify([Math.max(0, a.top + scrollY - (a.top > 1 ? 16 : 0)), bottom + scrollY + 16]); })()";
const MAIN = [
  { name: '1440-light', w: 1440, scheme: 'light', full: true },
  { name: '1440-dark', w: 1440, scheme: 'dark', full: true },
  { name: '1024-light', w: 1024, scheme: 'light', full: true },
  { name: '375-light', w: 375, scheme: 'light', full: true, mobile: true },
  { name: '375-dark-top', w: 375, scheme: 'dark', full: false, mobile: true, h: 812 },
  { name: '1440-project-filter', w: 1440, scheme: 'light', full: false, act: "document.querySelector('#projects button[data-p]').click()" },
  { name: '1440-session-detail', w: 1440, scheme: 'light', full: false, act: "document.querySelector('#sess tbody tr[data-s]').click()" },
  { name: '1440-tokens-open-7d', w: 1440, scheme: 'dark', full: true, act: "document.querySelector('#presets [data-p=\"7d\"]').click(); document.getElementById('tk').open = true" },
];
// Design set: whole pages (they end at the page's own bottom edge) plus the charts crop.
// Use SHOT_PREFIX=before- / after- to compare a change.
const DESIGN = [
  { name: PREFIX + 'unslop-1440-light', w: 1440, scheme: 'light', full: true },
  { name: PREFIX + 'unslop-1440-dark', w: 1440, scheme: 'dark', full: true },
  { name: PREFIX + 'unslop-375', w: 375, scheme: 'light', full: true, mobile: true },
  { name: PREFIX + 'unslop-1440-charts', w: 1440, scheme: 'light', crop: ['#main', '#heat'] },
];
const SETS = { chart: CHART, readme: README, plans: PLANS, sweep: SWEEP, design: DESIGN, all: MAIN.concat(CHART) };
if (!SETS[SET]) { console.error('unknown set: ' + SET + ' (use ' + Object.keys(SETS).join(', ') + ')'); process.exit(1); }
const SHOTS = SETS[SET];
const metrics = {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
// One fixed browser profile folder, reused by every run and deleted once Edge has exited,
// so runs never pile up temporary profiles (each one is hundreds of MB).
const PROFILE = path.join(os.tmpdir(), 'tokenledger-edge-profile');
// Ends Edge and waits until the process (and on Windows its whole process tree) has exited.
async function stopBrowser(br, ws, cmd) {
  if (br.exitCode !== null || br.signalCode !== null) return;
  const exited = new Promise(r => br.once('exit', r));
  try { if (cmd) await Promise.race([cmd('Browser.close'), sleep(3000)]); } catch {}
  try { ws && ws.close(); } catch {}
  if (await Promise.race([exited.then(() => true), sleep(5000).then(() => false)])) return;
  if (process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(br.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else br.kill('SIGKILL');
  await Promise.race([exited, sleep(5000)]);
}
async function removeProfile() {
  for (let i = 0; i < 10 && fs.existsSync(PROFILE); i++) { try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { await sleep(500); } }
  if (fs.existsSync(PROFILE)) console.error('could not delete the browser profile folder:', PROFILE);
}
(async () => {
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  const br = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--disable-component-update', '--disable-extensions', '--disable-background-networking', '--no-default-browser-check', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, 'about:blank'], { stdio: 'ignore' });
  let ws = null, cmd = null;
  try {
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(t => t.type === 'page'); } catch {} }
  if (!target) throw new Error('Edge did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const wait = new Map(), errors = [];
  ws.addEventListener('message', e => { const m = JSON.parse(e.data);
    if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || '')); });
  cmd = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Page.enable'); if (process.env.SHOT_TZ) await cmd('Emulation.setTimezoneOverride', { timezoneId: process.env.SHOT_TZ }); await cmd('Runtime.enable'); await cmd('Log.enable');
  for (const s of SHOTS) {
    const h = s.h || 900;
    await cmd('Emulation.setDeviceMetricsOverride', { width: s.w, height: h, deviceScaleFactor: 1, mobile: !!s.mobile });
    await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: s.scheme }] });
    await cmd('Page.navigate', { url: 'about:blank' }); await sleep(150);
    await cmd('Page.navigate', { url: page + '#' + s.scheme }); await sleep(1500);
    if (s.act) { await cmd('Runtime.evaluate', { expression: s.act }); await sleep(700); }
    if (s.measure) metrics[s.name] = JSON.parse((await cmd('Runtime.evaluate', { expression: s.measure === 'page' ? MEASURE_PAGE : MEASURE, returnByValue: true })).result.value);
    const sw = (await cmd('Runtime.evaluate', { expression: 'JSON.stringify([document.documentElement.scrollWidth, document.documentElement.clientWidth, document.documentElement.scrollHeight])', returnByValue: true })).result.value;
    const [scrollW, clientW, scrollH] = JSON.parse(sw);
    let clip = null;
    if (s.crop) { const [t, b] = JSON.parse((await cmd('Runtime.evaluate', { expression: CROP(s.crop), returnByValue: true })).result.value); clip = { x: 0, y: t, width: s.w, height: Math.min(b, scrollH) - t, scale: 1 }; console.log(s.name.padEnd(22), 'crop y', Math.round(t), 'to', Math.round(t + clip.height)); }
    const shot = await cmd('Page.captureScreenshot', clip ? { format: 'png', captureBeyondViewport: true, clip } : s.full ? { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: s.w, height: scrollH, scale: 1 } } : { format: 'png' });
    fs.writeFileSync(path.join(out, s.name + '.png'), Buffer.from(shot.data, 'base64'));
    console.log(s.name.padEnd(22), 'page height', scrollH, scrollW > clientW ? 'SIDEWAYS SCROLL ' + scrollW + '>' + clientW : 'no sideways scroll');
  }
  if (Object.keys(metrics).length) { const mf = path.join(out, PREFIX + 'metrics-' + SET + '.json'); fs.writeFileSync(mf, JSON.stringify(metrics, null, 1)); console.log('measurements:', mf); }
  console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
  } finally {
    await stopBrowser(br, ws, cmd);
    await removeProfile();
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
