import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addAsk, Agenda, bringBack, buildAgenda, cleanAsk, closeAsk, fixFor, laterUntil, loadAgendaState, openAsks, putOffLater, THRESHOLDS, type AgendaInputs, type AgendaState } from '../service/agenda.ts';
import type { ClaudeSession } from '../service/claudesessions.ts';
import type { GitFacts } from '../service/gitinfo.ts';

const NOW = Date.parse('2026-11-05T12:00:00');
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const state = (): AgendaState => ({ asks: [], later: {} });
const session = (over: Partial<ClaudeSession> = {}): ClaudeSession => ({
  id: 'local_1', title: 'A session', folder: '/dev/app', lastActivityAt: NOW - HOUR, latestUserFrameAt: NOW - 2 * HOUR, lastTurnEdgeAt: NOW - HOUR, lastAssistantUuid: 'u1', ...over,
});
const blocked = { status: 'blocked', needsAction: 'Answer me', detail: 'stuck', forUuid: 'u1' };
const inputs = (over: Partial<AgendaInputs> = {}): AgendaInputs => ({
  roots: ['/dev'], projects: [{ id: 'app', name: 'App', dir: '/dev/app' }, { id: 'g__one', name: 'One', dir: '/dev/group/one' }, { id: 'quiet', name: 'Quiet', dir: '/dev/quiet', hidden: true }],
  sessions: [], live: new Set(), pending: new Map(), git: new Map(), backup: null, ...over,
});
const build = (over: Partial<AgendaInputs> = {}, s = state(), now = NOW) => buildAgenda(inputs(over), s, now);
const facts = (over: Partial<GitFacts> = {}): GitFacts => ({ ahead: 0, changed: 0, stashes: 0, ...over });

test('a blocked summary of the last turn is a Needs you item', () => {
  const a = build({ sessions: [session({ summary: blocked })] });
  assert.equal(a.count, 1);
  assert.deepEqual([a.needs[0].key, a.needs[0].title, a.needs[0].detail, a.needs[0].where], ['session:local_1', 'Answer me', 'stuck', 'App']);
});

test('need_input counts as blocked, and blocked needs no action text', () => {
  const a = build({ sessions: [session({ summary: { status: 'need_input', forUuid: 'u1' } })] });
  assert.equal(a.needs[0].title, 'Claude is waiting for you');
});

test('completed makes no item; failed is only worth a look', () => {
  assert.equal(build({ sessions: [session({ summary: { status: 'completed', forUuid: 'u1' } })] }).count, 0);
  const a = build({ sessions: [session({ summary: { status: 'failed', forUuid: 'u1' } })] });
  assert.equal(a.count, 0);
  assert.equal(a.look[0].title, 'The last turn failed');
});

test('a summary of an older turn, or with its fields gone, makes no item', () => {
  assert.equal(build({ sessions: [session({ summary: { ...blocked, forUuid: 'older' } })] }).count, 0);
  assert.equal(build({ sessions: [session({ summary: { status: 'blocked' } })] }).count, 0);
  assert.equal(build({ sessions: [session({ summary: undefined, lastAssistantUuid: undefined })] }).count, 0);
});

test('a new message clears the item while the turn runs, even with the process closed', () => {
  assert.equal(build({ sessions: [session({ summary: blocked, latestUserFrameAt: NOW })] }).count, 0);
});

test('a blocked session counts whether its process is alive or not', () => {
  assert.equal(build({ sessions: [session({ summary: blocked })], live: new Set() }).count, 1);
});

test('an unanswered question in a live session is a Needs you item at once, with the question as its title', () => {
  const t = { id: 't1', name: 'AskUserQuestion', at: NOW - 1000, question: 'Which one?' };
  const a = build({ sessions: [session()], live: new Set(['local_1']), pending: new Map([['local_1', t]]) });
  assert.equal(a.needs[0].title, 'Which one?');
  assert.equal(a.needs[0].fingerprint, 'tool:t1');
});

test('an unanswered question in a closed session makes no item', () => {
  const t = { id: 't1', name: 'AskUserQuestion', at: NOW - 1000 };
  assert.equal(build({ sessions: [session()], pending: new Map([['local_1', t]]) }).count, 0);
});

test('a plan waiting for approval is a Needs you item', () => {
  const t = { id: 't1', name: 'ExitPlanMode', at: NOW - 1000 };
  const a = build({ sessions: [session()], live: new Set(['local_1']), pending: new Map([['local_1', t]]) });
  assert.equal(a.needs[0].title, 'A plan is waiting for your approval');
});

test('a tool call silent for over 15 minutes is worth a look; a subagent is not', () => {
  const old = NOW - THRESHOLDS.quiet - 1000;
  const live = new Set(['local_1']);
  const a = build({ sessions: [session()], live, pending: new Map([['local_1', { id: 't', name: 'Bash', at: old }]]) });
  assert.equal(a.count, 0);
  assert.match(a.look[0].title, /^Quiet for 15 minutes/);
  assert.equal(build({ sessions: [session()], live, pending: new Map([['local_1', { id: 't', name: 'Bash', at: NOW - 1000 }]]) }).look.length, 0);
  assert.equal(build({ sessions: [session()], live, pending: new Map([['local_1', { id: 't', name: 'Agent', at: old }]]) }).look.length, 0);
});

// What Claude Code says (claude agents --json), as statusBySession hands it to the Agenda; samples from 2026-12-07's probes.
const said = (status?: 'busy' | 'idle' | 'waiting') => new Map([['local_1', status ? { status, kind: 'interactive', pid: 54263 } : { kind: 'interactive' }]]);
const bash = (at: number) => new Map([['local_1', { id: 't', name: 'Bash', at }]]);

test('a session Claude Code says is waiting is Needs you at once: a permission prompt', () => {
  const a = build({ sessions: [session()], live: new Set(['local_1']), status: said('waiting'), pending: bash(NOW - 5000) });
  assert.equal(a.needs.length, 1);
  assert.equal(a.needs[0].title, 'Claude is waiting for your permission');
  assert.equal(a.needs[0].detail, 'A session');
  assert.equal(a.needs[0].since, NOW - 5000);
  assert.equal(a.needs[0].fingerprint, 'waiting:t');
  // with no call in the transcript's tail, it dates from the session's last activity and is fingerprinted by the turn
  const b = build({ sessions: [session()], live: new Set(['local_1']), status: said('waiting') });
  assert.deepEqual([b.needs[0].since, b.needs[0].fingerprint], [NOW - HOUR, 'waiting:u1']);
});

test('waiting on a question shows the question, not the permission line', () => {
  const t = { id: 't1', name: 'AskUserQuestion', at: NOW - 1000, question: 'Which one?' };
  const a = build({ sessions: [session()], live: new Set(['local_1']), status: said('waiting'), pending: new Map([['local_1', t]]) });
  assert.deepEqual(a.needs.map((x) => x.title), ['Which one?']);
});

test('a listed session that is busy makes no item however long a tool call runs; idle makes none either', () => {
  const old = NOW - 20 * MIN;
  assert.equal(build({ sessions: [session()], live: new Set(['local_1']), status: said('busy'), pending: bash(old) }).look.length, 0);
  assert.equal(build({ sessions: [session()], live: new Set(['local_1']), status: said('idle') }).count, 0);
});

test('without a status from Claude Code the 15-minute guess still fires: not listed, or listed with a status it does not know', () => {
  const old = NOW - 20 * MIN;
  for (const status of [undefined, new Map(), said(undefined)]) {
    const a = build({ sessions: [session()], live: new Set(['local_1']), pending: bash(old), ...(status ? { status } : {}) });
    assert.match(a.look[0]?.title ?? '', /^Quiet for 15 minutes/);
  }
});

test('the other signals still count for a listed session: a blocked summary of its last turn', () => {
  assert.equal(build({ sessions: [session({ summary: blocked })], live: new Set(['local_1']), status: said('idle') }).needs[0].title, 'Answer me');
});

test('a turn cut short by quitting the app is a Needs you item', () => {
  assert.equal(build({ sessions: [session({ interruptedAwaitingPerson: true })] }).count, 1);
});

test('sessions: a group folder or ~/Dev itself shows under its title; other folders and hidden projects make nothing', () => {
  const at = (folder: string, id = 'local_1') => session({ id, folder, summary: blocked });
  assert.equal(build({ sessions: [at('/dev')] }).needs[0].where, 'A session');
  assert.equal(build({ sessions: [at('/dev/group')] }).needs[0].projectId, undefined);
  assert.equal(build({ sessions: [at('/dev/left-out')] }).count, 0);
  assert.equal(build({ sessions: [at('/tmp/scratch')] }).count, 0);
  assert.equal(build({ sessions: [at('/dev/quiet')] }).count, 0);
});

test('two sessions in a project each get their own item and action', () => {
  const a = build({ sessions: [session({ id: 'local_1', summary: blocked }), session({ id: 'local_2', summary: blocked })] });
  assert.deepEqual(a.needs.map((i) => i.action).sort((x: any, y: any) => x.sessionId.localeCompare(y.sessionId)), [{ kind: 'session', sessionId: 'local_1' }, { kind: 'session', sessionId: 'local_2' }]);
});

test('git: unpushed over a day, uncommitted over 7 days, any stash; all only worth a look', () => {
  const git = new Map([['app', facts({ ahead: 38, unpushedAt: NOW - 2 * DAY, changed: 5, changedAt: NOW - 8 * DAY, stashes: 1, stashAt: NOW - 90 * DAY })]]);
  const a = build({ git });
  assert.equal(a.count, 0);
  assert.deepEqual(a.look.map((i) => i.title), ['38 commits not pushed', '5 files not committed', '1 stash left behind']);
  assert.equal(a.look[0].key, 'git:app:unpushed');
  assert.deepEqual(a.look[0].action, { kind: 'tab', tab: 'git' });
});

test('fix: git and notes items carry a message for an assistant that asks before anything lasting; others carry none', () => {
  const git = new Map([['app', facts({ ahead: 2, unpushedAt: NOW - 2 * DAY, changed: 5, changedAt: NOW - 8 * DAY, stashes: 1, stashAt: NOW - DAY })]]);
  const a = build({ git, sessions: [session({ summary: blocked })] });
  const fix = (k: string) => a.look.find((i) => i.key === `git:app:${k}`)!.fix!;
  assert.match(fix('unpushed'), /2 commits not pushed .*Push only when I say so\./);
  assert.match(fix('uncommitted'), /5 files not committed .*Don't commit or discard anything until I say so\./);
  assert.match(fix('stash'), /1 stash left behind.*Don't apply or drop any until I say so\./);
  for (const k of ['unpushed', 'uncommitted', 'stash']) assert.doesNotMatch(fix(k), /About/, `${k} leaves the About alone: it holds plans, not history`);
  assert.equal(a.needs[0].fix, undefined, 'a session opens itself');
  const base = { level: 'needs' as const, source: 'outside' as const, projectId: 'app', where: 'App', since: NOW, fingerprint: '1' };
  assert.match(fixFor({ ...base, key: 'outside:site:app', title: 'app.example is down', detail: 'answers 502', action: { kind: 'url', url: 'https://app.example' } })!, /down: app\.example is down \(answers 502\).*before changing or redeploying/);
  assert.match(fixFor({ ...base, key: 'outside:me/app#4', title: 'Crash', detail: 'Issue #4 from sam', action: { kind: 'url', url: 'https://github.com/me/app/issues/4' } })!, /Issue #4 from sam, "Crash" \(https:\/\/github\.com\/me\/app\/issues\/4\).*Don't post anything/);
  assert.equal(fixFor({ ...base, key: 'outside:growth:app', title: '2 new stars this week', action: { kind: 'url', url: 'https://github.com/me/app' } }), undefined);
  assert.equal(fixFor({ ...base, key: 'backup', projectId: undefined, title: 'x', action: { kind: 'backup-log' } }), undefined);
});

test('git: work in progress makes no item', () => {
  const git = new Map([['app', facts({ ahead: 2, unpushedAt: NOW - HOUR, changed: 3, changedAt: NOW - DAY })]]);
  assert.equal(build({ git }).look.length, 0);
});

test('git: hidden projects are skipped, and singular text reads right', () => {
  assert.equal(build({ git: new Map([['quiet', facts({ stashes: 2 })]]) }).look.length, 0);
  const a = build({ git: new Map([['app', facts({ ahead: 1, unpushedAt: NOW - 2 * DAY, changed: 1, changedAt: NOW - 8 * DAY, stashes: 2, stashAt: NOW - DAY })]]) });
  assert.deepEqual(a.look.map((i) => i.title).sort(), ['1 commit not pushed', '1 file not committed', '2 stashes left behind']);
});

const step = (over = {}) => ({ exit: 0, failed: 0, at: NOW - HOUR, lastCleanAt: NOW - HOUR, ...over });
const daily = { snapshots: step(), restore: step() };

test('snapshots and the restore check: a failure, a day missed or no line at all is an item, with counts and no repo names', () => {
  const backup = (over = {}) => ({ exit: 0, line: 'x', at: NOW - HOUR, lastCleanAt: NOW - HOUR, ...daily, ...over });
  assert.equal(build({ backup: backup() }).count, 0);
  assert.equal(build({ backup: backup({ snapshots: step({ at: NOW - 47 * HOUR, lastCleanAt: NOW - 47 * HOUR }) }) }).count, 0);

  const failed = build({ backup: backup({ snapshots: step({ exit: 1, failed: 2, lastCleanAt: NOW - 2 * DAY }) }) }).needs[0];
  assert.deepEqual([failed.key, failed.title, failed.detail, failed.projectId, failed.action], ['backup:snapshots', 'Snapshots failed for 2 repos', 'The log names them.', undefined, { kind: 'backup-log' }]);
  assert.equal(build({ backup: backup({ restore: step({ exit: 1, failed: 1 }) }) }).needs[0].title, 'Restore check failed for 1 repo');

  const late = build({ backup: backup({ restore: step({ at: NOW - 3 * DAY, lastCleanAt: NOW - 3 * DAY }) }) }).needs[0];
  assert.deepEqual([late.key, late.title], ['backup:restore', "Restore check hasn't finished cleanly since 2 Nov"]);

  const none = build({ backup: backup({ snapshots: undefined, restore: undefined }) });
  assert.deepEqual(none.needs.map((i) => i.title), ['The backup log shows no snapshots', 'The backup log shows no restore check']);
});

test('a failing step keeps its fingerprint from one hourly retry to the next, so Later holds until something changes', () => {
  const fp = (at: number, failed: number) => build({ backup: { exit: 0, line: 'x', at: NOW, lastCleanAt: NOW, restore: step(), snapshots: step({ exit: 1, failed, at, lastCleanAt: NOW - 2 * DAY }) } }).needs[0].fingerprint;
  assert.equal(fp(NOW, 1), fp(NOW - HOUR, 1));
  assert.notEqual(fp(NOW, 1), fp(NOW, 2));
});

test('backup: a failed last run or no clean run for 24 hours is an item; a recent clean run is not', () => {
  const line = '2026-11-05 11:00:00 rsync exit 0';
  assert.equal(build({ backup: { exit: 0, line, at: NOW - HOUR, lastCleanAt: NOW - HOUR, ...daily } }).count, 0);
  const failed = build({ backup: { exit: 1, line: 'x', at: NOW - HOUR, lastCleanAt: NOW - 2 * DAY, error: 'mmap', ...daily } });
  assert.deepEqual([failed.count, failed.needs[0].title, failed.needs[0].detail, failed.needs[0].projectId], [1, "Backup hasn't finished cleanly since 3 Nov", 'mmap', undefined]);
  assert.equal(build({ backup: { exit: 0, line, at: NOW - 25 * HOUR, lastCleanAt: NOW - 25 * HOUR, ...daily } }).count, 1);
  assert.equal(build({ backup: { exit: 1, line: 'x', at: NOW } }).needs[0].title, 'The backup log shows no clean run');
});

test('later hides an item until its fingerprint changes or 7 days pass', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const git = (ahead: number) => new Map([['app', facts({ ahead, unpushedAt: NOW - 2 * DAY })]]);
  const item = build({ git: git(38) }).look[0];
  putOffLater(dir, item, NOW);
  const s = loadAgendaState(dir);
  assert.equal(build({ git: git(38) }, s).look.length, 0);
  assert.equal(build({ git: git(39) }, s).look.length, 1);
  assert.equal(build({ git: git(38) }, s, NOW + THRESHOLDS.later + 1).look.length, 1);
});

test('an item put off with Later stays listed under later, with when it comes back, until it no longer applies', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const git = (ahead: number) => new Map([['app', facts({ ahead, unpushedAt: NOW - 2 * DAY })]]);
  putOffLater(dir, build({ git: git(38) }).look[0], NOW);
  const held = build({ git: git(38) }, loadAgendaState(dir), NOW + HOUR);
  assert.deepEqual([held.look.length, held.later.length, held.later[0].key, held.later[0].laterUntil], [0, 1, 'git:app:unpushed', NOW + THRESHOLDS.later]);
  // pushed: nothing to bring back
  assert.deepEqual(build({ git: new Map() }, loadAgendaState(dir)).later, []);
  // changed: back in the list, no longer under later
  assert.deepEqual([build({ git: git(39) }, loadAgendaState(dir)).later.length, build({ git: git(39) }, loadAgendaState(dir)).look.length], [0, 1]);
});

test('later lists the soonest back first, and a held Needs you item does not count', () => {
  const s: AgendaState = { asks: [], later: { 'session:local_1': { until: NOW + 3 * DAY, fingerprint: 'summary:u1' }, 'git:app:unpushed': { until: NOW + DAY, fingerprint: '2' } } };
  const a = build({ sessions: [session({ summary: blocked })], git: new Map([['app', facts({ ahead: 2, unpushedAt: NOW - 2 * DAY })]]) }, s);
  assert.deepEqual([a.count, a.needs.length, a.later.map((it) => it.key)], [0, 0, ['git:app:unpushed', 'session:local_1']]);
});

test('Later for an hour, until tomorrow or until Monday ends at that time, and early when the item changes', () => {
  const sat = new Date(2026, 11, 5, 14, 30).getTime(); // a Saturday afternoon
  assert.equal(laterUntil('hour', sat), sat + HOUR);
  assert.equal(laterUntil('tomorrow', sat), new Date(2026, 11, 6, 9, 0).getTime());
  assert.equal(laterUntil('monday', sat), new Date(2026, 11, 7, 9, 0).getTime());
  assert.equal(laterUntil('monday', new Date(2026, 11, 7, 10, 0).getTime()), new Date(2026, 11, 14, 9, 0).getTime(), 'on a Monday: the next one');
  assert.equal(laterUntil('week', sat), sat + THRESHOLDS.later);
  const dir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const git = (ahead: number) => new Map([['app', facts({ ahead, unpushedAt: NOW - 2 * DAY })]]);
  putOffLater(dir, build({ git: git(3) }).look[0], NOW, 'hour');
  assert.equal(build({ git: git(3) }, loadAgendaState(dir), NOW + 30 * MIN).look.length, 0);
  assert.equal(build({ git: git(3) }, loadAgendaState(dir), NOW + HOUR + 1).look.length, 1, 'the hour is up');
  assert.equal(build({ git: git(4) }, loadAgendaState(dir), NOW + 30 * MIN).look.length, 1, 'it changed');
});

test('Later until it gets worse: a git item stays away while its count holds or falls, and comes back when it grows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const git = (changed: number) => new Map([['app', facts({ changed, changedAt: NOW - 8 * DAY })]]);
  const item = build({ git: git(2) }).look[0];
  assert.equal(item.source, 'git');
  putOffLater(dir, item, NOW, 'worse');
  const s = loadAgendaState(dir);
  assert.equal(s.later[item.key].worse, true);
  assert.equal(build({ git: git(2) }, s).look.length, 0);
  assert.equal(build({ git: git(1) }, s).look.length, 0, 'fewer files: still away');
  assert.equal(build({ git: git(3) }, s).look.length, 1, 'more files: back');
  assert.equal(build({ git: git(2) }, s, NOW + THRESHOLDS.laterWorse + 1).look.length, 1, 'never away for good');
  const ask = addAsk(dir, 'app', { text: 'Review it' }, NOW);
  assert.throws(() => putOffLater(dir, build({}, loadAgendaState(dir)).needs.find((it) => it.key === `ask:${ask.id}`)!, NOW, 'worse'), /only uncommitted or unpushed/);
});

test('bringBack undoes Later at once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const git = new Map([['app', facts({ ahead: 1, unpushedAt: NOW - 2 * DAY })]]);
  putOffLater(dir, build({ git }).look[0], NOW);
  bringBack(dir, 'git:app:unpushed', NOW);
  const a = build({ git }, loadAgendaState(dir));
  assert.deepEqual([a.look.length, a.later.length], [1, 0]);
});

test('asks: Needs you, then worth a look after 14 days; an unknown session falls back to the project', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const ask = addAsk(dir, 'app', { text: 'Review it', sessionId: 'local_gone' }, NOW);
  const s = loadAgendaState(dir);
  const a = build({}, s);
  assert.equal(a.needs[0].key, `ask:${ask.id}`);
  assert.deepEqual(a.needs[0].action, { kind: 'assistant' });
  assert.deepEqual(build({ sessions: [session({ id: 'local_gone' })] }, s).needs[0].action, { kind: 'session', sessionId: 'local_gone' });
  const later = build({}, s, NOW + THRESHOLDS.askOpen + 1);
  assert.deepEqual([later.count, later.look.length], [0, 1]);
});

test('asks: the same text updates the open ask, a hidden project shows none, done ones go after 30 days', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const first = addAsk(dir, 'app', { text: 'Same', detail: 'one' }, NOW);
  const again = addAsk(dir, 'app', { text: 'Same', detail: 'two' }, NOW + 1000);
  assert.equal(again.id, first.id);
  assert.deepEqual(openAsks(dir, 'app').map((a) => a.detail), ['two']);
  addAsk(dir, 'quiet', { text: 'Hidden' }, NOW);
  assert.equal(build({}, loadAgendaState(dir)).count, 1);
  assert.equal(closeAsk(dir, first.id, NOW), true);
  assert.equal(closeAsk(dir, first.id, NOW), false);
  assert.equal(loadAgendaState(dir).asks.length, 2);
  addAsk(dir, 'app', { text: 'New' }, NOW + THRESHOLDS.doneKept + 1);
  assert.equal(loadAgendaState(dir).asks.some((a) => a.id === first.id), false);
});

test('cleanAsk checks limits and drops a session id it does not recognise', () => {
  assert.throws(() => cleanAsk({}), /required/);
  assert.throws(() => cleanAsk({ text: 'x', detail: 'y'.repeat(1001) }), /longer/);
  assert.throws(() => cleanAsk({ text: 'x', detail: 3 }), /text/);
  assert.equal(cleanAsk({ text: ' x ', sessionId: '../../etc' }).sessionId, undefined);
  assert.equal(cleanAsk({ text: 'x', sessionId: 'local_ab-12' }).sessionId, 'local_ab-12');
  assert.equal(cleanAsk({ text: ' x ' }).text, 'x');
});

test('loadAgendaState survives a missing or broken file', () => {
  assert.deepEqual(loadAgendaState(join(tmpdir(), 'no-such-dir-agenda')), { asks: [], later: {} });
});

const sources = (o: { files: number; parsed: number; summaries: number; backup?: any }) => ({
  sessions: () => ({ sessions: [], files: o.files, parsed: o.parsed, summaries: o.summaries }), liveSessions: async () => new Set<string>(), pending: () => undefined, git: async () => null, backup: () => o.backup ?? null,
});

test('health says when session files exist but cannot be read, and when the backup log is unavailable', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const view = (o: Parameters<typeof sources>[0]) => new Agenda({ stateDir, roots: ['/dev'], sources: sources(o) }).view([]);
  assert.equal((await view({ files: 0, parsed: 0, summaries: 0 })).health.sessions!.ok, true);
  assert.equal((await view({ files: 9, parsed: 0, summaries: 0 })).health.sessions!.ok, false);
  assert.equal((await view({ files: 9, parsed: 9, summaries: 0 })).health.sessions!.ok, false);
  assert.equal((await view({ files: 3, parsed: 3, summaries: 0 })).health.sessions!.ok, true);
  assert.equal((await view({ files: 9, parsed: 9, summaries: 2 })).health.sessions!.ok, true);
  assert.equal((await view({ files: 0, parsed: 0, summaries: 0 })).health.backup!.ok, false);
});

test('health says when Claude Code could not be asked, and leaves it out when there is no command to ask', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const view = (activity?: () => Promise<any>) => new Agenda({ stateDir, roots: ['/dev'], sources: { ...sources({ files: 0, parsed: 0, summaries: 0 }), ...(activity ? { activity } : {}) } }).view([]);
  assert.equal((await view()).health.activity, undefined);
  assert.equal((await view(async () => undefined)).health.activity, undefined);
  assert.deepEqual((await view(async () => null)).health.activity, { ok: false });
  assert.deepEqual((await view(async () => new Map())).health.activity, { ok: true });
});

test('a session Claude Code lists counts as alive though ps misses it, and its transcript is read for a question', async () => {
  const s = session({ cliSessionId: 'c1' });
  let asked = 0;
  const a = new Agenda({ stateDir: mkdtempSync(join(tmpdir(), 'agenda-')), roots: ['/dev'], now: () => NOW, sources: {
    sessions: () => ({ sessions: [s], files: 1, parsed: 1, summaries: 1 }), liveSessions: async () => new Set<string>(),
    pending: () => { asked++; return { id: 't1', name: 'AskUserQuestion', at: NOW - 1000, question: 'Which one?' }; },
    activity: async () => new Map([['c1', { status: 'waiting' as const, kind: 'interactive' }]]), git: async () => null,
  } });
  const v = await a.view([{ id: 'app', name: 'App', dir: '/dev/app' }]);
  assert.equal(asked, 1);
  assert.deepEqual(v.needs.map((x) => x.title), ['Which one?']);
});

test('a session listed as done is not alive by that alone', async () => {
  const s = session({ cliSessionId: 'c1' });
  const a = new Agenda({ stateDir: mkdtempSync(join(tmpdir(), 'agenda-')), roots: ['/dev'], now: () => NOW, sources: {
    sessions: () => ({ sessions: [s], files: 1, parsed: 1, summaries: 1 }), liveSessions: async () => new Set<string>(),
    pending: () => ({ id: 't1', name: 'AskUserQuestion', at: NOW - 1000 }), activity: async () => new Map([['c1', { status: 'done' as const }]]), git: async () => null,
  } });
  assert.equal((await a.view([{ id: 'app', name: 'App', dir: '/dev/app' }])).count, 0);
});

test('sessions are read at most every 5 seconds and git every 30', async () => {
  let now = NOW, s = 0, g = 0;
  const a = new Agenda({ stateDir: mkdtempSync(join(tmpdir(), 'agenda-')), roots: ['/dev'], now: () => now, sources: {
    sessions: () => { s++; return { sessions: [], files: 0, parsed: 0, summaries: 0 }; }, liveSessions: async () => new Set(), pending: () => undefined, git: async () => { g++; return null; }, backup: () => null,
  } });
  const projects = [{ id: 'app', name: 'App', dir: '/dev/app' }];
  await a.view(projects); await a.view(projects);
  now += 6000; await a.view(projects);
  assert.deepEqual([s, g], [2, 1]);
  now += 30_000; await a.view(projects);
  assert.deepEqual([s, g], [3, 2]);
});

test('new work never flags the About: it holds plans, not history', () => {
  const git = new Map([['app', facts({ ahead: 0, changed: 0 })]]);
  assert.equal(build({ git }).look.length, 0);
  assert.ok(!('notes' in inputs()), 'no notes source');
});

test('outside-world items join the list, except for hidden projects', () => {
  const item = (projectId: string) => ({ key: `outside:site:${projectId}`, level: 'needs' as const, source: 'outside' as const, projectId, where: projectId, title: 'site is down', since: NOW, fingerprint: '1', action: { kind: 'url' as const, url: 'https://example.org/' } });
  const a = build({ outside: [item('app'), item('quiet')] });
  assert.deepEqual(a.needs.map((i) => i.key), ['outside:site:app']);
});

const bg = (over: Partial<import('../service/agenda.ts').BackgroundSession> = {}) => ({ sessionId: 'a3aca2cc-5686', id: 'a3aca2cc', name: 'UI review', cwd: '/dev/app', status: 'blocked', lastAt: NOW - HOUR, ...over });

test('a background session stopped on a question is a Needs you item for the project its folder is in, opened in a terminal', () => {
  const a = build({ background: [bg()], canAttach: true });
  assert.equal(a.needs.length, 1);
  const it = a.needs[0];
  assert.deepEqual([it.key, it.title, it.detail, it.where, it.since, it.source], ['background:a3aca2cc-5686', 'A background session is waiting for you', 'UI review', 'App', NOW - HOUR, 'session']);
  assert.deepEqual(it.action, { kind: 'background', id: 'a3aca2cc', cwd: '/dev/app' });
  // a folder inside the project, and the deepest project wins
  assert.equal(build({ background: [bg({ cwd: '/dev/group/one/src' })], canAttach: true }).needs[0].where, 'One');
  assert.equal(build({ background: [bg({ status: 'waiting' })], canAttach: true }).needs.length, 1);
});

test('background sessions that are busy, idle, outside every project or in a hidden one make no item; without attach the project opens', () => {
  for (const status of ['busy', 'idle', 'done', undefined]) assert.equal(build({ background: [bg({ status })], canAttach: true }).count, 0, String(status));
  assert.equal(build({ background: [bg({ cwd: '/elsewhere' })], canAttach: true }).count, 0);
  assert.equal(build({ background: [bg({ cwd: '/dev/application' })], canAttach: true }).count, 0, 'a folder that only starts with the name');
  assert.equal(build({ background: [bg({ cwd: '/dev/quiet' })], canAttach: true }).count, 0);
  assert.deepEqual(build({ background: [bg()] }).needs[0].action, { kind: 'assistant' });
  // Later holds until the transcript moves again
  assert.notEqual(build({ background: [bg()] }).needs[0].fingerprint, build({ background: [bg({ lastAt: NOW })] }).needs[0].fingerprint);
});

test('the Agenda reads background sessions from Claude Code\'s list, with when each last moved', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const list = new Map([['a3aca2cc-5686', { kind: 'background', status: 'blocked' as const, cwd: '/dev/app', id: 'a3aca2cc', name: 'UI review' }], ['i1', { kind: 'interactive', status: 'waiting' as const, cwd: '/dev/app' }]]);
  const agenda = new Agenda({ stateDir, roots: ['/dev'], sources: { ...sources({ files: 0, parsed: 0, summaries: 0 }), activity: async () => list, lastActive: (cwd, id) => (cwd === '/dev/app' && id === 'a3aca2cc-5686' ? NOW - DAY : undefined), canAttach: true }, now: () => NOW });
  const v = await agenda.view([{ id: 'app', name: 'App', dir: '/dev/app' }]);
  assert.deepEqual(v.needs.map((it) => [it.key, it.since, it.action.kind]), [['background:a3aca2cc-5686', NOW - DAY, 'background']]);
});

test('health says when the search index is broken, and leaves it out when there is none to have', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'agenda-'));
  const view = (searchIndex?: () => boolean | undefined) => new Agenda({ stateDir, roots: ['/dev'], sources: { ...sources({ files: 0, parsed: 0, summaries: 0 }), ...(searchIndex ? { searchIndex } : {}) } }).view([]);
  assert.equal((await view()).health.search, undefined);
  assert.equal((await view(() => undefined)).health.search, undefined);
  assert.deepEqual((await view(() => false)).health.search, { ok: false });
  assert.deepEqual((await view(() => true)).health.search, { ok: true });
});

test('a server that stopped answering is worth a look, opening its output; hidden projects stay quiet', () => {
  const a = build({ stalled: [{ projectId: 'app', since: NOW - 5 * MIN }, { projectId: 'quiet', since: NOW }] });
  assert.equal(a.needs.length, 0);
  assert.deepEqual(a.look.map((it) => [it.key, it.title, it.since, it.source]), [['run:app:stalled', 'The dev server stopped answering', NOW - 5 * MIN, 'run']]);
  assert.deepEqual(a.look[0].action, { kind: 'tab', tab: 'output' });
});
