import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { BackupStatus, BackupStep } from './backupstatus.ts';
import { inBatches } from './batches.ts';
import { statusBySession, type AgentActivity, type AgentStatus, type ClaudeSession, type PendingTool, type SessionScan } from './claudesessions.ts';
import type { GitFacts } from './gitinfo.ts';

/**
 * What is waiting for the owner, across every project. Derived items are never stored, so nothing can go out
 * of date; only asks and Later are kept. Design: docs/architecture.md, "The Agenda".
 */
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const THRESHOLDS = { quiet: 15 * MIN, unpushed: DAY, uncommitted: 7 * DAY, askOpen: 14 * DAY, backup: DAY, snapshots: 2 * DAY, later: 7 * DAY, laterWorse: 30 * DAY, doneKept: 30 * DAY };
export const ASK_LIMITS = { text: 200, detail: 1000, open: 10 };

export type AgendaAction =
  | { kind: 'session'; sessionId: string }
  /** a background session, which has no app session: reopened in a terminal by its short id (Assistant.openBackground) */
  | { kind: 'background'; id: string; cwd: string }
  /** the project's newest assistant session, or a new one */
  | { kind: 'assistant' }
  | { kind: 'tab'; tab: 'git' | 'about' | 'output' }
  | { kind: 'backup-log' }
  /** an issue on GitHub or the project's own live site, stored by the outside-world checks (outside.ts) */
  | { kind: 'url'; url: string }
  /** the Logbook's review of the week starting on that Monday (review.ts) */
  | { kind: 'review'; start: string };

export interface AgendaItem {
  /** `session:<id>`, `ask:<id>`, `git:<project>:unpushed`, `backup`, `backup:snapshots`, `backup:restore` */
  key: string;
  level: 'needs' | 'look';
  source: 'session' | 'ask' | 'git' | 'backup' | 'outside' | 'review' | 'run';
  projectId?: string;
  /** the project's name, or what stands in for one */
  where: string;
  title: string;
  detail?: string;
  since: number;
  /** Later holds until this changes */
  fingerprint: string;
  action: AgendaAction;
  /** only on an item put off with Later: when it comes back on its own */
  laterUntil?: number;
  /** a first message for a new assistant session in the project, for an item an assistant can deal with (fixFor) */
  fix?: string;
}

export interface Ask { id: string; projectId: string; text: string; detail?: string; sessionId?: string; createdAt: number; updatedAt: number; doneAt?: number }
/** worse: back only when the count grows (a git item's files or commits), not on any change */
export interface AgendaState { asks: Ask[]; later: Record<string, { until: number; fingerprint: string; worse?: boolean }> }


export interface AgendaProject { id: string; name: string; dir: string; hidden?: boolean }
export interface AgendaInputs {
  /** the folders projects are found in: a session there counts though it is in no project */
  roots: string[];
  /** whether there is an assistant to open an ask's project in; without one an ask opens the Overview tab */
  assistant?: boolean;
  projects: AgendaProject[];
  sessions: ClaudeSession[];
  /** sessions whose process is alive */
  live: Set<string>;
  /** unanswered tool calls of live sessions, by session id */
  pending: Map<string, PendingTool>;
  /** what the assistant itself says each session is doing, by session id, for the sessions it lists (agentActivity) */
  status?: Map<string, AgentStatus>;
  /** sessions running in the background (no app session), as the assistant lists them */
  background?: BackgroundSession[];
  /** whether a background session can be opened; without it its item opens the project's newest session */
  canAttach?: boolean;
  git: Map<string, GitFacts | null>;
  backup: BackupStatus | null;
  /** released work seen from outside, already as items (outside.ts) */
  outside?: AgendaItem[];
  /** the pointer to last week's review (review.ts) */
  review?: AgendaItem;
  /** running servers that stopped answering their address, since when (Runner.watch) */
  stalled?: { projectId: string; since: number }[];
}

export interface BackgroundSession { sessionId: string; id?: string; name?: string; cwd: string; status?: string; lastAt?: number }

/** Background sessions stopped on the person: a question or a permission prompt. */
const BG_WAITING = new Set(['blocked', 'waiting']);

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const shortDate = (ms: number): string => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** Tools that stop until the person answers. */
const ASKS_PERSON: Record<string, string> = { AskUserQuestion: 'Claude asked you a question', ExitPlanMode: 'A plan is waiting for your approval' };
/** Statuses of a session that has finished: listed, but not alive. */
const ENDED = new Set(['done', 'stopped', 'failed']);
/** Long by nature, so their silence says nothing. */
const SLOW_TOOLS = new Set(['Agent', 'Task']);

type SessionPart = Pick<AgendaItem, 'level' | 'title' | 'detail' | 'since' | 'fingerprint'>;

/**
 * The one thing a session is waiting on, the most certain signal first; undefined when it needs nothing. `status` is
 * what Claude Code itself says (claude agents --json), present only for a session it lists.
 */
function sessionNeed(s: ClaudeSession, live: boolean, tool: PendingTool | undefined, now: number, status?: AgentStatus): SessionPart | undefined {
  if (live && tool) {
    const asks = ASKS_PERSON[tool.name];
    if (asks) return { level: 'needs', title: clip(tool.question ?? asks, 200), detail: s.title, since: tool.at, fingerprint: `tool:${tool.id}` };
  }
  // a permission prompt, which leaves no mark in the transcript; the question above says more when there is one
  if (status?.status === 'waiting') {
    return { level: 'needs', title: 'Claude is waiting for your permission', detail: s.title, since: tool?.at || s.lastActivityAt, fingerprint: `waiting:${tool?.id ?? s.lastAssistantUuid ?? s.lastActivityAt}` };
  }
  if (s.interruptedAwaitingPerson) return { level: 'needs', title: 'The app quit during a turn; it is waiting for you', detail: s.title, since: s.lastActivityAt, fingerprint: `quit:${s.lastAssistantUuid}` };
  // a summary describes one finished turn: not a newer one, and not the turn running now
  const sum = s.summary;
  if (sum && sum.forUuid && sum.forUuid === s.lastAssistantUuid && s.latestUserFrameAt <= s.lastTurnEdgeAt) {
    const since = s.lastTurnEdgeAt || s.lastActivityAt;
    const fingerprint = `summary:${sum.forUuid}`;
    if (sum.needsAction) return { level: 'needs', title: clip(sum.needsAction, 200), detail: sum.detail && clip(sum.detail, 300), since, fingerprint };
    if (sum.status === 'blocked' || sum.status === 'need_input') return { level: 'needs', title: 'Claude is waiting for you', detail: sum.detail && clip(sum.detail, 300), since, fingerprint };
    if (sum.status === 'failed') return { level: 'look', title: 'The last turn failed', detail: sum.detail && clip(sum.detail, 300), since, fingerprint };
  }
  // Without Claude Code's word for it, a permission prompt looks like a tool call that never returns: a guess, used
  // only for a session it doesn't list with a status. A listed one that is busy is just slow.
  if (!status?.status && live && tool && !SLOW_TOOLS.has(tool.name) && now - tool.at > THRESHOLDS.quiet) {
    return { level: 'look', title: 'Quiet for 15 minutes; it may be waiting for you', detail: s.title, since: tool.at, fingerprint: `tool:${tool.id}` };
  }
  return undefined;
}

function gitItems(p: AgendaProject, g: GitFacts, now: number): AgendaItem[] {
  const item = (kind: string, title: string, since: number, count: number): AgendaItem => ({
    key: `git:${p.id}:${kind}`, level: 'look', source: 'git', projectId: p.id, where: p.name, title, since, fingerprint: String(count), action: { kind: 'tab', tab: 'git' },
  });
  const out: AgendaItem[] = [];
  // ahead is only ever set against an upstream, so a repo with no remote makes no item here
  if (g.ahead && g.unpushedAt && now - g.unpushedAt > THRESHOLDS.unpushed) out.push(item('unpushed', `${plural(g.ahead, 'commit')} not pushed`, g.unpushedAt, g.ahead));
  if (g.changed && g.changedAt && now - g.changedAt > THRESHOLDS.uncommitted) out.push(item('uncommitted', `${plural(g.changed, 'file')} not committed`, g.changedAt, g.changed));
  if (g.stashes) out.push(item('stash', `${plural(g.stashes, 'stash', 'stashes')} left behind`, g.stashAt ?? now, g.stashes));
  return out;
}

function backupItem(b: BackupStatus, now: number): AgendaItem | undefined {
  const clean = b.lastCleanAt;
  if (b.exit === 0 && clean !== undefined && now - clean <= THRESHOLDS.backup) return undefined;
  return {
    key: 'backup', level: 'needs', source: 'backup', where: 'Dev backup',
    title: clean ? `Backup hasn't finished cleanly since ${shortDate(clean)}` : 'The backup log shows no clean run',
    detail: b.error, since: clean ?? b.at, fingerprint: b.line, action: { kind: 'backup-log' },
  };
}

/**
 * The daily snapshots or their restore check: failed, overdue, or missing from the log. Counts only, never repo names,
 * since hidden projects are snapshotted too. The fingerprint leaves out the line, which a failing step rewrites every hour.
 */
function stepItem(key: string, name: string, s: BackupStep | undefined, b: BackupStatus, now: number): AgendaItem | undefined {
  const clean = s?.lastCleanAt;
  if (s && s.exit === 0 && clean !== undefined && now - clean <= THRESHOLDS.snapshots) return undefined;
  const repos = s?.failed === 1 ? '1 repo' : `${s?.failed} repos`;
  const title = !s ? `The backup log shows no ${name.toLowerCase()}`
    : s.exit !== 0 && s.failed > 0 ? `${name} failed for ${repos}`
    : clean ? `${name} hasn't finished cleanly since ${shortDate(clean)}` : `The backup log shows no clean ${name.toLowerCase()}`;
  return {
    key, level: 'needs', source: 'backup', where: 'Dev backup', title,
    detail: s && s.exit !== 0 ? 'The log names them.' : undefined,
    since: clean ?? s?.at ?? b.at, fingerprint: `${clean ?? 'never'}:${s?.exit ?? 'none'}:${s?.failed ?? 0}`, action: { kind: 'backup-log' },
  };
}

/** Every item, Later or not. Hidden projects make none, and a session counts only in a project or a folder that groups them. */
export function allItems(i: AgendaInputs, state: AgendaState, now: number): AgendaItem[] {
  const visible = i.projects.filter((p) => !p.hidden);
  const hiddenDirs = new Set(i.projects.filter((p) => p.hidden).map((p) => p.dir));
  const byDir = new Map(visible.map((p) => [p.dir, p]));
  const parents = new Set([...i.roots, ...i.projects.map((p) => dirname(p.dir))]);
  const items: AgendaItem[] = [];
  for (const s of i.sessions) {
    const p = byDir.get(s.folder);
    if (!p && (hiddenDirs.has(s.folder) || !parents.has(s.folder))) continue;
    const need = sessionNeed(s, i.live.has(s.id), i.pending.get(s.id), now, i.status?.get(s.id));
    if (need) items.push({ ...need, key: `session:${s.id}`, source: 'session', projectId: p?.id, where: p?.name ?? s.title, action: { kind: 'session', sessionId: s.id } });
  }
  // a background session belongs to the deepest project its folder is in; hidden projects stay quiet
  const deepest = [...i.projects].sort((a, b) => b.dir.length - a.dir.length);
  for (const b of i.background ?? []) {
    if (!b.status || !BG_WAITING.has(b.status)) continue;
    const p = deepest.find((x) => b.cwd === x.dir || b.cwd.startsWith(`${x.dir}/`));
    if (!p || p.hidden) continue;
    items.push({
      key: `background:${b.sessionId}`, level: 'needs', source: 'session', projectId: p.id, where: p.name,
      title: 'A background session is waiting for you', ...(b.name ? { detail: b.name } : {}),
      since: b.lastAt ?? now, fingerprint: `background:${b.lastAt ?? ''}`,
      action: i.canAttach && b.id ? { kind: 'background', id: b.id, cwd: b.cwd } : { kind: 'assistant' },
    });
  }
  const known = new Set(i.sessions.map((s) => s.id));
  for (const a of state.asks) {
    const p = visible.find((x) => x.id === a.projectId);
    if (!p || a.doneAt) continue;
    items.push({
      key: `ask:${a.id}`, level: now - a.createdAt > THRESHOLDS.askOpen ? 'look' : 'needs', source: 'ask', projectId: p.id, where: p.name, title: a.text, detail: a.detail,
      since: a.createdAt, fingerprint: String(a.updatedAt), action: a.sessionId && known.has(a.sessionId) ? { kind: 'session', sessionId: a.sessionId } : i.assistant === false ? { kind: 'tab', tab: 'about' } : { kind: 'assistant' },
    });
  }
  for (const r of i.stalled ?? []) {
    const p = visible.find((x) => x.id === r.projectId);
    if (!p) continue;
    items.push({ key: `run:${p.id}:stalled`, level: 'look', source: 'run', projectId: p.id, where: p.name, title: 'The dev server stopped answering', detail: 'It is still running, but its address has not answered for a few minutes. The output may say why; Stop and Launch starts it again.', since: r.since, fingerprint: String(r.since), action: { kind: 'tab', tab: 'output' } });
  }
  for (const p of visible) {
    const g = i.git.get(p.id);
    if (g) items.push(...gitItems(p, g, now));
  }
  const shown = new Set(visible.map((p) => p.id));
  for (const it of i.outside ?? []) if (it.projectId && shown.has(it.projectId)) items.push(it);
  if (i.review) items.push(i.review);
  if (i.backup) {
    const steps = [backupItem(i.backup, now), stepItem('backup:snapshots', 'Snapshots', i.backup.snapshots, i.backup, now), stepItem('backup:restore', 'Restore check', i.backup.restore, i.backup, now)];
    items.push(...steps.filter((s) => s !== undefined));
  }
  // copies: the outside items are the checks' own objects
  return items.map((it) => {
    const fix = fixFor(it);
    return fix ? { ...it, fix } : it;
  });
}

/**
 * What to ask an assistant for, for an item it can deal with in the project's folder. The person reads it and sends it
 * themselves, so it asks before anything that leaves the Mac (a push, a reply) or can't be undone (a commit, a drop).
 */
export function fixFor(it: AgendaItem): string | undefined {
  if (!it.projectId) return undefined;
  const k = it.key;
  if (k.endsWith(':uncommitted')) {
    return `Oberth says ${it.title} in this project for over a week. Look at git status and the diff, and tell me what each change is `
      + 'and whether it looks finished. Then propose how to commit it (grouping and messages), or what to drop. Don\'t commit or discard anything until I say so.';
  }
  if (k.endsWith(':unpushed')) {
    return `Oberth says ${it.title} in this project for over a day. Show me what they are (git log @{u}..), check they hold nothing `
      + 'private or half-done, and tell me whether they are ready to push. Push only when I say so.';
  }
  if (k.endsWith(':stash')) {
    return `Oberth says ${it.title} in this project. List them with what each one changes and when it was made, and tell me whether `
      + 'it is already in the code, still worth applying, or safe to drop. Don\'t apply or drop any until I say so.';
  }
  if (k.startsWith('outside:site:')) {
    return `Oberth says the live site is down: ${it.title} (${it.detail}). Find out why: the deploy, its logs, and recent changes. `
      + 'Tell me what you find before changing or redeploying anything.';
  }
  if (it.source === 'outside' && it.action.kind === 'url' && /#\d+$/.test(k)) {
    return `Someone is waiting on this project's GitHub: ${it.detail}, "${it.title}" (${it.action.url}). Read it with its comments `
      + '(gh can), check it against the code, and draft a reply, and a fix if it needs one. Don\'t post anything or push until I say so.';
  }
  return undefined;
}

const isLater = (it: AgendaItem, state: AgendaState, now: number): boolean => {
  const l = state.later[it.key];
  if (!l || l.until <= now) return false;
  if (l.worse) {
    const [was, is] = [Number(l.fingerprint), Number(it.fingerprint)];
    if (Number.isFinite(was) && Number.isFinite(is)) return is <= was;
  }
  return l.fingerprint === it.fingerprint;
};

/**
 * The list as shown, newest first within each level. Items put off with Later leave Needs you and Worth a look but stay
 * listed under later, soonest back first, so they can be seen and brought back; one that no longer applies is in neither.
 */
export function buildAgenda(i: AgendaInputs, state: AgendaState, now: number): { needs: AgendaItem[]; look: AgendaItem[]; later: AgendaItem[]; count: number } {
  const all = allItems(i, state, now).sort((a, b) => b.since - a.since);
  const shown = all.filter((it) => !isLater(it, state, now));
  const later = all.filter((it) => isLater(it, state, now)).map((it) => ({ ...it, laterUntil: state.later[it.key].until })).sort((a, b) => a.laterUntil - b.laterUntil);
  const needs = shown.filter((it) => it.level === 'needs');
  return { needs, look: shown.filter((it) => it.level === 'look'), later, count: needs.length };
}

// ---------- asks and Later, in <state dir>/agenda.json ----------

const file = (stateDir: string) => join(stateDir, 'agenda.json');

export function loadAgendaState(stateDir: string): AgendaState {
  try {
    const s = JSON.parse(readFileSync(file(stateDir), 'utf8'));
    return { asks: Array.isArray(s?.asks) ? s.asks : [], later: s?.later && typeof s.later === 'object' && !Array.isArray(s.later) ? s.later : {} };
  } catch {
    return { asks: [], later: {} };
  }
}

function saveAgendaState(stateDir: string, s: AgendaState, now: number): void {
  const later = Object.fromEntries(Object.entries(s.later).filter(([, l]) => l.until > now));
  const asks = s.asks.filter((a) => !a.doneAt || now - a.doneAt < THRESHOLDS.doneKept);
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(file(stateDir), JSON.stringify({ asks, later }, null, 2) + '\n');
}

/** Validates a new ask. Throws on bad input. */
export function cleanAsk(body: unknown): { text: string; detail?: string; sessionId?: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.text !== 'string' || !b.text.trim()) throw new Error('text is required');
  const text = b.text.trim();
  if (text.length > ASK_LIMITS.text) throw new Error(`text is longer than ${ASK_LIMITS.text} characters`);
  if (b.detail !== undefined && b.detail !== null && typeof b.detail !== 'string') throw new Error('detail must be text');
  const detail = typeof b.detail === 'string' ? b.detail.trim() || undefined : undefined;
  if (detail && detail.length > ASK_LIMITS.detail) throw new Error(`detail is longer than ${ASK_LIMITS.detail} characters`);
  const sessionId = typeof b.sessionId === 'string' && /^local_[0-9a-f-]+$/.test(b.sessionId) ? b.sessionId : undefined;
  return { text, detail, sessionId };
}

/** Adds an ask; the same text in the same project updates the one already open. Throws when the project has too many. */
export function addAsk(stateDir: string, projectId: string, ask: { text: string; detail?: string; sessionId?: string }, now = Date.now()): Ask {
  const s = loadAgendaState(stateDir);
  const open = s.asks.filter((a) => a.projectId === projectId && !a.doneAt);
  const same = open.find((a) => a.text === ask.text);
  if (same) {
    same.detail = ask.detail ?? same.detail;
    same.sessionId = ask.sessionId ?? same.sessionId;
    same.updatedAt = now;
    saveAgendaState(stateDir, s, now);
    return same;
  }
  if (open.length >= ASK_LIMITS.open) throw new Error(`this project already has ${ASK_LIMITS.open} open asks`);
  const entry: Ask = { id: randomBytes(4).toString('hex'), projectId, ...ask, createdAt: now, updatedAt: now };
  s.asks.push(entry);
  saveAgendaState(stateDir, s, now);
  return entry;
}

export const openAsks = (stateDir: string, projectId: string): Ask[] => loadAgendaState(stateDir).asks.filter((a) => a.projectId === projectId && !a.doneAt);

/** Closes an ask; false when no open ask has that id. */
export function closeAsk(stateDir: string, id: string, now = Date.now()): boolean {
  const s = loadAgendaState(stateDir);
  const a = s.asks.find((x) => x.id === id && !x.doneAt);
  if (!a) return false;
  a.doneAt = now;
  saveAgendaState(stateDir, s, now);
  return true;
}

/**
 * How long Later holds. Every kind also ends early when the item changes, except worse, which waits for the count to grow
 * (only git items have a count). week is the plain Later: until it changes, for at most a week.
 */
export const LATER_FOR = ['hour', 'tomorrow', 'monday', 'week', 'worse'] as const;
export type LaterFor = (typeof LATER_FOR)[number];
const atNine = (d: Date) => { d.setHours(9, 0, 0, 0); return d.getTime(); };
export function laterUntil(how: LaterFor, now: number): number {
  const d = new Date(now);
  if (how === 'hour') return now + HOUR;
  if (how === 'tomorrow') { d.setDate(d.getDate() + 1); return atNine(d); }
  if (how === 'monday') { d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7)); return atNine(d); }
  if (how === 'worse') return now + THRESHOLDS.laterWorse;
  return now + THRESHOLDS.later;
}

export function putOffLater(stateDir: string, it: AgendaItem, now = Date.now(), how: LaterFor = 'week'): void {
  if (how === 'worse' && it.source !== 'git') throw new Error('only uncommitted or unpushed work can wait until it gets worse');
  const s = loadAgendaState(stateDir);
  s.later[it.key] = { until: laterUntil(how, now), fingerprint: it.fingerprint, ...(how === 'worse' ? { worse: true } : {}) };
  saveAgendaState(stateDir, s, now);
}

/** Undoes Later: the item is back in the list at once. */
export function bringBack(stateDir: string, key: string, now = Date.now()): void {
  const s = loadAgendaState(stateDir);
  delete s.later[key];
  saveAgendaState(stateDir, s, now);
}

// ---------- reading the sources, at most as often as they are worth reading ----------

/** Where the Agenda reads from. The session parts come from the assistant (assistant.ts) and backup from its module: absent means no such items. */
export interface AgendaSources {
  sessions?(): SessionScan;
  liveSessions?(): Promise<Set<string>>;
  pending?(s: ClaudeSession): PendingTool | undefined;
  /** what the assistant says its sessions are doing (AssistantSessions.activity): undefined, no way to ask; null, it failed */
  activity?(): Promise<AgentActivity | null | undefined>;
  /** when a background session last moved (backgroundLastActive), for its "since" */
  lastActive?(cwd: string, sessionId: string, id?: string): number | undefined;
  /** whether a background session can be opened (Assistant.openBackground) */
  canAttach?: boolean;
  /** whether the search index is working: undefined where there is none to have, false when it can't open or update */
  searchIndex?(): boolean | undefined;
  git(dir: string): Promise<GitFacts | null>;
  backup?(): BackupStatus | null;
  /** outside-world items, and why GitHub couldn't be asked (outside.ts); absent where it isn't wired */
  outside?(): AgendaItem[];
  outsideError?(): string | undefined;
  review?(): AgendaItem | undefined;
  /** running servers that stopped answering (Runner.watch) */
  stalled?(): { projectId: string; since: number }[];
}

/** Whether each source could be read: if the app changes its format the list would otherwise just look clean. */
export interface AgendaHealth {
  /** absent without an assistant, or without the backup module */
  sessions?: { ok: boolean; files: number; parsed: number; summaries: number };
  /** absent when there is no way to ask the assistant what its sessions are doing; not ok when asking failed */
  activity?: { ok: boolean };
  /** absent without a search index to keep; not ok when it can't open or update, so search matches one exact phrase */
  search?: { ok: boolean };
  backup?: { ok: boolean };
  outside?: { ok: boolean; error?: string };
}
export interface AgendaView { needs: AgendaItem[]; look: AgendaItem[]; later: AgendaItem[]; count: number; health: AgendaHealth }

/** Below this many sessions, having no summary at all is normal. */
const FEW_SESSIONS = 5;
const sessionsReadable = (s: SessionScan): boolean => s.files === 0 || (s.parsed > 0 && (s.parsed < FEW_SESSIONS || s.summaries > 0));

export class Agenda {
  private o: { stateDir: string; roots: string[]; sources: AgendaSources; now?: () => number; fastMs?: number; gitMs?: number };
  private fast?: { at: number; value: Promise<Pick<AgendaInputs, 'sessions' | 'live' | 'pending' | 'status' | 'backup' | 'outside' | 'review'> & { scan: SessionScan; activityRead?: boolean }> };
  private slow?: { at: number; value: Promise<Map<string, GitFacts | null>> };

  constructor(o: Agenda['o']) { this.o = o; }

  private time(): number { return (this.o.now ?? Date.now)(); }

  private readFast() {
    const { sources } = this.o;
    return (async () => {
      const scan = sources.sessions?.() ?? { sessions: [], files: 0, parsed: 0, summaries: 0 };
      const [ps, activity] = await Promise.all([sources.liveSessions?.(), sources.activity?.()]);
      const status = statusBySession(scan.sessions, activity);
      // alive by either signal: Claude Code lists a session while its process runs, and ps still catches one it doesn't list
      const live = new Set([...(ps ?? []), ...[...status].filter(([, a]) => !(a.status && ENDED.has(a.status))).map(([id]) => id)]);
      const pending = new Map<string, PendingTool>();
      for (const s of scan.sessions) {
        const t = live.has(s.id) ? sources.pending?.(s) : undefined;
        if (t) pending.set(s.id, t);
      }
      const background: BackgroundSession[] = [];
      for (const [sessionId, a] of activity ?? []) {
        if (a.kind !== 'background' || !a.cwd) continue;
        const lastAt = sources.lastActive?.(a.cwd, sessionId, a.id);
        background.push({ sessionId, cwd: a.cwd, ...(a.id ? { id: a.id } : {}), ...(a.name ? { name: a.name } : {}), ...(a.status ? { status: a.status } : {}), ...(lastAt ? { lastAt } : {}) });
      }
      return { scan, activityRead: activity === undefined ? undefined : activity !== null, sessions: scan.sessions, live, pending, status, background, canAttach: !!sources.canAttach, backup: sources.backup?.() ?? null, outside: sources.outside?.() ?? [], review: sources.review?.(), stalled: sources.stalled?.() ?? [] };
    })();
  }

  private readGit(projects: AgendaProject[]) {
    const shown = projects.filter((p) => !p.hidden);
    return inBatches(shown.map((p) => async () => [p.id, await this.o.sources.git(p.dir)] as const), 4).then((all) => new Map(all));
  }

  private async inputs(projects: AgendaProject[]): Promise<{ inputs: AgendaInputs; scan: SessionScan; activityRead?: boolean }> {
    const now = this.time();
    if (!this.fast || now - this.fast.at >= (this.o.fastMs ?? 5000)) this.fast = { at: now, value: this.readFast() };
    if (!this.slow || now - this.slow.at >= (this.o.gitMs ?? 30_000)) this.slow = { at: now, value: this.readGit(projects) };
    const [{ scan, activityRead, ...fast }, git] = await Promise.all([this.fast.value, this.slow.value]);
    return { scan, activityRead, inputs: { ...fast, git, projects, roots: this.o.roots, assistant: !!this.o.sources.sessions } };
  }

  async view(projects: AgendaProject[]): Promise<AgendaView> {
    const { inputs, scan, activityRead } = await this.inputs(projects);
    const list = buildAgenda(inputs, loadAgendaState(this.o.stateDir), this.time());
    const outsideError = this.o.sources.outsideError?.();
    const { sources } = this.o;
    const searchOk = sources.searchIndex?.();
    return { ...list, health: { ...(sources.sessions ? { sessions: { ok: sessionsReadable(scan), files: scan.files, parsed: scan.parsed, summaries: scan.summaries } } : {}), ...(activityRead !== undefined ? { activity: { ok: activityRead } } : {}), ...(searchOk !== undefined ? { search: { ok: searchOk } } : {}), ...(sources.backup ? { backup: { ok: inputs.backup !== null } } : {}), ...(this.o.sources.outside ? { outside: { ok: !outsideError, ...(outsideError ? { error: outsideError } : {}) } } : {}) } };
  }

  /** The item as currently shown, Later ones included, so nothing can be acted on that the list didn't hand out. */
  async item(projects: AgendaProject[], key: unknown): Promise<AgendaItem | undefined> {
    const v = await this.view(projects);
    return [...v.needs, ...v.look, ...v.later].find((it) => it.key === key);
  }

  /** Forgets what was read, for after something changed on purpose. */
  forget(): void { this.fast = undefined; this.slow = undefined; }
}
