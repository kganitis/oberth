// Oberth's configuration: one JSON file in the state dir, read at start and again whenever it changes (watchConfig).
// Everything a person must answer for Oberth to work on their Mac lives here; everything else is code, made easy to
// change (see CUSTOMIZE.md). A missing file means the defaults below, so a fresh clone starts as is.
import { chmodSync, existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Defaults } from './types.ts';

/** A folder Oberth looks in for projects, two levels deep. The label names it in the dashboard and, for every root but the first, prefixes its project ids. */
export interface Root { path: string; label: string }

export const MODULES = ['agenda', 'logbook', 'recall', 'ideas', 'outside', 'proxy', 'backup'] as const;
export type ModuleName = (typeof MODULES)[number];
export const ASSISTANTS = ['claude', 'none'] as const;
export type AssistantId = (typeof ASSISTANTS)[number];
/** What the MCP tools may do: everything, or only read (scripts/mcpserver.ts leaves out every tool that changes something). */
export const MCP_MODES = ['full', 'read-only'] as const;
export type McpMode = (typeof MCP_MODES)[number];

export interface OberthConfig {
  roots: Root[];
  /** folder names (at a root's top level) or paths left out of Oberth */
  exclude: string[];
  /** per project id: display name, live URL, openPort */
  projects: Defaults;
  port: number;
  proxyPort: number;
  /** the app pages open in ("Safari", "Google Chrome", "Arc", …), or "default" for the system's default browser */
  browser: string;
  /** an editor id from service/editors.ts */
  editor: string;
  assistant: AssistantId;
  modules: Record<ModuleName, boolean>;
  /** the backup module's log (written by a backup script of your own) */
  backup: { log: string };
  /** whether Oberth itself counts: listed as a project when it lies in a root, its work in the Logbook and Recall, ideas for it */
  self: boolean;
  /** the MCP tools: all of them, or only those that read; read when each MCP server starts, so it applies to sessions started after */
  mcp: McpMode;
  /** where state, the token and config.json live, and where logs go; not read from the file */
  stateDir: string;
  logDir: string;
  /** where config.json was looked for, and the problems found in it (each one fell back to the default) */
  file: string;
  problems: string[];
  /** set when config.json exists but can't be used (not JSON, or not an object): a reload then keeps what is running */
  unreadable?: true;
  /** set when there is no config.json: fine at start (the defaults), kept from at a reload */
  absent?: true;
}

const home = homedir();
/** This repository: listed like any project when it lies in a root, with Launch running the demo (discover.ts). */
export const REPO_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

const expand = (p: string, h = home): string => (p === '~' ? h : p.startsWith('~/') ? join(h, p.slice(2)) : p);
const tilde = (p: string, h = home): string => (p === h ? '~' : p.startsWith(h + '/') ? `~${p.slice(h.length)}` : p);
const LABEL = /^[a-z0-9][a-z0-9-]{0,30}$/;
const LIVE_URL = /^https?:\/\/[^\s"'<>]+$/;

/** The defaults for everything; modules all on except backup, which needs a backup script of your own. */
export function defaultConfig(stateDir: string, logDir: string, h = home): Omit<OberthConfig, 'file' | 'problems'> {
  return {
    roots: [{ path: join(h, 'Dev'), label: 'dev' }],
    exclude: [],
    projects: {},
    port: 7777,
    proxyPort: 7700,
    browser: 'Safari',
    editor: 'vscode',
    assistant: 'claude',
    modules: { agenda: true, logbook: true, recall: true, ideas: true, outside: true, proxy: true, backup: false },
    backup: { log: join(h, 'Library/Logs/backup.log') },
    self: true,
    mcp: 'full',
    stateDir, logDir,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const port = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1024 && (v as number) <= 65535;

/**
 * config.json's contents, checked field by field: a field that is wrong is reported and left at its default, so a
 * typo never stops Oberth from starting. Pure, for tests: `h` stands for the home folder.
 */
export function parseConfig(raw: unknown, stateDir: string, logDir: string, h = home): Omit<OberthConfig, 'file'> {
  const c = defaultConfig(stateDir, logDir, h);
  const problems: string[] = [];
  if (raw === undefined) return { ...c, problems };
  if (!isObj(raw)) return { ...c, problems: ['config.json is not a JSON object; using the defaults'] };
  const known = new Set(['$schema', 'roots', 'exclude', 'projects', 'port', 'proxyPort', 'browser', 'editor', 'assistant', 'modules', 'backup', 'self', 'mcp']);
  for (const k of Object.keys(raw)) if (!known.has(k)) problems.push(`unknown field "${k}" (ignored)`);

  if (raw.roots !== undefined) {
    const list = Array.isArray(raw.roots) ? raw.roots : [];
    const roots: Root[] = [];
    for (const r of list) {
      const path = typeof r === 'string' ? r : isObj(r) && typeof r.path === 'string' ? r.path : undefined;
      if (!path) { problems.push(`roots: ${JSON.stringify(r)} is not a folder path`); continue; }
      const abs = resolve(expand(path, h));
      const label = isObj(r) && typeof r.label === 'string' ? r.label : basename(abs).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
      if (!LABEL.test(label)) { problems.push(`roots: the label "${label}" for ${path} must be lower case letters, digits and dashes`); continue; }
      if (roots.some((x) => x.label === label)) { problems.push(`roots: two roots are labelled "${label}"; give one a label of its own`); continue; }
      if (roots.some((x) => x.path === abs)) { problems.push(`roots: ${path} is listed twice`); continue; }
      roots.push({ path: abs, label });
    }
    if (roots.length) c.roots = roots; else problems.push('roots: no usable folder; using ~/Dev');
  }
  if (raw.exclude !== undefined) {
    if (Array.isArray(raw.exclude) && raw.exclude.every((x) => typeof x === 'string' && x)) c.exclude = raw.exclude as string[];
    else problems.push('exclude: must be a list of folder names or paths');
  }
  if (raw.projects !== undefined) {
    if (!isObj(raw.projects)) problems.push('projects: must be an object keyed by project id');
    else {
      for (const [id, v] of Object.entries(raw.projects)) {
        if (!isObj(v)) { problems.push(`projects.${id}: must be an object`); continue; }
        const d: Defaults[string] = {};
        if (typeof v.name === 'string' && v.name) d.name = v.name;
        if (typeof v.liveUrl === 'string' && LIVE_URL.test(v.liveUrl)) d.liveUrl = v.liveUrl;
        else if (v.liveUrl !== undefined) problems.push(`projects.${id}.liveUrl: must be an http(s) URL`);
        if (v.openPort === true) d.openPort = true;
        c.projects[id] = d;
      }
    }
  }
  for (const k of ['port', 'proxyPort'] as const) {
    if (raw[k] === undefined) continue;
    if (port(raw[k])) c[k] = raw[k] as number; else problems.push(`${k}: must be a port number from 1024 to 65535`);
  }
  if (c.port === c.proxyPort) { problems.push('port and proxyPort are the same; using the defaults'); c.port = 7777; c.proxyPort = 7700; }
  if (raw.browser !== undefined) {
    if (typeof raw.browser === 'string' && /^[\w .()-]{1,60}$/.test(raw.browser)) c.browser = raw.browser;
    else problems.push('browser: must be an application name, such as "Safari", or "default"');
  }
  if (raw.editor !== undefined) {
    if (typeof raw.editor === 'string' && /^[a-z0-9-]{1,30}$/.test(raw.editor)) c.editor = raw.editor;
    else problems.push('editor: must be an editor id, such as "vscode"');
  }
  if (raw.assistant !== undefined) {
    if (ASSISTANTS.includes(raw.assistant as AssistantId)) c.assistant = raw.assistant as AssistantId;
    else problems.push(`assistant: must be one of ${ASSISTANTS.join(', ')}`);
  }
  if (raw.modules !== undefined) {
    if (!isObj(raw.modules)) problems.push('modules: must be an object of module names to true or false');
    else for (const [k, v] of Object.entries(raw.modules)) {
      if (!MODULES.includes(k as ModuleName)) problems.push(`modules: unknown module "${k}" (known: ${MODULES.join(', ')})`);
      else if (typeof v !== 'boolean') problems.push(`modules.${k}: must be true or false`);
      else c.modules[k as ModuleName] = v;
    }
  }
  if (raw.backup !== undefined) {
    if (isObj(raw.backup) && typeof raw.backup.log === 'string') c.backup = { log: resolve(expand(raw.backup.log, h)) };
    else problems.push('backup: must be { "log": "<path of your backup script\'s log>" }');
  }
  if (raw.self !== undefined) {
    if (typeof raw.self === 'boolean') c.self = raw.self; else problems.push('self: must be true or false');
  }
  if (raw.mcp !== undefined) {
    if (MCP_MODES.includes(raw.mcp as McpMode)) c.mcp = raw.mcp as McpMode;
    else problems.push(`mcp: must be ${MCP_MODES.map((m) => `"${m}"`).join(' or ')}`);
  }
  return { ...c, problems };
}

/** The state dir: OBERTH_STATE_DIR when set (a second Oberth beside the installed one), else the macOS default. */
export function stateDirOf(env: NodeJS.ProcessEnv = process.env, h = home): string {
  return env.OBERTH_STATE_DIR ? resolve(expand(env.OBERTH_STATE_DIR, h)) : join(h, 'Library/Application Support/oberth');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, h = home): OberthConfig {
  const stateDir = stateDirOf(env, h);
  const logDir = env.OBERTH_STATE_DIR ? join(stateDir, 'logs') : join(h, 'Library/Logs/oberth');
  const file = join(stateDir, 'config.json');
  let raw: unknown;
  const pre: string[] = [];
  const present = existsSync(file);
  if (present) {
    try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch (e: any) { pre.push(`config.json can't be read (${e.message}); using the defaults`); }
  }
  const c = parseConfig(raw, stateDir, logDir, h);
  // valid JSON that isn't an object ([], null, "x") is as unusable as a typo
  const unusable = pre.length > 0 || (raw !== undefined && !isObj(raw));
  return { ...c, file, problems: [...pre, ...c.problems], ...(unusable ? { unreadable: true as const } : {}), ...(present ? {} : { absent: true as const }) };
}

export const config: OberthConfig = loadConfig();

/** Where the service's own output goes: the logs folder, or where Homebrew's service definition puts it (OBERTH_SERVICE_LOG). */
export const serviceLogPath = (logDir: string, env: NodeJS.ProcessEnv = process.env): string => env.OBERTH_SERVICE_LOG || join(logDir, 'service.log');

// ---------- changes while running ----------

/** What decides which parts run and where they listen: a change to these waits for a restart. */
export const RESTART_FIELDS = ['roots', 'port', 'proxyPort', 'assistant', 'modules', 'backup', 'self'] as const;

/**
 * Takes up a freshly read config into the running one: the per-project settings, exclude, browser and editor change in
 * place (the same objects the service already holds), the rest stays as it started. Returns the fields that differ
 * and wait for a restart. A config.json that can't be used (half saved, a typo, not an object) or that has gone
 * changes nothing: the running settings stay, and `error` says why.
 */
export function applyConfig(into: OberthConfig, next: OberthConfig): { restart: string[]; error?: string } {
  if (next.unreadable) return { restart: [], error: next.problems[0] };
  if (next.absent) return { restart: [], error: 'config.json is gone' };
  for (const k of Object.keys(into.projects)) delete into.projects[k];
  Object.assign(into.projects, next.projects);
  into.exclude.splice(0, into.exclude.length, ...next.exclude);
  into.browser = next.browser;
  into.editor = next.editor;
  into.mcp = next.mcp;
  into.problems = next.problems;
  return { restart: RESTART_FIELDS.filter((k) => JSON.stringify(into[k]) !== JSON.stringify(next[k])) };
}

/**
 * Calls back shortly after config.json is written. Its folder is watched, since a save often replaces the file, and
 * when config.json is a link, the folder of the file it points to as well. A watcher that fails is said in the log
 * and started again after `retryMs`, with one call back then for anything missed meanwhile.
 */
export function watchConfig(file: string, onChange: () => void, o: { retryMs?: number; log?: (msg: string) => void } = {}): () => void {
  const retryMs = o.retryMs ?? 5000;
  const log = o.log ?? ((m: string) => console.error(m));
  let timer: NodeJS.Timeout | undefined;
  let retry: NodeJS.Timeout | undefined;
  let stopped = false;
  let watchers: FSWatcher[] = [];
  const fire = () => { clearTimeout(timer); timer = setTimeout(onChange, 250); };
  const close = () => { for (const w of watchers) w.close(); watchers = []; };
  const again = (why: string) => {
    if (stopped || retry) return;
    log(`config.json: watching it failed (${why}); trying again in ${Math.round(retryMs / 1000)} s`);
    close();
    retry = setTimeout(() => { retry = undefined; if (start()) fire(); }, retryMs);
  };
  function start(): boolean {
    const targets = new Map<string, string>([[dirname(file), basename(file)]]);
    const real = realOr(file);
    if (real !== file) targets.set(dirname(real), basename(real));
    try {
      for (const [dir, name] of targets) {
        const w = watch(dir, (_event, changed) => { if (changed === name) fire(); });
        w.on('error', (e) => again(e.message));
        watchers.push(w);
      }
      return true;
    } catch (e: any) { again(e.message); return false; }
  }
  start();
  return () => { stopped = true; clearTimeout(timer); clearTimeout(retry); close(); };
}

/** A project's own settings in config.json, as the dashboard's drawer, `oberth settings` and set_settings see them. */
export interface ProjectSettings { name?: string; liveUrl?: string; openPort?: true }
/** A change to them: a field left out keeps its value, null takes it away (back to what Oberth finds). */
export type SettingsPatch = { [K in keyof ProjectSettings]?: ProjectSettings[K] | null };

/**
 * A request's change, checked: only the fields it names, so a value written by hand that it leaves alone is never
 * judged. An empty name or live URL, or openPort false, clears that field. Anything wrong throws a message for the person.
 */
export function cleanSettingsPatch(body: unknown): SettingsPatch {
  if (!isObj(body)) throw new Error('expected an object');
  const s: SettingsPatch = {};
  if (body.name !== undefined && body.name !== null) {
    if (typeof body.name !== 'string') throw new Error('the name must be text');
    const name = body.name.trim();
    if (name && (name.length > 80 || /[\u0000-\u001f\u007f]/.test(name))) throw new Error('the name must be one line of at most 80 characters');
    s.name = name || null;
  } else if (body.name === null) s.name = null;
  if (body.liveUrl !== undefined && body.liveUrl !== null) {
    if (typeof body.liveUrl !== 'string') throw new Error('the live site must be text');
    const url = body.liveUrl.trim();
    if (url && (url.length > 500 || !LIVE_URL.test(url))) throw new Error('the live site must be an http:// or https:// address');
    s.liveUrl = url || null;
  } else if (body.liveUrl === null) s.liveUrl = null;
  if (body.openPort !== undefined) {
    if (body.openPort !== true && body.openPort !== false && body.openPort !== null) throw new Error('openPort must be true or false');
    s.openPort = body.openPort === true ? true : null;
  }
  return s;
}

/**
 * Applies a change to one project's settings in config.json, keeping everything else in the file as it was: fields
 * the change leaves out stay as written, other keys of the entry stay, and an entry left empty goes. Refuses a file
 * it can't read, rather than overwrite what the person wrote. When config.json is a link, the file it points to is
 * written, so the link stays; the file keeps its permissions. Written whole and renamed into place, so a reader never
 * sees half, and a failed write leaves no temporary file behind.
 */
export function writeProjectSettings(file: string, id: string, patch: SettingsPatch): void {
  editConfig(file, (raw) => {
    const projects = projectsOf(raw);
    const entry: Record<string, unknown> = isObj(projects[id]) ? { ...projects[id] as Record<string, unknown> } : {};
    for (const [k, v] of Object.entries(patch)) { if (v === null) delete entry[k]; else if (v !== undefined) entry[k] = v; }
    if (Object.keys(entry).length) projects[id] = entry; else delete projects[id];
    raw.projects = projects;
  });
}

/** Forget: a project's entry leaves config.json and its folder joins `exclude`, so discovery never finds it again. Same care as writeProjectSettings. */
export function forgetInConfig(file: string, id: string, folder: string): void {
  editConfig(file, (raw) => {
    const projects = projectsOf(raw);
    delete projects[id];
    if (Object.keys(projects).length) raw.projects = projects; else delete raw.projects;
    if (raw.exclude !== undefined && !Array.isArray(raw.exclude)) throw new Error('config.json "exclude" isn\'t a list; fix it by hand first');
    const exclude = (raw.exclude ?? []) as unknown[];
    if (!exclude.includes(folder)) exclude.push(folder);
    raw.exclude = exclude;
  });
}

function projectsOf(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.projects !== undefined && !isObj(raw.projects)) throw new Error('config.json "projects" isn\'t an object; fix it by hand first');
  return (raw.projects ?? {}) as Record<string, unknown>;
}

/** Reads config.json, lets `change` edit it, writes it back whole and renames it into place (see writeProjectSettings). */
function editConfig(file: string, change: (raw: Record<string, unknown>) => void): void {
  let raw: Record<string, unknown> = {};
  const present = existsSync(file);
  if (present) {
    let parsed: unknown;
    try { parsed = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error("config.json isn't valid JSON; fix it by hand first"); }
    if (!isObj(parsed)) throw new Error("config.json isn't a JSON object; fix it by hand first");
    raw = parsed;
  }
  change(raw);
  const target = present ? realpathSync(file) : file;
  const mode = present ? statSync(target).mode & 0o7777 : 0o644;
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(raw, null, 2) + '\n', { mode });
    chmodSync(tmp, mode); // the umask may have narrowed it
    renameSync(tmp, target);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

// ---------- roots and project ids ----------

const realOr = (p: string): string => { try { return realpathSync(p); } catch { return p; } };

/**
 * A project's id from its root and its path inside it: the first root's projects keep their bare path
 * (`games/arcade` → `games__arcade`), so ids never change when a root is added; other roots prefix their label.
 */
export const projectId = (roots: Root[], root: Root, rel: string): string =>
  (root === roots[0] ? rel : `${root.label}/${rel}`).replaceAll('/', '__');

/** Whether a folder is left out: by name at a root's top level, or by path (absolute or ~/). */
export function excluded(exclude: string[], root: Root, rel: string, dir: string): boolean {
  const top = rel.split('/')[0];
  return exclude.some((e) => (e.includes('/') ? realOr(resolve(expand(e))) === realOr(dir) : !rel.includes('/') && e === top));
}

/** The root a folder is in (the deepest one, when roots nest) and its path inside it, or undefined. */
export function rootOf(roots: Root[], dir: string): { root: Root; rel: string } | undefined {
  const real = realOr(dir);
  let best: { root: Root; rel: string } | undefined;
  for (const r of roots) {
    const base = realOr(r.path);
    if (real === base || real.startsWith(base + '/')) {
      if (!best || base.length > realOr(best.root.path).length) best = { root: r, rel: real === base ? '' : real.slice(base.length + 1) };
    }
  }
  return best;
}

/** How a root reads in the dashboard and in messages: its path with ~ for the home folder. */
export const rootLabel = (r: Root): string => tilde(r.path);
export { tilde, expand };

// ---------- Node and PATH for launches ----------

const parseVersion = (v: string): number[] => v.replace(/^v/, '').split('.').map((n) => Number(n) || 0);
const newer = (a: number[], b: number[]): number => {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

/**
 * Node's bin dir. From nvm: the newest installed version matching the default alias, else the newest installed.
 * Without nvm: the first of Homebrew's (Apple silicon) and /usr/local/bin (the nodejs.org installer, Homebrew on Intel)
 * that has node.
 */
export function resolveNodeBin(homeDir: string = home, plain: string[] = ['/opt/homebrew/bin', '/usr/local/bin']): string {
  const versionsDir = join(homeDir, '.nvm/versions/node');
  const installed = existsSync(versionsDir) ? readdirSync(versionsDir).filter((v) => /^v\d/.test(v)) : [];
  if (installed.length === 0) return plain.find((d) => existsSync(join(d, 'node'))) ?? plain[0];
  const aliasFile = join(homeDir, '.nvm/alias/default');
  const alias = existsSync(aliasFile) ? readFileSync(aliasFile, 'utf8').trim().replace(/^v/, '') : '';
  const prefix = /^\d+(\.\d+)*$/.test(alias) ? alias.split('.').map(Number) : null;
  const matching = prefix ? installed.filter((v) => prefix.every((n, i) => parseVersion(v)[i] === n)) : [];
  const pool = matching.length ? matching : installed;
  const best = pool.sort((a, b) => newer(parseVersion(b), parseVersion(a)))[0];
  return join(versionsDir, best, 'bin');
}

export const basePath = (nodeBin: string): string => `${nodeBin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`;

