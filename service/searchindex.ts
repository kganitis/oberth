// A full-text index of what people wrote: what was said in assistant sessions (prompts and replies, without tool
// calls or their output) and the projects' docs. Code stays on ripgrep (recall.ts). The index is a cache in the
// state folder: deleting it loses nothing, and the service builds it again in the background.
//
// node:sqlite is still marked experimental, so every call to it is in this file.

import { spawn } from 'node:child_process';
import { chmodSync, createReadStream, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { DatabaseSync } from 'node:sqlite';
import { isPrompt } from './logbook.ts';

/** Bump when what is stored changes: an index of another version is dropped and built again. */
const VERSION = 1;
const DOC_EXTS = ['md', 'mdx', 'markdown', 'txt', 'rst', 'adoc'];
/** Docs are stored in pieces this many lines long, so one file can give more than one hit. */
const CHUNK_LINES = 40;
const SNIPPET = 160;
/** How many matches are read before they are grouped by session or file and ranked again. */
const CANDIDATES = 400;
const SKIP = ['node_modules', 'dist', 'build', 'target', '.venv', 'venv', '__pycache__'];

// ---------------------------------------------------------------------------------------------------------------
// Words

const MARKS = /\p{M}/gu;
/**
 * Lowercase, accents and other marks dropped, final sigma as sigma. SQLite's own diacritic folding leaves Greek
 * accents alone, so the text and the query are both brought to this form before they reach it.
 */
export function normalise(s: string): string {
  return s.normalize('NFD').replace(MARKS, '').toLowerCase().replace(/ς/g, 'σ');
}

export interface Query {
  /** each word normalised, or the whole phrase as one entry */
  words: string[];
  phrase: boolean;
}

/** A query in double quotes is a phrase; otherwise every word must be there, in any order. */
export function parseQuery(q: string): Query {
  const t = q.trim();
  if (t.length > 2 && t.startsWith('"') && t.endsWith('"')) {
    const inner = normalise(t.slice(1, -1)).replace(/\s+/g, ' ').trim();
    return { words: inner ? [inner] : [], phrase: true };
  }
  return { words: normalise(t).split(/\s+/).filter(Boolean), phrase: false };
}

const WORDY = /[\p{L}\p{N}]/u;
const PLAIN = /^[\p{L}\p{N}]+$/u;
/**
 * The FTS5 query for parsed words, or undefined when nothing in it can be searched. Every word is quoted, so FTS5
 * syntax typed by accident (`-`, `:`, `*`, `NEAR`, `OR`) is only ever text. Longer plain words also match as a
 * prefix, so "deploy" finds "deployed".
 */
export function ftsQuery(q: Query): string | undefined {
  const parts = q.words.filter((w) => WORDY.test(w)).map((w) => {
    const quoted = `"${w.replace(/"/g, '""')}"`;
    return !q.phrase && w.length >= 5 && PLAIN.test(w) ? `${quoted}*` : quoted;
  });
  return parts.length ? parts.join(' ') : undefined;
}

/** Whether text has every word of the query (or the phrase), compared in normal form. For text kept in memory. */
export function hasAll(text: string, q: Query): boolean {
  if (!q.words.length) return false;
  const n = normalise(text);
  return q.words.every((w) => n.includes(w));
}

/**
 * Where in text the words sit closest together: the start of the stretch of about 100 characters that holds the
 * most of them, earliest first. Found in normal form, given as a position in text itself; -1 when none is there.
 */
export function locate(text: string, words: string[]): number {
  let norm = '';
  const at: number[] = [];
  for (let i = 0; i < text.length;) {
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    const n = normalise(ch);
    for (let k = 0; k < n.length; k++) at.push(i);
    norm += n;
    i += ch.length;
  }
  const found = words.map((w) => {
    const all: number[] = [];
    for (let i = norm.indexOf(w); i >= 0 && all.length < 200; i = norm.indexOf(w, i + 1)) all.push(i);
    return all;
  });
  let best = -1, most = 0;
  for (const start of found.flat().sort((x, y) => x - y)) {
    const n = found.filter((all) => all.some((i) => i >= start && i <= start + 100)).length;
    if (n > most) { most = n; best = start; }
  }
  return best < 0 ? -1 : at[best];
}

/** A piece of text around position `at`, on one line, about 160 characters long. */
export function cut(text: string, at: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  // positions move when whitespace is squeezed, so find the same place in the flat text
  const before = text.slice(0, Math.max(0, at)).replace(/\s+/g, ' ').trimStart().length;
  const from = flat.length <= SNIPPET ? 0 : Math.max(0, Math.min(before - 50, flat.length - SNIPPET));
  return `${from > 0 ? '…' : ''}${flat.slice(from, from + SNIPPET)}${from + SNIPPET < flat.length ? '…' : ''}`;
}

/** A snippet around the first word of the query found in text. */
export function wordSnippet(text: string, q: Query): string {
  return cut(text, Math.max(0, locate(text, q.words)));
}

// ---------------------------------------------------------------------------------------------------------------
// Transcripts

export interface Spoken { who: 'You' | 'Claude'; text: string; at: number }

/** What a transcript line says in words: a prompt, or Claude's reply. Claude Code's private format, so anything unexpected gives nothing. */
export function spoken(line: string): Spoken | undefined {
  let e: any;
  try { e = JSON.parse(line); } catch { return undefined; }
  const blocks = (c: unknown): string => (Array.isArray(c) ? c.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n') : '');
  let who: 'You' | 'Claude', text: string;
  try {
    if (isPrompt(e)) {
      who = 'You';
      text = typeof e.message.content === 'string' ? e.message.content : blocks(e.message.content);
    } else if (e?.type === 'assistant' && !e.isSidechain) {
      who = 'Claude';
      text = blocks(e.message?.content);
    } else return undefined;
  } catch { return undefined; }
  if (!text.trim()) return undefined;
  const at = Date.parse(e.timestamp);
  return { who, text, at: Number.isNaN(at) ? 0 : at };
}

/**
 * Lines that can't be a prompt or a reply with text are skipped before they are even made into strings: most of a
 * transcript is tool calls and their output, often megabytes a line.
 */
const mayBeSpoken = (l: Buffer) => (l.includes('"type":"user"') && !l.includes('"tool_result"')) || (l.includes('"type":"assistant"') && l.includes('"type":"text"'));

/**
 * Reads a transcript from byte `from` to `to`, giving what was said, and the byte after the last whole line, where
 * the next read starts. A line still being written is left for then.
 */
export async function readSpoken(file: string, from: number, to: number): Promise<{ said: Spoken[]; next: number }> {
  const said: Spoken[] = [];
  if (to <= from) return { said, next: from };
  let next = from;
  // the start of a line still being read, in the pieces it came in, joined once it ends
  let pending: Buffer[] = [];
  const take = (line: Buffer) => { if (mayBeSpoken(line)) { const s = spoken(line.toString('utf8')); if (s) said.push(s); } };
  for await (const chunk of createReadStream(file, { start: from, end: to - 1, highWaterMark: 1 << 20 }) as AsyncIterable<Buffer>) {
    let pos = 0, nl: number;
    while ((nl = chunk.indexOf(10, pos)) >= 0) {
      const piece = chunk.subarray(pos, nl);
      const line = pending.length ? Buffer.concat([...pending, piece]) : piece;
      next += line.length + 1;
      pending = [];
      pos = nl + 1;
      take(line);
    }
    if (pos < chunk.length) pending.push(chunk.subarray(pos));
  }
  return { said, next };
}

// ---------------------------------------------------------------------------------------------------------------
// The index

export interface SaidHit { file: string; who: 'You' | 'Claude'; at: number; text: string; score: number }
export interface DocHit { path: string; root: string; line: number; text: string; score: number }

export interface IndexOptions {
  /** Claude Code's transcripts folder; absent means there are none to index */
  transcriptsRoot?: string;
  /** the folders whose docs are indexed: every listed project */
  docRoots: () => string[];
  rg?: string;
  log?: (m: string) => void;
  now?: () => number;
}

interface FileRow { path: string; kind: string; size: number; mtime: number; offset: number }

const tick = () => new Promise<void>((r) => setImmediate(r));

/** Whether this Node has node:sqlite at all; without it there is no index to have, which isn't a fault. */
export function sqliteAvailable(): boolean {
  try { createRequire(import.meta.url)('node:sqlite'); return true; } catch { return false; }
}

export class SearchIndex {
  private db: DatabaseSync;
  private o: IndexOptions;
  private built = false;
  private failed?: string;
  private running?: Promise<void>;
  private timer?: NodeJS.Timeout;

  /** Opens (or makes) the index; undefined when node:sqlite or FTS5 isn't there, so search goes on without it. */
  static open(file: string, o: IndexOptions): SearchIndex | undefined {
    let sqlite: typeof import('node:sqlite');
    try { sqlite = createRequire(import.meta.url)('node:sqlite'); } catch { return undefined; }
    const make = () => {
      // the text of every session in one file: owner-only, like the token (SQLite gives its -wal and -shm the same)
      writeFileSync(file, '', { flag: 'a', mode: 0o600 });
      for (const f of [file, `${file}-wal`, `${file}-shm`]) { try { chmodSync(f, 0o600); } catch { /* not made yet */ } }
      return new SearchIndex(new sqlite.DatabaseSync(file), o);
    };
    try { return make(); } catch (err) {
      // a cache, so a file that can't be read is thrown away and made again
      o.log?.(`search index: ${(err as Error).message}; starting it again`);
      try {
        for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true });
        return make();
      } catch (again) { o.log?.(`search index left out: ${(again as Error).message}`); return undefined; }
    }
  }

  constructor(db: DatabaseSync, o: IndexOptions) {
    this.db = db;
    this.o = o;
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (version !== VERSION) {
      db.exec('DROP TABLE IF EXISTS said; DROP TABLE IF EXISTS docs; DROP TABLE IF EXISTS files;');
      db.exec(`
        CREATE VIRTUAL TABLE said USING fts5(body, file UNINDEXED, folder UNINDEXED, who UNINDEXED, at UNINDEXED, raw UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');
        CREATE VIRTUAL TABLE docs USING fts5(body, path UNINDEXED, root UNINDEXED, line UNINDEXED, raw UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');
        CREATE TABLE files (path TEXT PRIMARY KEY, kind TEXT NOT NULL, size INTEGER NOT NULL, mtime REAL NOT NULL, offset INTEGER NOT NULL);
        PRAGMA user_version = ${VERSION};`);
    }
    // a pass that finished before means the index answers at once, and the next pass only adds what is new
    this.built = (db.prepare('SELECT count(*) AS n FROM files').get() as { n: number }).n > 0;
  }

  /** Whether a whole pass has finished, so the index can answer instead of ripgrep. */
  ready(): boolean { return this.built; }

  /** False while the last pass failed: what the index has may be out of date, and the Agenda's health says so. */
  healthy(): boolean { return !this.failed; }

  /** Builds in the background: the first pass after `delayMs` (so the first page serves first), then every `everyMs`. */
  start(delayMs = 10_000, everyMs = 5 * 60_000): void {
    const run = () => {
      this.refresh().then(() => { this.failed = undefined; }, (err) => {
        this.failed = (err as Error).message;
        this.o.log?.(`search index: ${this.failed}`);
      }).finally(() => {
        this.timer = setTimeout(run, everyMs);
        this.timer.unref();
      });
    };
    this.timer = setTimeout(run, delayMs);
    this.timer.unref();
  }

  close(): void {
    clearTimeout(this.timer);
    try { this.db.close(); } catch { /* closed already */ }
  }

  /** One pass: new and grown transcripts, changed docs, and whatever is gone. Calls during a pass share it. */
  refresh(): Promise<void> {
    this.running ??= this.pass().finally(() => { this.running = undefined; });
    return this.running;
  }

  private async pass(): Promise<void> {
    const known = new Map<string, FileRow>();
    for (const r of this.db.prepare('SELECT path, kind, size, mtime, offset FROM files').all() as unknown as FileRow[]) known.set(r.path, r);
    const seen = new Set<string>();

    for (const [file, st] of this.transcripts()) {
      seen.add(file);
      const k = known.get(file);
      if (k && k.size === st.size && k.mtime === st.mtimeMs) continue;
      // transcripts only grow; one that got shorter was written again, so it is read from the start
      const from = k && st.size >= k.offset ? k.offset : 0;
      const { said, next } = await readSpoken(file, from, st.size);
      this.write(() => {
        if (from === 0) this.db.prepare('DELETE FROM said WHERE file = ?').run(file);
        const add = this.db.prepare('INSERT INTO said (body, file, folder, who, at, raw) VALUES (?, ?, ?, ?, ?, ?)');
        for (const s of said) add.run(normalise(s.text), file, dirname(file), s.who, s.at, s.text);
        this.saveFile({ path: file, kind: 'said', size: st.size, mtime: st.mtimeMs, offset: next });
      });
      await tick();
    }

    const docs = await this.docFiles();
    if (docs) {
      for (const [path, { root, size, mtimeMs }] of docs) {
        seen.add(path);
        const k = known.get(path);
        if (k && k.size === size && k.mtime === mtimeMs) continue;
        let text: string;
        try { text = readFileSync(path, 'utf8'); } catch { continue; }
        this.write(() => {
          this.db.prepare('DELETE FROM docs WHERE path = ?').run(path);
          const add = this.db.prepare('INSERT INTO docs (body, path, root, line, raw) VALUES (?, ?, ?, ?, ?)');
          const lines = text.split('\n');
          for (let i = 0; i < lines.length; i += CHUNK_LINES) {
            const raw = lines.slice(i, i + CHUNK_LINES).join('\n');
            if (raw.trim()) add.run(normalise(raw), path, root, i + 1, raw);
          }
          this.saveFile({ path, kind: 'doc', size, mtime: mtimeMs, offset: size });
        });
        await tick();
      }
    }

    // gone from disk, or from the projects: their docs only when the docs could be listed this time
    this.write(() => {
      for (const k of known.values()) {
        if (seen.has(k.path) || (k.kind === 'doc' && !docs)) continue;
        this.db.prepare(k.kind === 'said' ? 'DELETE FROM said WHERE file = ?' : 'DELETE FROM docs WHERE path = ?').run(k.path);
        this.db.prepare('DELETE FROM files WHERE path = ?').run(k.path);
      }
    });
    this.built = true;
  }

  private write(f: () => void): void {
    this.db.exec('BEGIN');
    try { f(); this.db.exec('COMMIT'); } catch (err) { this.db.exec('ROLLBACK'); throw err; }
  }

  private saveFile(r: FileRow): void {
    this.db.prepare('INSERT OR REPLACE INTO files (path, kind, size, mtime, offset) VALUES (?, ?, ?, ?, ?)').run(r.path, r.kind, r.size, r.mtime, r.offset);
  }

  /** Every transcript one level under each folder of the transcripts root; subagents' are deeper and left out. */
  private transcripts(): Map<string, { size: number; mtimeMs: number }> {
    const out = new Map<string, { size: number; mtimeMs: number }>();
    const root = this.o.transcriptsRoot;
    if (!root) return out;
    let folders: string[];
    try { folders = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(root, d.name)); } catch { return out; }
    for (const dir of folders) {
      let names: string[];
      try { names = readdirSync(dir).filter((n) => n.endsWith('.jsonl')); } catch { continue; }
      for (const n of names) {
        try { const st = statSync(join(dir, n)); if (st.isFile()) out.set(join(dir, n), { size: st.size, mtimeMs: st.mtimeMs }); } catch { /* gone since */ }
      }
    }
    return out;
  }

  /** The docs of every listed project, as `rg --files` finds them (so .gitignore holds); undefined when rg can't run. */
  private docFiles(): Promise<Map<string, { root: string; size: number; mtimeMs: number }> | undefined> {
    const roots = this.o.docRoots().slice().sort((a, b) => b.length - a.length);
    const out = new Map<string, { root: string; size: number; mtimeMs: number }>();
    if (!roots.length) return Promise.resolve(out);
    const args = ['--files', '--no-config', '--no-messages', '--max-filesize', '1M', '--glob', `*.{${DOC_EXTS.join(',')}}`, ...SKIP.flatMap((g) => ['--glob', `!${g}`]), '--', ...roots];
    return new Promise((resolve) => {
      const child = spawn(this.o.rg ?? 'rg', args, { stdio: ['ignore', 'pipe', 'ignore'] });
      let failed = false;
      child.on('error', () => { failed = true; resolve(undefined); });
      createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (path) => {
        const root = roots.find((r) => path.startsWith(`${r}/`));
        if (!root) return;
        try { const st = statSync(path); out.set(path, { root, size: st.size, mtimeMs: st.mtimeMs }); } catch { /* gone since */ }
      });
      child.on('close', () => { if (!failed) resolve(out); });
    });
  }

  /**
   * What was said that has every word, in the given transcript folders or files: the best message of each
   * transcript, best first. A message by the person, and a newer one, rank a little ahead.
   */
  sessions(query: string, where: { folders: string[]; files: string[] }, limit: number): SaidHit[] {
    const match = ftsQuery(parseQuery(query));
    if (!match) return [];
    let rows: { file: string; who: string; at: number; raw: string; rank: number }[];
    try {
      rows = this.db.prepare(`SELECT file, who, at, raw, bm25(said) AS rank FROM said
        WHERE said MATCH ? AND (folder IN (SELECT value FROM json_each(?)) OR file IN (SELECT value FROM json_each(?)))
        ORDER BY rank LIMIT ${CANDIDATES}`).all(match, JSON.stringify(where.folders), JSON.stringify(where.files)) as typeof rows;
    } catch { return []; }
    const now = this.o.now?.() ?? Date.now();
    const best = new Map<string, SaidHit>();
    // a resumed or forked session starts with a copy of the one before, so the same message is often in several transcripts
    for (const r of rows) {
      const ageDays = Math.max(0, (now - Number(r.at)) / 86_400_000);
      // bm25 is lower for better matches; take a little off for the person's own words and for recent ones
      const score = r.rank - (r.who === 'You' ? 0.5 : 0) - 2 * Math.max(0, 1 - ageDays / 365);
      const was = best.get(r.file);
      if (!was || score < was.score) best.set(r.file, { file: r.file, who: r.who === 'You' ? 'You' : 'Claude', at: Number(r.at), text: r.raw, score });
    }
    const said = new Set<string>();
    return [...best.values()].sort((a, b) => a.score - b.score).filter((h) => {
      const key = `${h.who}\0${h.at}\0${h.text}`;
      if (said.has(key)) return false;
      said.add(key);
      return true;
    }).slice(0, limit);
  }

  /** Pieces of docs under the given folders that have every word, best first, at most three from one file. */
  docs(query: string, roots: string[], limit: number): DocHit[] {
    const q = parseQuery(query);
    const match = ftsQuery(q);
    if (!match) return [];
    let rows: { path: string; root: string; line: number; raw: string; rank: number }[];
    try {
      rows = this.db.prepare(`SELECT path, root, line, raw, bm25(docs) AS rank FROM docs
        WHERE docs MATCH ? AND root IN (SELECT value FROM json_each(?)) ORDER BY rank LIMIT ${CANDIDATES}`).all(match, JSON.stringify(roots)) as typeof rows;
    } catch { return []; }
    const per = new Map<string, number>();
    const out: DocHit[] = [];
    for (const r of rows) {
      if (out.length >= limit) break;
      const n = per.get(r.path) ?? 0;
      if (n >= 3) continue;
      per.set(r.path, n + 1);
      // the line of the first word, not the first line of the piece
      const at = Math.max(0, locate(r.raw, q.words));
      const line = Number(r.line) + (r.raw.slice(0, at).match(/\n/g)?.length ?? 0);
      const own = r.raw.split('\n')[line - Number(r.line)] ?? r.raw;
      out.push({ path: r.path, root: r.root, line, text: own, score: r.rank });
    }
    return out;
  }
}
