import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { transcriptFolder, type ClaudeSession } from '../service/claudesessions.ts';
import { Recall, type RecallProject } from '../service/recall.ts';
import { cut, ftsQuery, hasAll, locate, normalise, parseQuery, readSpoken, SearchIndex, wordSnippet } from '../service/searchindex.ts';
import { makeTree } from './fixtures/tree.ts';

const said = (type: 'user' | 'assistant', text: string, at = '2026-11-01T10:00:00Z', uuid = 'u1') => JSON.stringify({
  type, uuid, timestamp: at,
  message: { content: type === 'user' ? text : [{ type: 'text', text }] },
}) + '\n';
const toolOutput = (text: string) => JSON.stringify({ type: 'user', uuid: 'u2', timestamp: '2026-11-01T10:00:00Z', message: { content: [{ type: 'tool_result', content: text }] } }) + '\n';
const toolCall = (text: string) => JSON.stringify({ type: 'assistant', uuid: 'u3', timestamp: '2026-11-01T10:00:00Z', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: text } }] } }) + '\n';
const NOW = Date.parse('2026-12-01T00:00:00Z');

function setup(files: Record<string, string> = {}) {
  const app = realpathSync(makeTree({ 'src/main.ts': 'const port = 1;\n', 'docs/guide.md': 'Intro.\n', ...files }));
  const other = realpathSync(makeTree({ 'README.md': 'Other things.\n' }));
  const projects: RecallProject[] = [{ id: 'app', name: 'App', dir: app }, { id: 'other', name: 'Other', dir: other }];
  const root = mkdtempSync(join(tmpdir(), 'index-'));
  const state = mkdtempSync(join(tmpdir(), 'index-state-'));
  const path = (dir: string, name: string) => join(root, transcriptFolder(dir), name);
  const write = (dir: string, name: string, body: string) => {
    mkdirSync(join(root, transcriptFolder(dir)), { recursive: true });
    writeFileSync(path(dir, name), body);
  };
  const index = SearchIndex.open(join(state, 'search.db'), { transcriptsRoot: root, docRoots: () => projects.map((p) => p.dir), now: () => NOW })!;
  let sessions: ClaudeSession[] = [];
  const recall = new Recall({ projects: () => projects, sessions: () => sessions, about: () => ({}), transcriptsRoot: root, index });
  return { app, other, projects, root, state, path, write, index, recall, setSessions: (s: ClaudeSession[]) => { sessions = s; } };
}

test('normalise drops case and accents, Greek ones too, and folds final sigma', () => {
  assert.equal(normalise('Κόσμε'), 'κοσμε');
  assert.equal(normalise('ΚΑΎΣΙΜΟ'), 'καυσιμο');
  assert.equal(normalise('λόγος'), 'λογοσ');
  assert.equal(normalise('ϊΐ Café'), 'ιι cafe');
});

test('a query is its words, or a phrase in double quotes', () => {
  assert.deepEqual(parseQuery('  Login  Redirect '), { words: ['login', 'redirect'], phrase: false });
  assert.deepEqual(parseQuery('"Arcade  Game"'), { words: ['arcade game'], phrase: true });
  assert.deepEqual(parseQuery('""'), { words: ['""'], phrase: false });
});

test('every FTS5 operator stays text', () => {
  assert.equal(ftsQuery(parseQuery('a - b')), '"a" "b"');
  assert.equal(ftsQuery(parseQuery('NEAR(x y) col:val foo* OR NOT')), '"near(x" "y)" "col:val" "foo*" "or" "not"');
  assert.equal(ftsQuery(parseQuery('say "hi"')), '"say" """hi"""');
  assert.equal(ftsQuery(parseQuery('deploy readiness')), '"deploy"* "readiness"*');
  assert.equal(ftsQuery(parseQuery('"deploy readiness"')), '"deploy readiness"');
  assert.equal(ftsQuery(parseQuery('- * :')), undefined);
});

test('hasAll, locate and the snippet find words in any order and form, and show the original text', () => {
  const q = parseQuery('καυσιμο μαγικο');
  assert.ok(hasAll('Το μαγικό πεδίο και το καύσιμο.', q));
  assert.ok(!hasAll('Το μαγικό πεδίο.', q));
  // the stretch with both words wins over the first lone one
  const text = `μαγικό ${'x '.repeat(100)} καύσιμο και μαγικό`;
  assert.equal(locate(text, q.words), text.lastIndexOf('καύσιμο'));
  assert.equal(locate('nothing here', q.words), -1);
  assert.ok(wordSnippet(`${'a '.repeat(200)}Το Καύσιμο είναι μαγικό ${'b '.repeat(200)}`, q).includes('Το Καύσιμο είναι μαγικό'));
  assert.equal(cut('a\n  b', 0), 'a b');
});

test('readSpoken keeps prompts and replies, and leaves a half-written last line for next time', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spoken-'));
  const file = join(dir, 't.jsonl');
  const whole = said('user', 'first words') + toolOutput('secret output') + toolCall('rm thing') + said('assistant', 'a reply');
  const half = said('user', 'later words').slice(0, 20);
  writeFileSync(file, whole + half);
  const a = await readSpoken(file, 0, Buffer.byteLength(whole + half));
  assert.deepEqual(a.said.map((s) => `${s.who}: ${s.text}`), ['You: first words', 'Claude: a reply']);
  assert.equal(a.next, Buffer.byteLength(whole));
  appendFileSync(file, said('user', 'later words').slice(20));
  const b = await readSpoken(file, a.next, Buffer.byteLength(whole + said('user', 'later words')));
  assert.deepEqual(b.said.map((s) => s.text), ['later words']);
});

test('the index grows with a transcript, rereads one written again, and forgets one removed', async () => {
  const { app, write, path, index } = setup();
  assert.equal(index.ready(), false);
  write(app, 's1.jsonl', said('user', 'set the login redirect') + toolOutput('port 5173 login redirect'));
  await index.refresh();
  assert.equal(index.ready(), true);
  const where = { folders: [join(path(app, 'x'), '..')], files: [] };
  assert.equal(index.sessions('redirect login', where, 10).length, 1);
  // only what was said: tool output isn't indexed
  assert.equal(index.sessions('5173', where, 10).length, 0);

  appendFileSync(path(app, 's1.jsonl'), said('assistant', 'Pinned to port 5173', '2026-11-02T10:00:00Z', 'u9'));
  await index.refresh();
  assert.equal(index.sessions('5173', where, 10)[0]?.text, 'Pinned to port 5173');
  assert.equal(index.sessions('login', where, 10).length, 1, 'nothing is indexed twice');

  write(app, 's1.jsonl', said('user', 'short'));
  await index.refresh();
  assert.equal(index.sessions('login', where, 10).length, 0);
  assert.equal(index.sessions('short', where, 10).length, 1);

  rmSync(path(app, 's1.jsonl'));
  await index.refresh();
  assert.equal(index.sessions('short', where, 10).length, 0);
});

test('a built index answers at once after a restart, and a damaged file is made again', async () => {
  const { app, write, state, index, projects } = setup();
  write(app, 's1.jsonl', said('user', 'zebra crossing'));
  await index.refresh();
  index.close();
  const again = SearchIndex.open(join(state, 'search.db'), { transcriptsRoot: '/nowhere', docRoots: () => projects.map((p) => p.dir) })!;
  assert.equal(again.ready(), true);
  assert.equal(statSync(join(state, 'search.db')).mode & 0o777, 0o600);
  again.close();
  writeFileSync(join(state, 'search.db'), 'not a database at all, just text that is long enough to be read as a header');
  const fresh = SearchIndex.open(join(state, 'search.db'), { transcriptsRoot: '/nowhere', docRoots: () => [] });
  assert.ok(fresh);
  assert.equal(fresh.ready(), false);
  fresh.close();
});

test('ranking: every word must be there; the person and newer messages come a little ahead; copies show once', async () => {
  const { app, write, path, index } = setup();
  write(app, 'old.jsonl', said('assistant', 'the zebra crossing rule', '2025-01-01T10:00:00Z'));
  write(app, 'new.jsonl', said('assistant', 'the zebra crossing rule', '2026-11-30T10:00:00Z'));
  write(app, 'one.jsonl', said('assistant', 'only zebra here', '2026-11-30T10:00:00Z'));
  write(app, 'copy.jsonl', said('assistant', 'the zebra crossing rule', '2026-11-30T10:00:00Z'));
  await index.refresh();
  const where = { folders: [join(path(app, 'x'), '..')], files: [] };
  const hits = index.sessions('crossing zebra', where, 10);
  assert.equal(hits.length, 2);
  assert.deepEqual(hits.map((h) => h.at), [Date.parse('2026-11-30T10:00:00Z'), Date.parse('2025-01-01T10:00:00Z')]);
});

test('docs are indexed in pieces, give the line of the match and at most three hits a file', async () => {
  const lines = Array.from({ length: 200 }, (_, i) => (i % 40 === 5 ? `the zebra rule ${i}` : `line ${i}`));
  const { index, projects } = setup({ 'docs/long.md': lines.join('\n'), 'notes.txt': 'zebra notes\n', 'node_modules/x/README.md': 'zebra\n' });
  await index.refresh();
  const hits = index.docs('zebra', projects.map((p) => p.dir), 10);
  const long = hits.filter((h) => h.path.endsWith('long.md'));
  assert.equal(long.length, 3);
  assert.ok(long.every((h) => h.text === `the zebra rule ${h.line - 1}`));
  assert.ok(hits.some((h) => h.path.endsWith('notes.txt')));
  assert.ok(!hits.some((h) => h.path.includes('node_modules')));
  assert.equal(index.docs('zebra', [projects[1].dir], 10).length, 0, 'only the folders asked for');
});

test('Recall uses ripgrep until the index is built, then the index, which finds words in any order and without accents', async () => {
  const { app, other, write, recall, index } = setup({ 'docs/guide.md': 'Το καύσιμο είναι μαγικό.\n' });
  write(app, 's1.jsonl', said('user', 'Pin the Login redirect to one port'));
  write(other, 's2.jsonl', said('user', 'login redirect port elsewhere'));
  const before = await recall.search('port redirect');
  assert.equal(before.hits.filter((h) => h.kind === 'sessions').length, 0, 'ripgrep: one literal string');

  await index.refresh();
  const after = await recall.search('port redirect');
  const sessions = after.hits.filter((h) => h.kind === 'sessions');
  assert.deepEqual(sessions.map((h) => h.project).sort(), ['App', 'Other']);
  assert.ok(sessions.find((h) => h.project === 'App')!.snippet.startsWith('You: Pin the Login redirect'));
  assert.deepEqual(recall.open(sessions[0].key)?.type, 'claude');

  const greek = await recall.search('μαγικο καυσιμο');
  assert.deepEqual(greek.hits.map((h) => `${h.kind} ${h.title}`), ['docs docs/guide.md:1']);
  assert.equal(greek.hits[0].snippet, 'Το καύσιμο είναι μαγικό.');

  const only = await recall.search('login', { project: 'app' });
  assert.deepEqual(only.hits.map((h) => h.project), ['App']);
  // code still comes from ripgrep
  assert.deepEqual((await recall.search('const port')).hits.map((h) => `${h.kind} ${h.title}`), ['code src/main.ts:1']);
});

test('Recall without an index still searches as before', async () => {
  const app = realpathSync(makeTree({ 'docs/a.md': 'zebra rule\n' }));
  const recall = new Recall({ projects: () => [{ id: 'app', name: 'App', dir: app }], about: () => ({ app: { notes: 'The Zebra crossing, κόσμε.' } }) });
  const { hits } = await recall.search('crossing zebra');
  assert.deepEqual(hits.map((h) => h.kind), ['notes']);
  assert.equal((await recall.search('κοσμε')).hits.length, 1, 'Abouts match without accents');
  assert.deepEqual((await recall.search('zebra rule')).hits.map((h) => h.kind), ['docs']);
});
