// The README's screenshots, retaken from a fresh demo in headless Chrome, in light and dark.
//
//   npm run screenshots                          writes docs/screenshots/{dashboard,drawer,logbook}-{light,dark}.png
//   npm run screenshots -- --week this           the Logbook on this week instead of the last full one
//   npm run screenshots -- --out <folder> --port <port>
//
// It makes its own demo (scripts/demo.ts, in its own folder and on its own port, beside any Oberth already
// running), launches two of its projects, takes a 1280×860 window at 2× in each theme, then stops everything.
// CHROME names another Chrome or Chromium binary.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i === -1 ? undefined : args[i + 1]; };
const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(opt('out') ?? join(repo, 'docs/screenshots'));
const port = Number(opt('port') ?? 7791);
const lastWeek = (opt('week') ?? 'last') !== 'this';
const chromeBin = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const demoDir = join(tmpdir(), 'oberth-screenshots-demo');
const state = join(demoDir, '.state');
const base = `http://127.0.0.1:${port}`;
const RUN = ['trail-journal', 'games__space-dodge'];   // running in the shots; Trail Journal's drawer is the one opened
const W = 1280, H = 860, SCALE = 2;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(what: string, ms: number, probe: () => Promise<T | undefined>): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    try { const v = await probe(); if (v !== undefined) return v; } catch { /* not up yet */ }
  }
  throw new Error(`${what} didn't come up in ${ms / 1000} s`);
}

// the CLI against the demo's own state folder, so it talks to the demo and nothing else
const cli = (...a: string[]) => execFileSync(process.execPath, [join(repo, 'scripts/oberth.ts'), ...a], { env: { ...process.env, OBERTH_STATE_DIR: state }, encoding: 'utf8' });

/** A small client for Chrome's DevTools protocol over the page's WebSocket. */
async function devtools(wsUrl: string) {
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, fail) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', fail, { once: true }); });
  let seq = 0;
  const pending = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    const p = m.id && pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.error ? p.fail(new Error(m.error.message)) : p.ok(m.result);
  });
  const send = (method: string, params: object = {}): Promise<any> => new Promise((ok, fail) => {
    const id = ++seq;
    pending.set(id, { ok, fail });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return {
    send,
    close: () => ws.close(),
    js: async (expression: string) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value,
  };
}

let demo: ChildProcess | undefined, chrome: ChildProcess | undefined;
const profile = mkdtempSync(join(tmpdir(), 'oberth-screenshots-chrome-'));
try {
  demo = spawn(process.execPath, [join(repo, 'scripts/demo.ts'), '--dir', demoDir, '--port', String(port)], { stdio: 'ignore' });
  await until('the demo', 30_000, async () => ((await fetch(`${base}/api/projects`)).ok ? true : undefined));
  for (const id of RUN) console.log(cli('launch', id).trim());

  chrome = spawn(chromeBin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
    '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let errText = '';
  chrome.stderr!.on('data', (d) => { errText += d; });
  const wsBrowser = await until('Chrome', 20_000, async () => errText.match(/DevTools listening on (ws:\/\/\S+)/)?.[1]);
  const debugPort = new URL(wsBrowser).port;
  const page = await until('a Chrome page', 10_000, async () =>
    ((await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[]).find((t) => t.type === 'page'));
  const cdp = await devtools(page.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });

  mkdirSync(out, { recursive: true });
  const theme = (t: string) => cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: t }] });
  const go = async (path: string) => { await cdp.send('Page.navigate', { url: base + path }); await sleep(3000); };
  const settle = async () => { await cdp.js('document.activeElement?.blur(); scrollTo(0, 0)'); await sleep(300); };
  const shot = async (name: string) => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
    console.log(`wrote ${join(out, name)}.png`);
  };

  for (const t of ['light', 'dark']) {
    await theme(t);
    await go('/');
    await cdp.js('localStorage.clear()');   // no project left open from the other theme's pass
    await go('/');
    await cdp.js(`document.querySelector('[data-close-new].go')?.click()`);   // What's new, shown once to a fresh browser
    await settle();
    await shot(`dashboard-${t}`);
    if (!(await cdp.js(`(() => { const r = document.querySelector('.row[data-id="${RUN[0]}"]'); r?.click(); return !!r; })()`))) throw new Error(`no row for ${RUN[0]}`);
    await sleep(1500);
    await settle();
    await shot(`drawer-${t}`);
  }
  // the Logbook last: opening a week's review takes its Worth a look item off the dashboard
  for (const t of ['light', 'dark']) {
    await theme(t);
    await go('/logbook');
    if (lastWeek) { await cdp.js(`document.querySelector('#lb-prev')?.click()`); await sleep(1500); }
    await settle();
    await shot(`logbook-${t}`);
  }
  cdp.close();
} finally {
  for (const id of RUN) { try { cli('stop', id); } catch { /* not running */ } }
  chrome?.kill();
  demo?.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}
