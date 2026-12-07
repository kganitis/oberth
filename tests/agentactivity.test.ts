import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import {
  agentActivityReader, claudeStates, findClaudeCli, parseAgentList, statusBySession, type AgentActivity, type ClaudeSession,
} from '../service/claudesessions.ts';
import { makeTree } from './fixtures/tree.ts';

// Shaped after `claude agents --json` on 2026-12-07 (Claude Code 2.1.317 and 2.1.337), with made-up paths and names.
// Interactive sessions carry `status`; a background one carries `state` and no pid.
const PROBE = JSON.stringify([
  { id: 'a3aca2cc', cwd: '/dev/arcade', kind: 'background', startedAt: 1788328969481, sessionId: 'a3aca2cc-5686-4fbd-ba69-3487f65473c4', name: 'UI review', state: 'blocked' },
  { pid: 37750, cwd: '/dev/app', kind: 'interactive', startedAt: 1796583155442, sessionId: '19da7112-fae7-460a-abac-9dfae46a1ace', name: 'app', status: 'idle' },
  { pid: 67460, cwd: '/dev/console', kind: 'interactive', startedAt: 1796640272007, sessionId: '66108f23-75f7-4290-8fef-9ce1c467899f', name: 'console', status: 'busy' },
  // a permission prompt for `touch` was up the whole time this one was watched
  { pid: 54263, cwd: '/tmp/probe', kind: 'interactive', startedAt: 1796644482246, sessionId: '9c2cf4c6-43ee-48e4-b847-dc09a9d14b20', name: 'probe-1e', status: 'waiting' },
]);

test('parseAgentList reads interactive and background sessions by their session id', () => {
  const a = parseAgentList(PROBE)!;
  assert.equal(a.size, 4);
  assert.deepEqual(a.get('9c2cf4c6-43ee-48e4-b847-dc09a9d14b20'), { status: 'waiting', kind: 'interactive', pid: 54263, cwd: '/tmp/probe', name: 'probe-1e' });
  assert.equal(a.get('66108f23-75f7-4290-8fef-9ce1c467899f')!.status, 'busy');
  assert.equal(a.get('19da7112-fae7-460a-abac-9dfae46a1ace')!.status, 'idle');
  const bg = a.get('a3aca2cc-5686-4fbd-ba69-3487f65473c4')!;
  assert.deepEqual([bg.status, bg.kind, bg.pid], ['blocked', 'background', undefined]);
  assert.equal(parseAgentList('[]')!.size, 0);
});

test('parseAgentList keeps a session with a status it does not know, without the status', () => {
  const a = parseAgentList(JSON.stringify([{ sessionId: 's1', status: 'pondering', pid: 5 }, { sessionId: 's2', status: 7 }]))!;
  assert.deepEqual(a.get('s1'), { pid: 5 });
  assert.deepEqual(a.get('s2'), {});
});

test('parseAgentList gives nothing for output that is not a list, and skips entries without a session id', () => {
  for (const out of ['', 'Error: unknown command', '{"sessions":[]}', 'null', '[{"sessionId":']) assert.equal(parseAgentList(out), undefined);
  const a = parseAgentList(JSON.stringify([null, 'x', { status: 'busy' }, { sessionId: '', status: 'busy' }, { sessionId: 's', status: 'busy' }]))!;
  assert.deepEqual([...a.keys()], ['s']);
});

test('findClaudeCli looks in ~/.local/bin first, then Homebrew and /usr/local', () => {
  const at = (...have: string[]) => findClaudeCli('/home/me', (p) => have.includes(p));
  assert.equal(at('/home/me/.local/bin/claude', '/opt/homebrew/bin/claude'), '/home/me/.local/bin/claude');
  assert.equal(at('/usr/local/bin/claude'), '/usr/local/bin/claude');
  assert.equal(at(), undefined);
  // on disk: only an executable file counts
  const home = makeTree({ '.local/bin/claude': '#!/bin/sh\n' });
  const cli = join(home, '.local/bin/claude');
  assert.notEqual(findClaudeCli(home), cli);
  chmodSync(cli, 0o755);
  assert.equal(findClaudeCli(home), cli);
});

test('the reader asks at most every few seconds, says undefined with no command and null when asking fails', async () => {
  let now = 0, runs = 0, result: AgentActivity | undefined = parseAgentList(PROBE);
  const read = agentActivityReader({ cli: () => '/bin/claude', read: async () => { runs++; return result; }, now: () => now });
  assert.equal((await read())!.size, 4);
  now += 1000; await read();
  assert.equal(runs, 1);
  now += 5000; result = undefined;
  assert.equal(await read(), null);
  assert.equal(runs, 2);
  const none = agentActivityReader({ cli: () => undefined, read: async () => { runs++; return result; } });
  assert.equal(await none(), undefined);
  assert.equal(runs, 2);
});

const session = (over: Partial<ClaudeSession>): ClaudeSession => ({
  id: 'local_1', title: 'A session', folder: '/dev/app', lastActivityAt: 30, latestUserFrameAt: 10, lastTurnEdgeAt: 20, ...over,
});

test('statusBySession matches the app\'s sessions to Claude Code\'s by the CLI session id', () => {
  const sessions = [session({ id: 'local_1', cliSessionId: '9c2cf4c6-43ee-48e4-b847-dc09a9d14b20' }), session({ id: 'local_2', cliSessionId: 'gone' }), session({ id: 'local_3' })];
  const by = statusBySession(sessions, parseAgentList(PROBE));
  assert.deepEqual([...by.keys()], ['local_1']);
  assert.equal(by.get('local_1')!.status, 'waiting');
  assert.equal(statusBySession(sessions, null).size, 0);
  assert.equal(statusBySession(sessions, undefined).size, 0);
});

test('claude state: a listed session is working only while busy, whatever the turn edges say; unlisted ones fall back to them', () => {
  const dir = makeTree({ 'x.txt': '' });
  const s = session({ id: 'local_1', folder: realpathSync(dir), cliSessionId: 'c1', latestUserFrameAt: 10, lastTurnEdgeAt: 20 });
  const states = (status: string | undefined, live = new Set<string>()) => claudeStates([dir], [s], live, new Map([['c1', status ? { status: status as 'busy' } : {}]])).get(dir)!.working;
  assert.equal(states('busy'), true, 'the session file has not caught up yet');
  assert.equal(states('shell'), true);
  assert.equal(states('waiting', new Set(['local_1'])), false);
  assert.equal(states('idle', new Set(['local_1'])), false);
  // listed with a status it doesn't know, or not listed: the old rule (live, and the last message after the last turn end)
  const midTurn = { ...s, latestUserFrameAt: 25 };
  assert.equal(claudeStates([dir], [midTurn], new Set(['local_1']), new Map([['c1', {}]])).get(dir)!.working, true);
  assert.equal(claudeStates([dir], [midTurn], new Set(['local_1']), null).get(dir)!.working, true);
  assert.equal(claudeStates([dir], [midTurn], new Set(), new Map()).get(dir)!.working, false);
});
