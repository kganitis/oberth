import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyConfig, cleanSettingsPatch, excluded, loadConfig, parseConfig, projectId, rootOf, serviceLogPath, stateDirOf, watchConfig, writeProjectSettings, forgetInConfig } from '../service/config.ts';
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

test('applyConfig: valid JSON that is not an object, or a config.json that has gone, changes nothing', () => {
  for (const content of ['null', '[]', '"x"']) {
    const f = withFile(JSON.stringify({ projects: { a: { name: 'A' } }, exclude: ['x'] }));
    const running = f.load();
    writeFileSync(f.file, content);
    const r = applyConfig(running, f.load());
    assert.ok(r.error, content);
    assert.deepEqual(running.projects, { a: { name: 'A' } }, content);
    assert.deepEqual(running.exclude, ['x'], content);
  }
  const f = withFile(JSON.stringify({ exclude: ['x'] }));
  const running = f.load();
  rmSync(f.file);
  assert.match(applyConfig(running, f.load()).error!, /gone/);
  assert.deepEqual(running.exclude, ['x']);
  assert.equal(withFile().load().absent, true, 'no file at start: the defaults, marked');
  assert.deepEqual(withFile().load().problems, []);
});

test('cleanSettingsPatch: only the fields named; empty or false clears; refuses what config.json would refuse', () => {
  assert.deepEqual(cleanSettingsPatch({}), {});
  assert.deepEqual(cleanSettingsPatch({ openPort: true }), { openPort: true }, 'the name and live URL are not judged or touched');
  assert.deepEqual(cleanSettingsPatch({ name: '  ', liveUrl: '', openPort: false }), { name: null, liveUrl: null, openPort: null });
  assert.deepEqual(cleanSettingsPatch({ name: ' N ', liveUrl: ' http://n.example/x ' }), { name: 'N', liveUrl: 'http://n.example/x' });
  assert.deepEqual(cleanSettingsPatch({ name: null }), { name: null });
  assert.throws(() => cleanSettingsPatch({ liveUrl: 'ftp://n.example' }), /http/);
  assert.throws(() => cleanSettingsPatch({ name: 'x'.repeat(81) }), /80/);
  assert.throws(() => cleanSettingsPatch({ name: 3 }), /text/);
  assert.throws(() => cleanSettingsPatch({ openPort: 'yes' }), /true or false/);
  assert.throws(() => cleanSettingsPatch('nope'));
});

test('writeProjectSettings: changes only the fields given and keeps the rest of the file', () => {
  const long = 'L'.repeat(100);
  const f = withFile(JSON.stringify({ roots: ['~/code'], projects: { a: { name: long, liveUrl: 'https://a.example', openPort: 'yes', note: 'mine' }, b: { name: 'B' } } }));
  writeProjectSettings(f.file, 'a', { openPort: true });
  assert.deepEqual(JSON.parse(readFileSync(f.file, 'utf8')), { roots: ['~/code'], projects: { a: { name: long, liveUrl: 'https://a.example', openPort: true, note: 'mine' }, b: { name: 'B' } } },
    'a hand-written name it was not asked about stays, however long');
  writeProjectSettings(f.file, 'a', { name: null, liveUrl: null, openPort: null });
  assert.deepEqual(JSON.parse(readFileSync(f.file, 'utf8')).projects.a, { note: 'mine' });
  writeProjectSettings(f.file, 'b', { name: null });
  assert.deepEqual(JSON.parse(readFileSync(f.file, 'utf8')).projects, { a: { note: 'mine' } }, 'an empty entry goes');
  assert.match(readFileSync(f.file, 'utf8'), /^{\n  "roots"/, 'indented for a person to read');
});

test('writeProjectSettings: writes through a link to config.json, keeps its permissions, leaves nothing behind on failure', () => {
  const f = withFile();
  const elsewhere = mkdtempSync(join(tmpdir(), 'oberth-dotfiles-'));
  const real = join(elsewhere, 'config.json');
  writeFileSync(real, '{}');
  chmodSync(real, 0o600);
  symlinkSync(real, f.file);
  writeProjectSettings(f.file, 'a', { name: 'A' });
  assert.ok(lstatSync(f.file).isSymbolicLink(), 'still a link');
  assert.deepEqual(JSON.parse(readFileSync(real, 'utf8')), { projects: { a: { name: 'A' } } });
  assert.equal(statSync(real).mode & 0o777, 0o600);
  chmodSync(elsewhere, 0o500); // the folder refuses new files: the write fails
  try { assert.throws(() => writeProjectSettings(f.file, 'a', { name: 'B' })); } finally { chmodSync(elsewhere, 0o700); }
  assert.deepEqual(readdirSync(elsewhere), ['config.json']);
  assert.deepEqual(readdirSync(f.dir), ['config.json']);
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

test('watchConfig: a watcher that fails is logged and started again, with one call back for what it missed', async () => {
  const f = withFile('{}');
  const logs: string[] = [];
  let calls = 0;
  const gone = join(f.dir, 'not-yet');
  const stop = watchConfig(join(gone, 'config.json'), () => calls++, { retryMs: 200, log: (m) => logs.push(m) });
  try {
    assert.match(logs[0] ?? '', /watching it failed .*trying again/);
    // the folder appears: the next try watches it and calls back once
    const { mkdirSync } = await import('node:fs');
    mkdirSync(gone);
    const end = Date.now() + 3000;
    while (!calls && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    assert.equal(calls, 1);
  } finally { stop(); }
});


test('mcp: "full" by default, "read-only" when asked, anything else said and left at full', () => {
  assert.equal(parse({}).mcp, 'full');
  assert.equal(parse({ mcp: 'read-only' }).mcp, 'read-only');
  const bad = parse({ mcp: 'readonly' });
  assert.equal(bad.mcp, 'full');
  assert.deepEqual(bad.problems, ['mcp: must be "full" or "read-only"']);
});

test('the service log is in the logs folder unless OBERTH_SERVICE_LOG says where (a Homebrew install)', () => {
  assert.equal(serviceLogPath('/logs', {}), '/logs/service.log');
  assert.equal(serviceLogPath('/logs', { OBERTH_SERVICE_LOG: '/opt/homebrew/var/log/oberth.log' }), '/opt/homebrew/var/log/oberth.log');
});

test('forgetInConfig: the entry goes, the folder joins exclude once, everything else stays', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
  const file = join(dir, 'config.json');
  writeFileSync(file, JSON.stringify({ roots: ['~/Dev'], exclude: ['private'], projects: { app: { name: 'App' }, other: { liveUrl: 'https://x.dev' } } }));
  forgetInConfig(file, 'app', '~/Dev/app');
  forgetInConfig(file, 'app', '~/Dev/app');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { roots: ['~/Dev'], exclude: ['private', '~/Dev/app'], projects: { other: { liveUrl: 'https://x.dev' } } });
  forgetInConfig(file, 'other', '~/Dev/other');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).projects, undefined);
  writeFileSync(file, JSON.stringify({ exclude: 'oops' }));
  assert.throws(() => forgetInConfig(file, 'app', '~/Dev/app'), /exclude/);
  writeFileSync(file, '{ not json');
  assert.throws(() => forgetInConfig(file, 'app', '~/Dev/app'), /valid JSON/);
  assert.equal(readFileSync(file, 'utf8'), '{ not json');
});
