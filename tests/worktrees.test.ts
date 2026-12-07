import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { makeTree } from './fixtures/tree.ts';
import { parseWorktrees, worktreeProjects, Worktrees } from '../service/worktrees.ts';
import type { Project } from '../service/types.ts';

const PORCELAIN = `worktree /dev/app
HEAD 1111111111111111111111111111111111111111
branch refs/heads/main

worktree /dev/app/.claude/worktrees/feature-x
HEAD 2222222222222222222222222222222222222222
branch refs/heads/claude/feature-x

worktree /tmp/detached
HEAD 3333333333333333333333333333333333333333
detached

worktree /gone/old
HEAD 4444444444444444444444444444444444444444
branch refs/heads/old
prunable gitdir file points to non-existent location
`;

test('parseWorktrees reads git worktree list --porcelain: path, branch, prunable, bare', () => {
  assert.deepEqual(parseWorktrees(PORCELAIN), [
    { path: '/dev/app', branch: 'main', bare: false, prunable: false },
    { path: '/dev/app/.claude/worktrees/feature-x', branch: 'claude/feature-x', bare: false, prunable: false },
    { path: '/tmp/detached', bare: false, prunable: false },
    { path: '/gone/old', branch: 'old', bare: false, prunable: true },
  ]);
  assert.deepEqual(parseWorktrees('worktree /srv/repo.git\nbare\n'), [{ path: '/srv/repo.git', bare: true, prunable: false }]);
  assert.deepEqual(parseWorktrees('nonsense'), []);
});

const DEV = JSON.stringify({ scripts: { dev: 'vite' } });
const parentAt = (dir: string, extra: Partial<Project> = {}): Project =>
  ({ id: 'app', relPath: 'app', dir, name: 'App', kind: 'app', starter: { type: 'npm-dev', devScript: 'dev' }, scripts: { dev: 'vite' }, needsInstall: false, ...extra });

test('worktreeProjects: runnable worktrees only, each with its own id, address and name', () => {
  const root = realpathSync(makeTree({
    'app/package.json': DEV, 'app/.git/HEAD': '',
    'app/.claude/worktrees/feature-x/package.json': DEV,
    'app/.claude/worktrees/docs-only/README.md': '', // nothing to launch
    'listed/package.json': DEV, // a worktree listed as a project of its own
    'Odd Name!/package.json': DEV,
  }));
  const app = join(root, 'app');
  const entries = [
    { path: app, branch: 'main', bare: false, prunable: false },
    { path: join(app, '.claude/worktrees/feature-x'), branch: 'claude/feature-x', bare: false, prunable: false },
    { path: join(app, '.claude/worktrees/docs-only'), branch: 'docs', bare: false, prunable: false },
    { path: join(root, 'listed'), branch: 'l', bare: false, prunable: false },
    { path: join(root, 'missing'), branch: 'm', bare: false, prunable: false },
    { path: join(root, 'Odd Name!'), bare: false, prunable: false },
  ];
  const got = worktreeProjects(parentAt(app), entries, new Set([join(root, 'listed')]));
  assert.deepEqual(got.map((w) => [w.id, w.name, w.host, w.branch, w.worktreeOf, w.starter.type]), [
    ['app~feature-x', 'App (claude/feature-x)', 'feature-x.app', 'claude/feature-x', 'app', 'npm-dev'],
    ['app~odd-name', 'App (Odd Name!)', 'odd-name.app', undefined, 'app', 'npm-dev'],
  ]);
  assert.equal(got[0].needsInstall, true); // no node_modules in the new worktree yet
  // a project's own address name carries over: tune-picker → feature-x.tune-picker
  assert.equal(worktreeProjects(parentAt(app, { host: 'tune-picker' }), entries.slice(0, 2), new Set())[0].host, 'feature-x.tune-picker');
});

test('worktreeProjects: a worktree without its own .oberth.json uses the main checkout\'s', () => {
  const root = makeTree({ 'app/.oberth.json': JSON.stringify({ command: ['python3', 'serve.py'] }), 'app/.git/HEAD': '', 'wt/serve.txt': '' });
  const got = worktreeProjects(parentAt(join(root, 'app')), [{ path: join(root, 'wt'), branch: 'b', bare: false, prunable: false }], new Set());
  assert.deepEqual(got.map((w) => w.starter), [{ type: 'override', argv: ['python3', 'serve.py'] }]);
});

test('Worktrees looks in the background, only in projects that hold their own repository, and answers from the last look', async () => {
  const root = makeTree({ 'app/package.json': DEV, 'app/.git/HEAD': '', 'app/wt/package.json': DEV, 'sub/package.json': DEV });
  const asked: string[] = [];
  let now = 0;
  const w = new Worktrees({
    now: () => now, maxAgeMs: 1000,
    list: async (dir) => { asked.push(dir); return `worktree ${join(root, 'app')}\nbranch refs/heads/main\n\nworktree ${join(root, 'app/wt')}\nbranch refs/heads/wt\n`; },
  });
  const projects = [parentAt(join(root, 'app')), { ...parentAt(join(root, 'sub')), id: 'sub', relPath: 'sub' }];
  assert.deepEqual(w.of(projects), []); // the first look has only started
  await w.refresh(projects);
  assert.deepEqual(w.of(projects).map((x) => x.id), ['app~wt']);
  assert.deepEqual(asked, [join(root, 'app')]); // sub has no .git folder of its own
  // a project no longer listed takes its worktrees with it
  assert.deepEqual(w.of(projects.slice(1)), []);
  now = 5000;
  w.of(projects);
  await w.refresh(projects);
  assert.equal(asked.length, 2);
});
