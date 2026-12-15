// What the oberth CLI and the MCP server share: talking to the running service, finding a project from an id or a path,
// and each operation, which returns text instead of printing it, so both can present the same answers.
import { readFileSync, realpathSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { resolve } from 'node:path';
import { stripAnsi } from '../service/ansi.ts';
import { LAUNCHERS } from '../service/launchers.ts';
import { config, excluded, projectId, REPO_DIR, rootLabel, rootOf, serviceLogPath, type Root } from '../service/config.ts';
import { diagnose, formatReport, issueUrl, lastLines, realProbes, type DoctorReport } from '../service/doctor.ts';

/** A failure to report as it is; code 2 means the project couldn't be found or the service is down, as in the CLI. */
export class OberthError extends Error {
  code: number;
  /** the service's HTTP status, when it answered with an error */
  status?: number;
  constructor(message: string, code = 2, status?: number) { super(message); this.code = code; this.status = status; }
}

export interface Api {
  /** timeout (ms): give up after that long; without one, a slow service is waited for */
  get(path: string, timeout?: number): Promise<any>;
  post(path: string, body: unknown): Promise<any>;
  /** a plain-text route, such as a project's log */
  text(path: string): Promise<string>;
}

export const BASE = `http://127.0.0.1:${config.port}`;
/** Installed with Homebrew: the formula's oberth command sets this, and brew services runs the service. */
export const BREW = process.env.OBERTH_BREW === '1';
/** The launchd label the service runs under: install.sh's (OBERTH_LABEL when it was installed under another), or Homebrew's. */
export const LABEL = BREW ? 'homebrew.mxcl.oberth' : process.env.OBERTH_LABEL ?? 'local.oberth';
/** How to restart the service, as the hints say it. */
export const RESTART = BREW ? 'brew services restart oberth' : `launchctl kickstart -k gui/$UID/${LABEL}`;
export const readToken = (): string => { try { return readFileSync(`${config.stateDir}/token`, 'utf8').trim(); } catch { return ''; } };

export function httpApi(base = BASE, token = readToken()): Api {
  const headers = { 'X-Oberth-Token': token, 'Content-Type': 'application/json' };
  async function call(path: string, init: RequestInit): Promise<string> {
    let r: Response, text: string;
    // the body too: a timeout can come after the headers
    try { r = await fetch(base + path, { ...init, headers }); text = await r.text(); } catch (e) {
      if ((e as Error)?.name === 'TimeoutError') throw new OberthError(`Oberth service is slow to answer on ${base}.`);
      throw new OberthError(`Oberth service isn't running on ${base}. Start it with: ${RESTART}, or run oberth doctor to see why.`);
    }
    if (!r.ok) throw new OberthError(`${path}: ${(() => { try { return JSON.parse(text).error; } catch { return text || `HTTP ${r.status}`; } })()}`, 2, r.status);
    return text;
  }
  const parse = (t: string) => (t ? JSON.parse(t) : undefined);
  return {
    get: async (path, timeout) => parse(await call(path, timeout ? { signal: AbortSignal.timeout(timeout) } : {})),
    post: async (path, body) => parse(await call(path, { method: 'POST', body: JSON.stringify(body) })),
    text: (path) => call(path, {}),
  };
}

export interface Ctx {
  api: Api;
  /** the folder a missing project argument stands for */
  cwd: string;
  /** the assistant session asking, recorded on asks so the owner's button opens it */
  sessionId?: string;
  /** the roots and the folders left out, as in config.json; tests pass their own */
  roots?: Root[];
  exclude?: string[];
  /** Oberth's own folder (this repository) */
  selfDir?: string;
  sleep?: (ms: number) => Promise<void>;
  /** where an idea or a note came from, as Ideas shows it */
  source?: 'cli' | 'mcp';
}

/** What doctor found: from the running service, or checked here when it is down (local). */
export interface DoctorResult { report: DoctorReport; text: string; issueUrl?: string; local: boolean }

/** The checks run here, without the service: what `oberth doctor` falls back to when the service doesn't answer. */
export async function localDoctor(): Promise<DoctorResult> {
  const pkg = (() => { try { return JSON.parse(readFileSync(`${REPO_DIR}/package.json`, 'utf8')); } catch { return {}; } })();
  const report = await diagnose(realProbes({
    version: pkg.version, repoDir: REPO_DIR, home: homedir(), label: LABEL, port: config.port, proxyPort: config.proxyPort,
    logDir: config.logDir, serviceLog: serviceLogPath(config.logDir), stateDir: config.stateDir, configFile: config.file, configProblems: config.problems, brew: BREW,
  }));
  const log = lastLines(serviceLogPath(config.logDir), 40);
  return { report, text: formatReport(report), local: true, ...(pkg.bugs?.url ? { issueUrl: issueUrl(pkg.bugs.url, report, log, homedir(), userInfo().username) } : {}) };
}

/** How long doctor waits for the service's own report before checking from here. */
const DOCTOR_WAIT_MS = 15_000;

/** Oberth checking itself; from the service when it answers in time, which also knows the assistant's sources and the proxy. */
export async function doctor(ctx: Ctx, local: () => Promise<DoctorResult> = localDoctor, wait = DOCTOR_WAIT_MS): Promise<DoctorResult> {
  try {
    const r = await ctx.api.get('/api/doctor', wait);
    return { report: r.report, text: r.text, local: false, ...(r.issueUrl ? { issueUrl: r.issueUrl } : {}) };
  } catch (e) {
    // down, too slow, or a service older than this route: check from here
    if (e instanceof OberthError && (e.status === undefined || e.status === 404)) return local();
    throw e;
  }
}

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const enc = encodeURIComponent;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** id or path → the discovered project, or an explanation of why there is none. */
export async function resolveProject(ctx: Ctx, arg: string | undefined): Promise<any> {
  const list: any[] = await ctx.api.get('/api/projects');
  if (arg && !/[/~.]/.test(arg[0]) && list.some((p) => p.id === arg)) return list.find((p) => p.id === arg);
  const roots = ctx.roots ?? config.roots;
  const where = roots.map(rootLabel).join(' or ');
  const abs = resolve(ctx.cwd, (arg ?? ctx.cwd).replace(/^~(?=\/|$)/, homedir()));
  let real: string;
  try { real = realpathSync(abs); } catch {
    throw new OberthError(arg && !/[/~.]/.test(arg[0]) ? `No project with the id "${arg}", and no folder by that name either.` : `No such folder: ${abs}`);
  }
  const found = rootOf(roots, real);
  if (!found) throw new OberthError(`${abs} is not inside ${where}, so Oberth doesn't look at it. Name a project (an id from the project list, or its folder).`);
  const { root, rel } = found;
  if (rel === '') throw new OberthError(`${abs} is ${rootLabel(root)} itself, which is no project: name one (an id from the project list, or its folder).`);
  const parts = rel.split('/');
  const exclude = ctx.exclude ?? config.exclude;
  for (const r of [parts[0], parts.slice(0, 2).join('/')]) {
    if (excluded(exclude, root, r, resolve(root.path, r))) throw new OberthError(`${rootLabel(root)}/${r} is left out of Oberth on purpose.`);
  }
  for (const r of [parts.slice(0, 2).join('/'), parts[0]]) {
    const p = list.find((x) => x.id === projectId(roots, root, r));
    if (p) return p;
  }
  throw new OberthError([
    `Oberth has no project at ${rootLabel(root)}/${parts.slice(0, 2).join('/')}.`,
    // the launchers say what they look for, so a launcher added in service/launchers.ts shows here too
    `It looks two levels deep for: ${LAUNCHERS.filter((l) => l.type !== 'override' && l.type !== 'oberth-demo').map((l) => l.looksFor).join(', ')}, or a git repo, package.json or pyproject.toml (a library).`,
    `For anything else, add a .oberth.json in the project root (see ${rootLabel({ path: REPO_DIR, label: '' })}/docs/integrating-projects.md).`,
  ].join('\n'));
}

/** The pre-flight findings (what would make a launch fail), as lines under a heading; [] when there are none. */
export const preflightLines = (p: any): string[] =>
  p.preflight?.length ? ['Before launching:', ...p.preflight.map((f: any) => `- ${f.text}`)] : [];

// ---------- Ideas ----------

const IDEA_ID = /^i[0-9a-z]{3}$/;
export const isIdeaId = (s: string | undefined): boolean => !!s && IDEA_ID.test(s);

/**
 * What an idea is for: a project (an id or a path, or "here" for this folder). Oberth itself is a listed project when
 * its folder lies in a root; when it doesn't, "oberth" or a path inside it means the stand-in the service keeps for it.
 */
async function ideaTarget(ctx: Ctx, arg: string): Promise<{ id: string; name: string }> {
  const where = arg === 'here' ? undefined : arg;
  try {
    return await resolveProject(ctx, where);
  } catch (err) {
    if (arg === 'oberth') return { id: 'oberth', name: 'Oberth' };
    try {
      const abs = realpathSync(resolve(ctx.cwd, (where ?? ctx.cwd).replace(/^~(?=\/|$)/, homedir())));
      const self = realpathSync(ctx.selfDir ?? REPO_DIR);
      if (abs === self || abs.startsWith(self + '/')) return { id: 'oberth', name: 'Oberth' };
    } catch { /* not a folder */ }
    throw err;
  }
}

const ago = (ms: number): string => {
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
const ideaLine = (i: any, withProject: boolean) =>
  `${i.id}  ${withProject ? `${i.projectName ?? i.projectId}: ` : ''}${i.title}  (${i.notes.length ? `${i.notes.length} note${i.notes.length === 1 ? '' : 's'}, ` : ''}${ago(i.updatedAt)})`;

/** A new idea, for a new project (no project) or for one that exists. */
export async function idea(ctx: Ctx, title: string, opts: { note?: string; project?: string } = {}): Promise<string> {
  const t = opts.project ? await ideaTarget(ctx, opts.project) : undefined;
  const i = await ctx.api.post('/api/ideas', { title, note: opts.note, projectId: t?.id, source: ctx.source ?? 'cli', sessionId: ctx.sessionId });
  const again = i.createdAt !== i.updatedAt;
  return `${again ? 'Already in Ideas, note added' : 'Added to Ideas'}${t ? ` for ${t.name}` : ' as a new project'}: ${i.title} (${i.id})`;
}
export async function ideaNote(ctx: Ctx, id: string, text: string): Promise<string> {
  const i = await ctx.api.post(`/api/ideas/${enc(id)}/notes`, { text, source: ctx.source ?? 'cli', sessionId: ctx.sessionId });
  return `Note added to ${i.title} (${i.id}); it has ${i.notes.length} now.`;
}
export async function ideas(ctx: Ctx, project?: string): Promise<string> {
  const t = project ? await ideaTarget(ctx, project) : undefined;
  const v = await ctx.api.get(`/api/ideas${t ? `?project=${enc(t.id)}` : ''}`);
  const out: string[] = [];
  if (!t && v.newProjects.length) out.push('New projects:', ...v.newProjects.map((i: any) => `  ${ideaLine(i, false)}`));
  if (v.forProjects.length) out.push(...(out.length ? [''] : []), t ? `Ideas for ${t.name}:` : 'For existing projects:', ...v.forProjects.map((i: any) => `  ${ideaLine(i, !t)}`));
  if (!t && v.started.length) out.push('', 'Started (projects with status idea):', ...v.started.map((p: any) => `  ${p.id}${p.fromIdea ? `  from "${p.fromIdea}"` : ''}`));
  return out.length ? out.join('\n') : t ? `No open ideas for ${t.name}.` : 'No ideas yet.';
}

/** Where a running project answers: its stable address with the real port in brackets, or just the port URL. */
export const whereAt = (p: any, url?: string): string => (url ? (p.address ? `${p.address} (${url})` : url) : p.address ?? '');

export const missingAbout = (a: any): string[] => ['description', 'status'].filter((k) => !a?.[k]);
const formatAsks = (asks: any[]) => asks.map((a) => `${a.id}  ${a.text}${a.detail ? `\n          ${a.detail}` : ''}`).join('\n');

export async function list(ctx: Ctx): Promise<string> {
  const all: any[] = await ctx.api.get('/api/projects');
  return all.map((p) => [p.id.padEnd(30), p.kind.padEnd(8), p.status.padEnd(9), (p.about?.status ?? '-').padEnd(9), p.hidden ? 'hidden' : ''].join(' ').trimEnd()).join('\n');
}

export async function show(ctx: Ctx, arg?: string): Promise<string> {
  const p = await resolveProject(ctx, arg);
  const [info, about, asks] = await Promise.all([
    ctx.api.get(`/api/projects/${enc(p.id)}/info`), ctx.api.get(`/api/projects/${enc(p.id)}/about`), ctx.api.get(`/api/projects/${enc(p.id)}/asks`),
  ]);
  const a = about.about ?? {};
  const f = about.facts ?? {};
  // config.json's settings (oberth settings, set_settings, the drawer): say which values come from there
  const st = info.settings ?? {};
  const set = ' (set in config.json)';
  const rows: [string, unknown][] = [
    ['id', p.id], ['name', p.name + (st.name ? set : '')], ['folder', info.folder], ['kind', p.kind], ['starts with', p.kind === 'library' ? '(nothing: no dev server)' : info.command],
    ['status', p.status + (p.url ? ` · ${whereAt(p, p.url)}` : '')], ['address', p.address],
    ['opens at', st.openPort ? `its own port${set}` : undefined],
    ['live site', info.liveUrl && info.liveUrl + (st.liveUrl ? set : ' (found by Oberth)')], ['stack', (f.stack ?? []).join(', ')], ['ships to', f.deploy],
    ['hidden', p.hidden || undefined], ['pinned', p.pinned || undefined],
    ['description', a.description], ['about status', a.status], ['released', a.released ? a.releasedWhere ?? 'yes' : undefined], ['next', a.notes],
  ];
  const o = about.outside;
  if (o) rows.push(['outside', [
    o.stars !== undefined && `${o.stars} stars, ${o.forks} forks${o.openFromOthers ? `, ${o.openFromOthers} open issues/PRs from others (${o.waiting} waiting)` : ''}`,
    o.downloads && `PyPI ${o.downloads.week}/week, ${o.downloads.month}/month${o.pypi ? ` (${o.pypi})` : ''}`,
    o.site && (o.site.downSince ? `site DOWN since ${new Date(o.site.downSince).toLocaleString()}` : o.site.ok ? 'site up' : 'site: one failed check'),
  ].filter(Boolean).join('; ')]);
  const out = rows.filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k.padEnd(13)} ${v}`);
  const pre = preflightLines(p);
  if (pre.length) out.push('', ...pre);
  if (asks.length) out.push('', 'Open asks:', formatAsks(asks));
  const miss = missingAbout(a);
  if (miss.length) out.push('', `About is missing: ${miss.join(', ')}. Set them with: oberth about ${p.id} --description … --status …`);
  if (st.editable) out.push('', `Name, live site and opening on its own port: oberth settings ${p.id} (the set_settings tool).`);
  return out.join('\n');
}

export interface AboutChange { description?: string; notes?: string; status?: string; released?: string | false }

/** Changes only the fields given; status "none" clears it, released false takes the mark away. */
export async function setAbout(ctx: Ctx, arg: string | undefined, change: AboutChange): Promise<string> {
  const p = await resolveProject(ctx, arg);
  const cur = (await ctx.api.get(`/api/projects/${enc(p.id)}/about`)).about ?? {};
  const { updatedAt, ...next } = cur;
  if (change.description !== undefined) next.description = change.description;
  if (change.notes !== undefined) next.notes = change.notes;
  if (change.status !== undefined) next.status = change.status === 'none' ? undefined : change.status;
  if (typeof change.released === 'string') { next.released = true; next.releasedWhere = change.released || undefined; }
  if (change.released === false) { next.released = undefined; next.releasedWhere = undefined; }
  await ctx.api.post(`/api/projects/${enc(p.id)}/about`, next);
  return `Saved the About of ${p.name}.\n\n${await show(ctx, p.id)}`;
}

export interface SettingsChange { name?: string; liveUrl?: string; openPort?: boolean }

/**
 * A project's name, live URL and openPort in config.json, as the dashboard's drawer sets them: only the fields given
 * are sent and change; an empty name or live URL goes back to what Oberth finds, openPort false back to the stable
 * address. A value the service refuses exits 1, like a check that found problems.
 */
export async function setSettings(ctx: Ctx, arg: string | undefined, change: SettingsChange): Promise<string> {
  const p = await resolveProject(ctx, arg);
  const patch = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
  try {
    await ctx.api.post(`/api/projects/${enc(p.id)}/settings`, patch);
  } catch (e) {
    if (e instanceof OberthError && e.status === 404 && /can't be saved/.test(e.message)) throw new OberthError("This Oberth can't save project settings.", 1);
    if (e instanceof OberthError && (e.status === 400 || e.status === 409)) throw new OberthError(e.message, 1, e.status);
    throw e;
  }
  return `Saved the settings of ${p.id} in config.json.\n\n${await settings(ctx, p.id)}`;
}

/** What config.json says for a project, and what that means. */
export async function settings(ctx: Ctx, arg?: string): Promise<string> {
  const p = await resolveProject(ctx, arg);
  const info = await ctx.api.get(`/api/projects/${enc(p.id)}/info`);
  const s = info.settings ?? {};
  return [
    `name         ${s.name ?? `(not set: ${p.name}, as Oberth found it)`}`,
    `live url     ${s.liveUrl ?? (info.liveUrl ? `(not set: ${info.liveUrl}, found by Oberth)` : '(not set)')}`,
    `open port    ${s.openPort ? 'yes: opens on its own port, not the stable address' : 'no: opens at its stable address'}`,
  ].join('\n');
}

/** Leaves something for the owner that outlives this session; the session asking is recorded, so the Agenda can open it. */
export async function ask(ctx: Ctx, text: string, detail?: string, project?: string): Promise<string> {
  const p = await resolveProject(ctx, project);
  const a = await ctx.api.post(`/api/projects/${enc(p.id)}/asks`, { text, detail, sessionId: ctx.sessionId });
  return `Asked on ${p.name}: ${a.text} (${a.id})`;
}

export async function asks(ctx: Ctx, arg?: string): Promise<string> {
  const p = await resolveProject(ctx, arg);
  const open: any[] = await ctx.api.get(`/api/projects/${enc(p.id)}/asks`);
  return open.length ? formatAsks(open) : `${p.name} has no open asks.`;
}

export async function done(ctx: Ctx, id: string): Promise<string> {
  await ctx.api.post(`/api/agenda/asks/${enc(id)}/done`, {});
  return `Closed ${id}.`;
}

export async function agenda(ctx: Ctx): Promise<string> {
  const a = await ctx.api.get('/api/agenda');
  const out: string[] = [];
  const section = (title: string, items: any[]) => {
    if (!items.length) return;
    out.push(`${title} (${items.length})`);
    for (const it of items) out.push(`  ${it.where}: ${it.title}${it.detail ? `\n      ${it.detail}` : ''}`);
  };
  section('Needs you', a.needs);
  section('Worth a look', a.look);
  const later: any[] = a.later ?? [];
  if (later.length) {
    out.push(`Put off with Later (${later.length})`);
    for (const it of later) out.push(`  ${it.where}: ${it.title} (back ${day(it.laterUntil)})`);
  }
  if (a.health.sessions && !a.health.sessions.ok) out.push("Can't read the assistant's sessions, so this list may be missing items.");
  if (a.health.activity && !a.health.activity.ok) out.push("Can't ask the assistant what its sessions are doing, so a permission prompt may show late.");
  if (a.health.search && !a.health.search.ok) out.push("Can't keep the search index up to date, so search may miss what was said recently, or match only one exact phrase.");
  if (a.health.backup && !a.health.backup.ok) out.push("Can't read the backup log.");
  if (!a.needs.length && !a.look.length) out.push(later.length ? 'Nothing else is waiting for you.' : 'Nothing is waiting for you.');
  return out.join('\n');
}

/** Code, docs, Abouts and what was said in Claude sessions, across every project. */
export async function search(ctx: Ctx, query: string, opts: { project?: string; kind?: string } = {}): Promise<string> {
  const q = new URLSearchParams({ q: query });
  if (opts.project) q.set('project', (await resolveProject(ctx, opts.project)).id);
  if (opts.kind) q.set('kind', opts.kind);
  const r = await ctx.api.get(`/api/recall?${q}`);
  const out: string[] = [];
  if (r.error) out.push(r.error);
  for (const h of r.hits) {
    const when = h.at ? ` ${day(h.at)}` : '';
    out.push(`${h.kind}  ${h.project}: ${h.title}${when}\n    ${h.snippet}${h.kind === 'sessions' ? `\n    ${h.path}` : ''}`);
  }
  if (r.cut) out.push('Ran out of time, so there may be more.');
  if (!r.hits.length && !r.error) out.push('Nothing found.');
  return out.join('\n');
}

/** "Where was I?": the last prompt, what is left lying around, recent sessions and commits. */
export async function recap(ctx: Ctx, arg?: string): Promise<string> {
  const p = await resolveProject(ctx, arg);
  const r = await ctx.api.get(`/api/projects/${enc(p.id)}/recap`);
  const out = [`${p.name}${r.lastWorkAt ? `, last worked on ${day(r.lastWorkAt)}` : ', no recorded work'}${p.about?.status ? ` (${p.about.status})` : ''}`];
  if (p.about?.notes) out.push('', `Next: ${p.about.notes}`);
  if (r.prompt) out.push('', `Last prompt (${day(r.prompt.at)}): ${r.prompt.text}`);
  if (r.left) {
    const bits = [r.left.changed && `${r.left.changed} uncommitted file${r.left.changed === 1 ? '' : 's'}`, r.left.ahead && `${r.left.ahead} unpushed commit${r.left.ahead === 1 ? '' : 's'}`, r.left.stashes && `${r.left.stashes} stash${r.left.stashes === 1 ? '' : 'es'}`].filter(Boolean);
    out.push('', `On ${r.left.branch}: ${bits.length ? bits.join(', ') : 'nothing left uncommitted, unpushed or stashed'}`);
  }
  if (r.sessions.length) out.push('', 'Recent sessions:', ...r.sessions.map((s: any) => `  ${day(s.at)}  ${s.title} (${s.turns} prompt${s.turns === 1 ? '' : 's'}, ${Math.round(s.ms / 60000)} min)`));
  if (r.commits.length) out.push('', 'Recent commits:', ...r.commits.map((c: any) => `  ${day(c.time)}  ${c.hash.slice(0, 7)} ${c.subject}`));
  return out.join('\n');
}

const WAIT_MS = 12 * 60_000;
const settledNow = (p: any) => p.status === 'running' || p.status === 'failed' || p.foreign.length > 0;

/**
 * Polls until the launch is running or failed. The service fails a start after a minute without output or 10 minutes
 * in all (runner.ts); 12 minutes here leaves room for an install before it.
 */
async function waitSettled(ctx: Ctx, id: string, start: any): Promise<any> {
  let now = start;
  for (let waited = 0; waited < WAIT_MS; waited += 1000) {
    now = (await ctx.api.get('/api/projects')).find((x: any) => x.id === id) ?? now;
    if (settledNow(now)) break;
    await (ctx.sleep ?? sleepMs)(1000);
  }
  return now;
}

async function logTail(ctx: Ctx, id: string, lines: number): Promise<string> {
  return stripAnsi(await ctx.api.text(`/api/projects/${enc(id)}/log`)).trimEnd().split('\n').slice(-lines).join('\n');
}

const holderOf = (c: any): string => c.holder.name ?? c.holder.command ?? 'another process';

/** Why a launch failed, with the end of its log. */
async function failureReport(ctx: Ctx, now: any): Promise<string[]> {
  const out = [`It failed to start: ${now.error ?? 'see the log'}`];
  if (now.conflict) out.push(`Port ${now.conflict.port} is held by ${holderOf(now.conflict)}.`);
  const tail = await logTail(ctx, now.id, 25);
  if (tail) out.push('', 'Last lines of its log:', tail);
  return out;
}

/** Is it discovered as the right thing, does it start, does it serve a page? Launches without opening the browser and stops it again. */
export async function check(ctx: Ctx, arg: string | undefined, say: (line: string) => void): Promise<{ ok: boolean }> {
  const p = await resolveProject(ctx, arg);
  const id = enc(p.id);
  const info = await ctx.api.get(`/api/projects/${id}/info`);
  const problems: string[] = [];
  say(`${p.name} (${p.id}): ${p.kind}, ${p.kind === 'library' ? 'no dev server' : `starts with: ${info.command}`}`);
  if (p.kind !== 'library') {
    const wasRunning = !['stopped', 'failed'].includes(p.status) || p.foreign.length > 0;
    if (wasRunning) say(`Already running${p.url ? ` at ${p.url}` : ''}; checking it as it is.`);
    else if (p.preflight?.length) say(preflightLines(p).join('\n'));
    if (!wasRunning) await ctx.api.post(`/api/projects/${id}/launch`, { mode: 'local', open: false });
    const now = await waitSettled(ctx, p.id, p);
    const url = now.url ?? now.foreignUrl;
    if (now.status === 'failed') {
      problems.push(`it failed to start: ${now.error ?? 'see the log'}`);
      if (now.conflict) problems.push(`port ${now.conflict.port} is held by ${holderOf(now.conflict)}`);
      const tail = await logTail(ctx, now.id, 25);
      if (tail) say(`\nLast lines of its log:\n${tail}\n`);
    } else if (now.status !== 'running' && !now.foreign.length) {
      problems.push(`still "${now.status}" after 12 minutes: Oberth never saw a page URL or a listening port`);
    } else if (p.kind === 'window') {
      say('Running as a window app (no page expected).');
    } else if (!url) {
      problems.push('running, but no page URL was found: print the local URL, or set "url" in .oberth.json');
    } else {
      const page = await fetch(url).then((r) => r.status, () => 0);
      if (page >= 200 && page < 400) say(`Serves ${url} (HTTP ${page}).`);
      else problems.push(`${url} answered ${page || 'nothing'}`);
    }
    if (!wasRunning) { await ctx.api.post(`/api/projects/${id}/stop`, {}); say('Stopped it again.'); }
  }
  const miss = missingAbout(p.about);
  if (miss.length) problems.push(`About is missing: ${miss.join(', ')}`);
  if (problems.length) { say(`\nProblems:\n- ${problems.join('\n- ')}`); return { ok: false }; }
  say('Integrated correctly.');
  return { ok: true };
}

/** Starts the dev server (no browser unless asked) and waits until it serves, or says why it didn't. */
export async function launch(ctx: Ctx, arg: string | undefined, opts: { open?: boolean } = {}): Promise<string> {
  const p = await resolveProject(ctx, arg);
  if (p.kind === 'library') throw new OberthError(`${p.name} has no dev server, so there is nothing to launch.`, 1);
  if (p.foreign.length) return `${p.name} is already running, started outside Oberth${p.foreignUrl ? `, at ${whereAt(p, p.foreignUrl)}` : ''}.`;
  if (p.status === 'running') return `${p.name} is already running${p.url ? ` at ${whereAt(p, p.url)}` : ''}.`;
  // said first either way: they are the likely reason a launch fails, and still worth knowing when it doesn't
  const pre = preflightLines(p);
  const first = pre.length ? `${pre.join('\n')}\n\n` : '';
  await ctx.api.post(`/api/projects/${enc(p.id)}/launch`, { mode: 'local', open: opts.open === true });
  const now = await waitSettled(ctx, p.id, p);
  if (now.status === 'failed') throw new OberthError(`${first}${p.name}: ${(await failureReport(ctx, now)).join('\n')}`, 1);
  if (now.foreign.length) return `${first}${p.name} is running, started outside Oberth${now.foreignUrl ? `, at ${whereAt(now, now.foreignUrl)}` : ''}.`;
  if (now.status !== 'running') throw new OberthError(`${first}${p.name} is still "${now.status}" after 12 minutes. Read its output for why.`, 1);
  return first + (p.kind === 'window' ? `${p.name} is running as a window app.` : `${p.name} is running${now.url ? ` at ${whereAt(now, now.url)}` : ''}.`);
}

export async function stop(ctx: Ctx, arg?: string): Promise<string> {
  const p = await resolveProject(ctx, arg);
  if (p.foreign.length) return `${p.name} is running outside Oberth${p.foreignUrl ? ` at ${p.foreignUrl}` : ''}, so Oberth leaves it alone. The owner can stop it from the dashboard.`;
  if (p.status === 'stopped' || p.status === 'failed') return `${p.name} wasn't running.`;
  await ctx.api.post(`/api/projects/${enc(p.id)}/stop`, {});
  return `Stopped ${p.name}.`;
}

// ---------- forget ----------

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const tildeOf = (dir: string): string => (dir.startsWith(homedir() + '/') ? `~${dir.slice(homedir().length)}` : dir);

/** What Forget removes for a project, said as the dashboard says it, ending with the warning that it can't be undone. */
export function forgetWarning(p: { name: string; status?: string }, f: any, stateDir = config.stateDir): string {
  const items = [
    (p.status === 'running' || p.status === 'starting') && 'Its dev server is stopped first.',
    f.about && 'Its About: the description, status and Next the owner wrote.',
    f.asks && `${n(f.asks, 'ask')} waiting for the owner.`,
    f.ideas && `${n(f.ideas, 'idea')} for it.`,
    f.events && `Its history: ${n(f.events, 'event')} behind the Logbook, Recap and Where you left off.`,
    f.logs && `${n(f.logs, 'log file')} of its dev server and scripts.`,
    f.settings && 'Its name, live site and port in config.json.',
    f.pinnedOrHidden && 'Its place among pinned or hidden projects.',
  ].filter(Boolean) as string[];
  return [
    `Forgetting ${p.name} removes everything Oberth keeps about it, as if it had never been added:`,
    ...(items.length ? items.map((t) => `  - ${t}`) : ['  (nothing yet beyond the listing)']),
    `Its folder, ${f.folder}, stays as it is, and nothing inside it changes. Oberth leaves it out from now on through "exclude" in config.json; taking it out of there lists it again, as new.`,
    `This can't be undone. Only a backup of ${tildeOf(stateDir)} brings back what is listed above.`,
  ].join('\n');
}

/** A project's Forget, checked first: whether it can be forgotten here, and the warning to show before it is. */
export async function forgetCheck(ctx: Ctx, arg: string): Promise<{ p: any; warning: string }> {
  const p = await resolveProject(ctx, arg);
  const f = await ctx.api.get(`/api/projects/${enc(p.id)}/forget`);
  if (!f.available) throw new OberthError(p.self ? "Oberth can't forget itself." : `Oberth can't forget ${p.name} here: config.json can't be saved.`, 1);
  return { p, warning: forgetWarning(p, f) };
}

/** Forgets a project for good: stops it, removes what Oberth keeps about it, and leaves its folder out. */
export async function forget(ctx: Ctx, arg: string): Promise<string> {
  const { p } = await forgetCheck(ctx, arg);
  await ctx.api.post(`/api/projects/${enc(p.id)}/forget`, {});
  return `Forgot ${p.name}. Its folder stays as it was; Oberth leaves it out from now on.`;
}

/** The dev server's latest output, without colour codes, after the error groups Oberth counted in it. */
export async function output(ctx: Ctx, arg: string | undefined, lines = 60, previous = false): Promise<string> {
  const p = await resolveProject(ctx, arg);
  if (p.kind === 'library') throw new OberthError(`${p.name} has no dev server, so there is no output.`, 1);
  const n = Math.min(Math.max(Math.round(lines) || 60, 1), 400);
  if (previous) {
    if (!p.previousRunAt) return `${p.name} has no earlier run kept: the log of the run before a launch is kept from then on.`;
    const text = stripAnsi(await ctx.api.text(`/api/projects/${enc(p.id)}/log?run=previous`)).trimEnd().split('\n').slice(-n).join('\n');
    return `The run of ${p.name} before this launch, which ended ${day(p.previousRunAt)}.\n\n${text ? `Last ${n} lines of its output:\n${text}` : 'It printed nothing.'}`;
  }
  const [tail, errs] = await Promise.all([logTail(ctx, p.id, n), ctx.api.get(`/api/projects/${enc(p.id)}/errors`)]);
  const out = [`${p.name} is ${p.status}${p.url ? ` at ${p.url}` : ''}${p.error ? `: ${p.error}` : ''}.`];
  if (p.notRespondingSince) out.push(`It has stopped answering its address (since ${day(p.notRespondingSince)}), though its process is still running.`);
  if (errs.count) {
    out.push('', `${errs.count} error${errs.count === 1 ? '' : 's'} since launch; the latest:`);
    for (const g of errs.groups.slice(-3)) out.push(g.lines.slice(0, 12).join('\n'), '');
  }
  out.push('', tail ? `Last ${n} lines of its output:\n${tail}` : 'Its output is empty (it starts over on each launch).');
  if (p.previousRunAt) out.push('', `The run before this launch is kept too (ended ${day(p.previousRunAt)}): ask for the previous output to see it.`);
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}
