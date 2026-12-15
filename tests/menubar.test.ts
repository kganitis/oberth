// The menu bar app against a fake service that answers, stalls or is gone. It builds the real Oberth.swift with
// OBERTH_CHECK, which prints the menu instead of showing it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const hasSwift = (() => { try { execFileSync('xcrun', ['--find', 'swiftc'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const SLOW = 'Oberth is slow to answer', DOWN = 'Oberth service not running';

test('the menu bar keeps the last list while the service is slow, and says not running only when it is gone', { skip: !hasSwift && 'needs swiftc', timeout: 240_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'menubar-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, 'check');
  execFileSync('swiftc', ['-D', 'OBERTH_CHECK', '-o', bin, join(import.meta.dirname, '../menubar/Oberth.swift'), '-framework', 'AppKit', '-framework', 'UserNotifications'], { stdio: 'pipe' });

  let stall = true;
  const project = { id: 'shop', name: 'Shop', kind: 'web', status: 'stopped', mode: 'local', hidden: false, foreign: [] };
  const need = { key: 'k', projectId: 'shop', where: 'Shop', title: 'Pick a colour', source: 'ask', fingerprint: 'f' };
  const server = createServer((req, res) => {
    if (stall) return;
    const body = req.url === '/api/projects' ? [project] : req.url === '/api/agenda' ? { needs: [need], count: 1 } : req.url === '/api/config' ? {} : null;
    res.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const gone = () => { server.close(); server.closeAllConnections(); };
  t.after(gone);

  // the app finds its port in config.json under the home folder
  const state = join(home, 'Library/Application Support/oberth');
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, 'config.json'), JSON.stringify({ port: (server.address() as AddressInfo).port }));
  const app = spawn(bin, { env: { ...process.env, CFFIXED_USER_HOME: home }, stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => { app.kill(); });
  const lines = createInterface({ input: app.stdout })[Symbol.asyncIterator]();
  const poll = async (): Promise<{ rows: string[]; tooltip: string }> => {
    app.stdin.write('\n');
    const l = await lines.next();
    assert.ok(!l.done, 'the menu bar app ended');
    return JSON.parse(l.value);
  };

  // slow before any list came: nothing to show yet, but not "not running"
  const first = await poll();
  assert.deepEqual(first.rows, [SLOW, 'Quit']);
  assert.equal(first.tooltip, SLOW);

  stall = false;
  const up = await poll();
  assert.ok(up.rows.includes('Shop') && up.rows.includes('Shop · Pick a colour'), JSON.stringify(up));
  assert.ok(!up.rows.includes(SLOW));

  stall = true;
  const slow = await poll();
  assert.deepEqual(slow.rows, [SLOW, ...up.rows]);
  assert.equal(slow.tooltip, `1 needs you · ${SLOW}`);

  gone();
  const down = await poll();
  assert.deepEqual(down.rows, [DOWN, 'Quit']);
  assert.equal(down.tooltip, DOWN);
});
