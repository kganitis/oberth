import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diagnose, doctorFailed, formatReport, issueUrl, ISSUE_URL_MAX, mcpState, nodeOk, scrub, serviceState, type DoctorReport, type Probes } from '../service/doctor.ts';
import { doctor, httpApi, OberthError, type Api, type DoctorResult } from '../scripts/client.ts';

const HOME = '/Users/sam';

/** Probes for a Mac where everything works; each test changes what it is about. */
function probes(over: Partial<Probes> = {}): Probes {
  const dir = mkdtempSync(join(tmpdir(), 'doctor-'));
  const configFile = join(dir, 'config.json');
  writeFileSync(configFile, '{}');
  return {
    version: '0.9.0', repoDir: `${HOME}/.oberth`, home: HOME, label: 'local.oberth', port: 7777, proxyPort: 7700,
    logDir: dir, serviceLog: join(dir, 'service.log'), stateDir: dir, configFile, configProblems: [], nodeVersion: 'v22.20.0',
    macos: async () => '26.1',
    agent: async () => ({ plist: true, loaded: true, running: true, pid: 42, node: '/opt/homebrew/bin/node' }),
    nodeVersionAt: async () => 'v22.20.0',
    service: async () => 'up',
    portHolder: async () => null,
    tokenMode: () => 0o600,
    app: async () => ({ installed: true, version: '0.9.0', running: true }),
    cli: () => true,
    mcp: async () => 'registered',
    has: () => true,
    logTail: () => ['started on http://127.0.0.1:7777/'],
    ...over,
  };
}
const check = (r: DoctorReport, id: string) => r.checks.find((c) => c.id === id);

test('nodeOk takes 22.18 and newer', () => {
  assert.ok(nodeOk('v22.18.0') && nodeOk('22.20.1') && nodeOk('v24.0.0'));
  assert.ok(!nodeOk('v22.17.9') && !nodeOk('v20.11.0'));
});

test('a Mac where everything works passes every check', async () => {
  const r = await diagnose(probes(), { proxyOn: true, proxyUp: true, health: { sessions: { ok: true, files: 3, parsed: 3, summaries: 1 }, search: { ok: true } } });
  assert.ok(r.checks.every((c) => c.state === 'ok'), JSON.stringify(r.checks.filter((c) => c.state !== 'ok')));
  assert.equal(r.dir, '~/.oberth');
  assert.match(formatReport(r), /^Oberth 0\.9\.0, Node 22\.20\.0, macOS 26\.1, in ~\/\.oberth/);
  assert.match(formatReport(r), /Everything Oberth needs works\.$/);
  assert.ok(!doctorFailed(r));
});

test('a service that is down fails, naming whatever holds its port', async () => {
  const held = await diagnose(probes({ service: async () => 'down', portHolder: async (p) => (p === 7777 ? 'python3' : null) }));
  assert.equal(check(held, 'service')!.state, 'fail');
  assert.match(check(held, 'service')!.detail, /held by python3/);
  assert.match(check(held, 'service')!.fix!, /"port" in config\.json/);
  assert.ok(doctorFailed(held));
  // without the service, what only it can check is said to wait for it
  assert.equal(check(held, 'sources')!.state, 'off');
  const free = await diagnose(probes({ service: async () => 'down' }));
  assert.match(check(free, 'service')!.fix!, /launchctl kickstart -k gui\/\$UID\/local\.oberth/);
  assert.match(formatReport(free), /1 problem\. If a fix doesn't help, oberth report/);
});

test('a service that is slow to answer warns instead of failing, unless something else holds its port', async () => {
  const r = await diagnose(probes({ service: async () => 'slow', portHolder: async () => 'node' }));
  const c = check(r, 'service')!;
  assert.equal(c.state, 'warn');
  assert.equal(c.detail, 'slow to answer on port 7777 (pid 42)');
  assert.match(c.fix!, /again when the Mac is less busy; if it still says this, launchctl kickstart/);
  assert.match(check(r, 'sources')!.detail, /once the service answers$/);
  assert.ok(!doctorFailed(r));
  const held = check(await diagnose(probes({ service: async () => 'slow', portHolder: async () => 'python3' })), 'service')!;
  assert.equal(held.state, 'fail');
  assert.match(held.detail, /held by python3/);
});

test('the service check tells a service that stalls from one that is gone or answers with an error', async (t) => {
  let answer: number | null = 200;
  const server = createServer((_req, res) => { if (answer) res.writeHead(answer).end('{}'); });
  const gone = () => { server.close(); server.closeAllConnections(); };
  t.after(gone);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const port = (server.address() as AddressInfo).port;
  assert.equal(await serviceState(port), 'up');
  answer = 500;
  assert.equal(await serviceState(port), 'down');
  answer = null;
  assert.equal(await serviceState(port, 200), 'slow');
  gone();
  assert.equal(await serviceState(port), 'down');
});

test('the launch agent: missing, not loaded, or starting a Node that is gone or too old', async () => {
  assert.equal(check(await diagnose(probes({ agent: async () => ({ plist: false, loaded: false, running: false }) })), 'agent')!.state, 'fail');
  assert.match(check(await diagnose(probes({ agent: async () => ({ plist: true, loaded: false, running: false }) })), 'agent')!.fix!, /launchctl bootstrap/);
  const gone = await diagnose(probes({ nodeVersionAt: async () => null }));
  assert.equal(check(gone, 'node')!.state, 'fail');
  assert.match(check(gone, 'node')!.detail, /is gone/);
  const old = await diagnose(probes({ nodeVersionAt: async () => 'v20.11.0' }));
  assert.match(check(old, 'node')!.detail, /older than 22\.18\.0/);
});

test('the menu bar app, the command and the MCP registration only warn', async () => {
  const r = await diagnose(probes({ app: async () => ({ installed: true, version: '0.8.0', running: true }), cli: () => false, mcp: async () => 'missing' }));
  assert.match(check(r, 'app')!.detail, /version 0\.8\.0, but Oberth is 0\.9\.0/);
  assert.equal(check(r, 'cli')!.state, 'warn');
  assert.equal(check(r, 'mcp')!.state, 'warn');
  assert.ok(!doctorFailed(r));
  assert.equal(check(await diagnose(probes({ app: async () => ({ installed: true, version: '0.9.0', running: false }) })), 'app')!.fix, 'open ~/Applications/Oberth.app');
  // no Claude Code is a choice, not a problem
  assert.equal(check(await diagnose(probes({ mcp: async () => 'no-claude' })), 'mcp')!.state, 'off');
});

test("an MCP check that ran out of time says it couldn't check, and doesn't send anyone to the installer", async () => {
  const c = check(await diagnose(probes({ mcp: async () => 'unknown' })), 'mcp')!;
  assert.equal(c.state, 'warn');
  assert.match(c.detail, /^couldn't check/);
  assert.doesNotMatch(c.detail, /not registered/);
  assert.doesNotMatch(c.fix!, /install/);
});

test('the MCP check tells a Claude Code that is too slow from one without Oberth', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'doctor-claude-')));
  const claude = (name: string, body: string) => { const f = join(dir, name); writeFileSync(f, `#!/bin/sh\n${body}\n`, { mode: 0o755 }); return f; };
  assert.equal(await mcpState(claude('has', 'exit 0')), 'registered');
  assert.equal(await mcpState(claude('hasnt', 'exit 1')), 'missing');
  assert.equal(await mcpState(claude('slow', 'exec sleep 30'), 200), 'unknown');
});

test('config problems, a token others can read, and a proxy whose port is taken', async () => {
  const r = await diagnose(probes({ configProblems: ['unknown field "bogus" (ignored)'], tokenMode: () => 0o644, portHolder: async () => 'nginx' }), { proxyOn: true, proxyUp: false });
  assert.equal(check(r, 'config')!.state, 'warn');
  assert.match(check(r, 'token')!.fix!, /chmod 600/);
  assert.match(check(r, 'proxy')!.detail, /held by nginx/);
  // the proxy module off: not checked
  assert.equal(check(await diagnose(probes(), { proxyOn: false }), 'proxy'), undefined);
});

test("unreadable Claude session files and a failing search index are warnings with a way forward", async () => {
  const r = await diagnose(probes(), { health: { sessions: { ok: false, files: 40, parsed: 0, summaries: 0 }, activity: { ok: false }, search: { ok: false }, outside: { ok: false, error: 'gh: not logged in' } } });
  assert.match(check(r, 'sessions')!.detail, /couldn't be read \(0 of 40\)/);
  assert.match(check(r, 'sessions')!.fix!, /oberth report/);
  assert.equal(check(r, 'activity')!.state, 'warn');
  assert.equal(check(r, 'search')!.state, 'warn');
  assert.match(check(r, 'outside')!.detail, /gh: not logged in/);
});

test('error lines at the end of the service log are counted, the latest quoted', async () => {
  const r = await diagnose(probes({ logTail: () => ['started', 'Error: EADDRINUSE 7700', 'fine', 'TypeError: x is undefined'] }));
  assert.equal(check(r, 'log')!.state, 'warn');
  assert.match(check(r, 'log')!.detail, /^2 error lines in its last 4 lines; the latest: TypeError/);
});

test('scrub takes out the home path, the login name, emails and long hex strings', () => {
  const s = scrub(`${HOME}/Dev/app failed for sam (Sam@example.org) token 0123456789abcdef0123456789abcdef`, HOME, 'sam');
  assert.equal(s, '~/Dev/app failed for <user> (<email>) token <hex>');
});

test('issueUrl fills the bug form, scrubbed, and keeps the newest log lines when it must cut', async () => {
  const r = await diagnose(probes());
  const url = new URL(issueUrl('https://github.com/o/oberth/issues/', r, [`${HOME}/x broke`], HOME, 'sam'));
  assert.equal(url.pathname, '/o/oberth/issues/new');
  assert.equal(url.searchParams.get('template'), 'bug_report.yml');
  assert.equal(url.searchParams.get('version'), '0.9.0');
  assert.equal(url.searchParams.get('macos'), 'macOS 26.1, Node 22.20.0');
  assert.match(url.searchParams.get('logs')!, /^oberth doctor:\nOberth 0\.9\.0/);
  assert.match(url.searchParams.get('logs')!, /~\/x broke$/);
  const long = issueUrl('https://github.com/o/oberth/issues', r, Array.from({ length: 400 }, (_, i) => `line ${i} ${'x'.repeat(60)}`), HOME, 'sam');
  assert.ok(long.length <= ISSUE_URL_MAX, String(long.length));
  assert.match(new URL(long).searchParams.get('logs')!, /line 399 x+$/);
});

test('oberth doctor asks the service, and checks from here when it is down or older than the route', async () => {
  const report = await diagnose(probes());
  const local = async (): Promise<DoctorResult> => ({ report, text: 'checked here', local: true });
  const api = (fail?: OberthError): Api => ({
    get: async () => { if (fail) throw fail; return { report, text: 'from the service', issueUrl: 'https://x/new' }; },
    post: async () => ({}), text: async () => '',
  });
  const up = await doctor({ api: api(), cwd: '/' }, local);
  assert.equal(up.text, 'from the service');
  assert.equal(up.issueUrl, 'https://x/new');
  assert.equal(up.local, false);
  assert.equal((await doctor({ api: api(new OberthError("Oberth service isn't running")), cwd: '/' }, local)).text, 'checked here');
  assert.equal((await doctor({ api: api(new OberthError('/api/doctor: not found', 2, 404)), cwd: '/' }, local)).text, 'checked here');
  await assert.rejects(doctor({ api: api(new OberthError('/api/doctor: forbidden', 2, 403)), cwd: '/' }, local), /forbidden/);
});

test("oberth doctor stops waiting for a service that stalls, before or after its headers, and checks from here", async (t) => {
  const report = await diagnose(probes());
  let mode: 'silent' | 'headers' | 'late' = 'silent';
  const server = createServer((_req, res) => {
    if (mode === 'silent') return;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (mode === 'headers') return void res.write('{"text":');
    setTimeout(() => res.end(JSON.stringify({ report, text: 'from the service' })), 100);
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const ctx = { api: httpApi(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, 'token'), cwd: '/' };
  const local = async (): Promise<DoctorResult> => ({ report, text: 'checked here', local: true });
  assert.equal((await doctor(ctx, local, 200)).text, 'checked here');
  mode = 'headers';
  assert.equal((await doctor(ctx, local, 200)).text, 'checked here');
  // slow but within the limit: its own report, which knows more
  mode = 'late';
  assert.equal((await doctor(ctx, local, 5000)).text, 'from the service');
});

test('a Homebrew install gets Homebrew fixes, and no check for the ~/.local/bin command', async () => {
  const r = await diagnose(probes({ brew: true, service: async () => 'down', app: async () => ({ installed: false, running: false }), serviceLog: '/opt/homebrew/var/log/oberth.log' }));
  assert.match(check(r, 'service')!.fix!, /^brew services restart oberth, then read \/opt\/homebrew\/var\/log\/oberth\.log/);
  assert.match(check(r, 'app')!.fix!, /^oberth setup/);
  assert.equal(check(r, 'cli'), undefined);
  assert.equal(check(r, 'agent')!.detail, 'brew services, starts at login');
});
