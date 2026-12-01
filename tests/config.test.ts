import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyConfig, cleanProjectSettings, excluded, loadConfig, parseConfig, projectId, rootOf, stateDirOf, watchConfig, writeProjectSettings } from '../service/config.ts';
import { makeTree } from './fixtures/tree.ts';

const H = '/Users/someone';
const parse = (raw: unknown) => parseConfig(raw, '/state', '/logs', H);

test('no config.json: the defaults, with no problems', () => {
  const c = parse(undefined);
  assert.deepEqual(c.roots, [{ path: `${H}/Dev`, label: 'dev' }]);
  assert.deepEqual(c.exclude, []);
  assert.equal(c.port, 7777);
  assert.equal(c.proxyPort, 7700);
  assert.equal(c.browser, 'Safari');
  assert.equal(c.editor, 'vscode');
  assert.equal(c.assistant, 'claude');
  assert.equal(c.modules.backup, false, 'backup needs a script of your own');
  assert.equal(c.modules.agenda, true);
  assert.deepEqual(c.problems, []);
});

test('roots: ~ is expanded, labels default to the folder name, and must be unique', () => {
  const c = parse({ roots: ['~/code', { path: '~/work/clients', label: 'clients' }, '/opt/Side Projects'] });
  assert.deepEqual(c.roots, [{ path: `${H}/code`, label: 'code' }, { path: `${H}/work/clients`, label: 'clients' }, { path: '/opt/Side Projects', label: 'side-projects' }]);
  const dup = parse({ roots: ['~/a/code', '~/b/code'] });
  assert.equal(dup.roots.length, 1);
  assert.match(dup.problems[0], /two roots are labelled "code"/);
  const none = parse({ roots: [42] });
  assert.deepEqual(none.roots, [{ path: `${H}/Dev`, label: 'dev' }]);
  assert.equal(none.problems.length, 2);
});

test('a wrong field is reported and left at its default; the rest still applies', () => {
  const c = parse({ port: 80, browser: 'Arc', editor: 'Cursor!', assistant: 'gpt', modules: { agenda: false, nope: true, recall: 'yes' }, extra: 1 });
  assert.equal(c.port, 7777);
  assert.equal(c.browser, 'Arc');
  assert.equal(c.editor, 'vscode');
  assert.equal(c.assistant, 'claude');
  assert.equal(c.modules.agenda, false);
  assert.equal(c.modules.recall, true);
  assert.equal(c.problems.length, 6);
  assert.ok(c.problems.some((p) => /unknown field "extra"/.test(p)));
});

test('projects: names, live URLs and openPort by id; a bad URL is dropped', () => {
  const c = parse({ projects: { app: { name: 'My App', liveUrl: 'https://app.example.com/', openPort: true }, site: { liveUrl: 'javascript:alert(1)' } } });
  assert.deepEqual(c.projects.app, { name: 'My App', liveUrl: 'https://app.example.com/', openPort: true });
  assert.deepEqual(c.projects.site, {});
  assert.equal(c.problems.length, 1);
});

test('the same port twice falls back to the defaults', () => {
  const c = parse({ port: 8000, proxyPort: 8000 });
  assert.deepEqual([c.port, c.proxyPort], [7777, 7700]);
});

test('OBERTH_STATE_DIR moves the state dir, its config.json and the logs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oberth-state-'));
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ port: 8777, assistant: 'none' }));
  const c = loadConfig({ OBERTH_STATE_DIR: dir }, H);
  assert.equal(c.stateDir, dir);
  assert.equal(c.logDir, join(dir, 'logs'));
  assert.equal(c.port, 8777);
  assert.equal(c.assistant, 'none');
  assert.equal(stateDirOf({}, H), `${H}/Library/Application Support/oberth`);
  writeFileSync(join(dir, 'config.json'), '{ not json');
  assert.match(loadConfig({ OBERTH_STATE_DIR: dir }, H).problems[0], /can't be read/);
});

test('ids: the first root keeps bare paths, other roots prefix their label', () => {
  const roots = [{ path: '/a', label: 'dev' }, { path: '/b', label: 'work' }];
  assert.equal(projectId(roots, roots[0], 'games/arcade'), 'games__arcade');
  assert.equal(projectId(roots, roots[1], 'api'), 'work__api');
});

test('rootOf finds the deepest root holding a folder', () => {
  const dev = makeTree({ 'app/x': '', 'inner/proj/x': '' });
  const roots = [{ path: dev, label: 'dev' }, { path: join(dev, 'inner'), label: 'inner' }];
  assert.equal(rootOf(roots, join(dev, 'app'))!.rel, 'app');
  assert.equal(rootOf(roots, join(dev, 'inner/proj'))!.root.label, 'inner');
  assert.equal(rootOf(roots, tmpdir()), undefined);
});

test('excluded: by name only at the top level, by path anywhere', () => {
  const r = { path: '/dev', label: 'dev' };
  assert.equal(excluded(['secret'], r, 'secret', '/dev/secret'), true);
  assert.equal(excluded(['secret'], r, 'group/secret', '/dev/group/secret'), false);
  assert.equal(excluded(['/dev/group/secret'], r, 'group/secret', '/dev/group/secret'), true);
});

// ---------- changes while running ----------

const withFile = (content?: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'oberth-conf-'));
  if (content !== undefined) writeFileSync(join(dir, 'config.json'), content);
  return { dir, file: join(dir, 'config.json'), load: () => loadConfig({ OBERTH_STATE_DIR: dir }, H) };
};

test('applyConfig: per-project settings, exclude, browser and editor change in place; the rest waits for a restart', () => {
  const f = withFile(JSON.stringify({ projects: { a: { name: 'A' } }, exclude: ['x'] }));
  const running = f.load();
  const projects = running.projects, exclude = running.exclude;
  writeFileSync(f.file, JSON.stringify({ projects: { b: { liveUrl: 'https://b.example' } }, exclude: ['y'], browser: 'Arc', editor: 'zed', port: 7788, modules: { ideas: false } }));
  const r = applyConfig(running, f.load());
  assert.equal(running.projects, projects, 'the same object, so the service sees it');
  assert.deepEqual(projects, { b: { liveUrl: 'https://b.example' } });
  assert.equal(running.exclude, exclude);
  assert.deepEqual(exclude, ['y']);
  assert.equal(running.browser, 'Arc');
  assert.equal(running.editor, 'zed');
  assert.deepEqual(r.restart, ['port', 'modules']);
  assert.equal(running.port, 7777, 'still listening where it started');
});

test('applyConfig: a config.json that is not JSON changes nothing', () => {
  const f = withFile(JSON.stringify({ projects: { a: { name: 'A' } } }));
  const running = f.load();
  writeFileSync(f.file, '{ "projects": ');
  const r = applyConfig(running, f.load());
  assert.match(r.error!, /can't be read/);
  assert.deepEqual(running.projects, { a: { name: 'A' } });
});

test('cleanProjectSettings: trims, leaves out empty fields, refuses what config.json would refuse', () => {
  assert.deepEqual(cleanProjectSettings({ name: '  ', liveUrl: '', openPort: false }), {});
  assert.deepEqual(cleanProjectSettings({ name: ' N ', liveUrl: ' http://n.example/x ', openPort: true }), { name: 'N', liveUrl: 'http://n.example/x', openPort: true });
  assert.throws(() => cleanProjectSettings({ liveUrl: 'ftp://n.example' }), /http/);
  assert.throws(() => cleanProjectSettings({ name: 'x'.repeat(81) }), /80/);
  assert.throws(() => cleanProjectSettings('nope'));
});

test('writeProjectSettings: changes one project and keeps the rest of the file', () => {
  const f = withFile(JSON.stringify({ roots: ['~/code'], projects: { a: { name: 'A', liveUrl: 'https://a.example', note: 'mine' }, b: { name: 'B' } } }));
  writeProjectSettings(f.file, 'a', { openPort: true });
  const raw = JSON.parse(readFileSync(f.file, 'utf8'));
  assert.deepEqual(raw, { roots: ['~/code'], projects: { a: { note: 'mine', openPort: true }, b: { name: 'B' } } });
  writeProjectSettings(f.file, 'b', {});
  assert.deepEqual(JSON.parse(readFileSync(f.file, 'utf8')).projects, { a: { note: 'mine', openPort: true } }, 'an empty entry goes');
  assert.match(readFileSync(f.file, 'utf8'), /^{\n  "roots"/, 'indented for a person to read');
});

test('writeProjectSettings: creates config.json when missing, refuses one it cannot read', () => {
  const f = withFile();
  writeProjectSettings(f.file, 'a', { name: 'A' });
  assert.deepEqual(JSON.parse(readFileSync(f.file, 'utf8')), { projects: { a: { name: 'A' } } });
  const bad = withFile('{ oops');
  assert.throws(() => writeProjectSettings(bad.file, 'a', { name: 'A' }), /fix it by hand/);
  assert.equal(readFileSync(bad.file, 'utf8'), '{ oops', 'left as it was');
  const odd = withFile(JSON.stringify({ projects: [] }));
  assert.throws(() => writeProjectSettings(odd.file, 'a', { name: 'A' }), /projects/);
});

test('watchConfig: calls back after config.json is written, not for other files', async () => {
  const f = withFile('{}');
  let calls = 0;
  const stop = watchConfig(f.file, () => calls++);
  try {
    await new Promise((r) => setTimeout(r, 600)); // macOS may still report the file's creation
    calls = 0;
    writeFileSync(join(f.dir, 'token'), 'x');
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(calls, 0);
    writeFileSync(f.file, '{"browser":"Arc"}');
    const end = Date.now() + 3000;
    while (!calls && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    assert.ok(calls >= 1);
  } finally { stop(); }
});
