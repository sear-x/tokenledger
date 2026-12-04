// Takes screenshots of a tokenledger page with Edge or Chrome in headless mode (no packages;
// uses Node's built-in WebSocket and the browser's DevTools protocol). Opens only the local file.
//   node test/screenshots.js [page.html] [out folder] [set: all|chart|readme]
// Defaults: ./claude-usage.html in the repo, PNGs to screenshots/ (git-ignored).
// It captures WHATEVER page you give it: a page built from your own logs shows your real
// project names and costs. Only commit screenshots of --demo pages (docs/ uses those).
// Browser path: EDGE env var, else the usual Windows Edge location. SHOT_TZ sets the time zone.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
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
const README = [
  { name: 'demo-light', w: 1280, scheme: 'light', full: false, h: 860 },
  { name: 'demo-dark', w: 1280, scheme: 'dark', full: false, h: 860 },
  { name: 'demo-daily', w: 1280, scheme: 'light', full: false, h: 860, act: click('#views [data-v=\"day\"]') },
];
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
const SHOTS = SET === 'chart' ? CHART : SET === 'readme' ? README : MAIN.concat(CHART);
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ccu-edge-'));
  const br = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()).find(t => t.type === 'page'); } catch {} }
  if (!target) throw new Error('Edge did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const wait = new Map(), errors = [];
  ws.addEventListener('message', e => { const m = JSON.parse(e.data);
    if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || '')); });
  const cmd = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Page.enable'); if (process.env.SHOT_TZ) await cmd('Emulation.setTimezoneOverride', { timezoneId: process.env.SHOT_TZ }); await cmd('Runtime.enable'); await cmd('Log.enable');
  for (const s of SHOTS) {
    const h = s.h || 900;
    await cmd('Emulation.setDeviceMetricsOverride', { width: s.w, height: h, deviceScaleFactor: 1, mobile: !!s.mobile });
    await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: s.scheme }] });
    await cmd('Page.navigate', { url: 'about:blank' }); await sleep(150);
    await cmd('Page.navigate', { url: page + '#' + s.scheme }); await sleep(1500);
    if (s.act) { await cmd('Runtime.evaluate', { expression: s.act }); await sleep(700); }
    const sw = (await cmd('Runtime.evaluate', { expression: 'JSON.stringify([document.documentElement.scrollWidth, document.documentElement.clientWidth, document.documentElement.scrollHeight])', returnByValue: true })).result.value;
    const [scrollW, clientW, scrollH] = JSON.parse(sw);
    const shot = await cmd('Page.captureScreenshot', s.full ? { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: s.w, height: scrollH, scale: 1 } } : { format: 'png' });
    fs.writeFileSync(path.join(out, s.name + '.png'), Buffer.from(shot.data, 'base64'));
    console.log(s.name.padEnd(22), 'page height', scrollH, scrollW > clientW ? 'SIDEWAYS SCROLL ' + scrollW + '>' + clientW : 'no sideways scroll');
  }
  console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
  ws.close(); br.kill();
  await sleep(500); try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
})().catch(e => { console.error(e.message); process.exit(1); });
