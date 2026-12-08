import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forgetPlan, forgetState } from '../service/forget.ts';

test('forgetState: About, asks, put-off items, ideas, settings, old activity and logs of one project only', () => {
  const state = mkdtempSync(join(tmpdir(), 'state-')), logs = mkdtempSync(join(tmpdir(), 'logs-'));
  const w = (f: string, v: unknown) => writeFileSync(join(state, f), JSON.stringify(v));
  const r = (f: string) => JSON.parse(readFileSync(join(state, f), 'utf8'));
  const far = Date.now() + 86_400_000;
  w('about.json', { app: { description: 'a' }, app2: { description: 'b' } });
  w('agenda.json', { asks: [{ id: 'k1', projectId: 'app', text: 'x' }, { id: 'k2', projectId: 'app2', text: 'y' }], later: { 'git:app:uncommitted': { until: far }, 'git:app2:stash': { until: far }, 'ask:k1': { until: far }, 'run:app:stalled': { until: far }, 'outside:site:app': { until: far }, 'session:s1': { until: far } } });
  w('ideas.json', { ideas: [{ id: 'i1', title: 'for app', projectId: 'app', notes: [] }, { id: 'i2', title: 'became app', notes: [], state: 'started', started: { projectId: 'app' } }, { id: 'i3', title: 'for app2', projectId: 'app2', notes: [] }] });
  w('settings.json', { hidden: ['app', 'app2'], pinned: ['app'], lastLaunched: { app: 1, app2: 2 } });
  w('activity.imported.json', [{ id: 'app', at: 1 }, { id: 'app2', at: 2 }]);
  for (const f of ['app.log', 'app.prev.log', 'app.script.test.log', 'app2.log', 'app__sub.log']) writeFileSync(join(logs, f), '');
  assert.deepEqual(forgetPlan(state, logs, 'app'), { about: true, asks: 1, ideas: 2, logs: 3, pinnedOrHidden: true });
  forgetState(state, logs, 'app');
  assert.deepEqual(Object.keys(r('about.json')), ['app2']);
  assert.deepEqual(r('agenda.json').asks.map((a: any) => a.id), ['k2']);
  assert.deepEqual(Object.keys(r('agenda.json').later).sort(), ['git:app2:stash', 'session:s1']);
  assert.deepEqual(r('ideas.json').ideas.map((i: any) => i.id), ['i3']);
  assert.deepEqual(r('settings.json'), { hidden: ['app2'], pinned: [], lastLaunched: { app2: 2 } });
  assert.deepEqual(r('activity.imported.json'), [{ id: 'app2', at: 2 }]);
  assert.deepEqual(readdirSync(logs).sort(), ['app2.log', 'app__sub.log']);
  assert.deepEqual(forgetPlan(state, logs, 'app'), { about: false, asks: 0, ideas: 0, logs: 0, pinnedOrHidden: false });
});

test('forgetState: missing or unreadable files are left as they are', () => {
  const state = mkdtempSync(join(tmpdir(), 'state-')), logs = join(state, 'no-logs');
  writeFileSync(join(state, 'about.json'), '{ broken');
  forgetState(state, logs, 'app');
  assert.equal(readFileSync(join(state, 'about.json'), 'utf8'), '{ broken');
  assert.deepEqual(readdirSync(state), ['about.json']);
});
