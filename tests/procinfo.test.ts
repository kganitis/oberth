import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { groupsStats } from '../service/procinfo.ts';

test('groupsStats: memory, CPU and processes of a real process group, nothing for one that is gone', async () => {
  const pgid = Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(process.pid)], { encoding: 'utf8' }).trim());
  const m = await groupsStats([pgid, 999_999_999]);
  const s = m.get(pgid)!;
  assert.ok(s.memory > 1024 * 1024 && s.processes >= 1 && s.cpu >= 0, JSON.stringify(s));
  assert.equal(m.has(999_999_999), false);
  assert.equal((await groupsStats([])).size, 0);
});
