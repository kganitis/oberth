import { execFile } from 'node:child_process';
import { get, type ClientRequest, type IncomingMessage } from 'node:http';
import { sep } from 'node:path';
import { promisify } from 'node:util';
import type { Listener, Project } from './types.ts';

const run = promisify(execFile);

/** `lsof -nP -iTCP -sTCP:LISTEN -F pcn` → unique pid+port pairs (with the process name), in output order. */
export function parseLsofListen(out: string): { pid: number; port: number; command?: string }[] {
  const seen = new Set<string>();
  const res: { pid: number; port: number; command?: string }[] = [];
  let pid = 0;
  let command: string | undefined;
  for (const line of out.split('\n')) {
    if (line.startsWith('p')) { pid = Number(line.slice(1)); command = undefined; }
    else if (line.startsWith('c')) command = line.slice(1);
    else if (line.startsWith('n')) {
      const port = Number(line.slice(line.lastIndexOf(':') + 1));
      const key = `${pid}:${port}`;
      if (pid && port && !seen.has(key)) { seen.add(key); res.push(command ? { pid, port, command } : { pid, port }); }
    }
  }
  return res;
}

/** `lsof -a -d cwd -Fn -p …` → pid → cwd. */
export function parseLsofCwd(out: string): Map<number, string> {
  const m = new Map<number, string>();
  let pid = 0;
  for (const line of out.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid) m.set(pid, line.slice(1));
  }
  return m;
}

/** `ps -o pid=,pgid= -p …` → pid → pgid. */
export function parsePs(out: string): Map<number, number> {
  const m = new Map<number, number>();
  for (const line of out.trim().split('\n')) {
    const [pid, pgid] = line.trim().split(/\s+/).map(Number);
    if (pid) m.set(pid, pgid);
  }
  return m;
}

const tryRun = async (cmd: string, args: string[]): Promise<string> => {
  try { return (await run(cmd, args)).stdout; } catch (e: any) { return e?.stdout ?? ''; }
};

export async function listListeners(): Promise<Listener[]> {
  const pairs = parseLsofListen(await tryRun('/usr/sbin/lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn']));
  if (pairs.length === 0) return [];
  const pids = [...new Set(pairs.map((p) => p.pid))].join(',');
  const cwds = parseLsofCwd(await tryRun('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-Fn', '-p', pids]));
  const pgids = parsePs(await tryRun('/bin/ps', ['-o', 'pid=,pgid=', '-p', pids]));
  return pairs.map(({ pid, port, command }) => ({ pid, port, cwd: cwds.get(pid) ?? '', pgid: pgids.get(pid) ?? pid, ...(command ? { command } : {}) }));
}

/**
 * Listeners whose cwd is inside a project and that Oberth didn't start, keyed by project id. Oberth's own process
 * (selfPid) never counts: it runs in its own folder, which is listed, and a Stop there would stop the console itself.
 */
export function matchForeign(listeners: Listener[], projects: Project[], managed: Set<number>, selfPid = process.pid): Map<string, Listener[]> {
  const m = new Map<string, Listener[]>();
  for (const l of listeners) {
    if (managed.has(l.pgid) || !l.cwd || l.pid === selfPid) continue;
    // the deepest folder wins: a worktree inside its project's folder (.claude/worktrees/x) is the worktree's
    let p: Project | undefined;
    for (const q of projects) if ((l.cwd === q.dir || l.cwd.startsWith(q.dir + sep)) && (!p || q.dir.length > p.dir.length)) p = q;
    if (p) m.set(p.id, [...(m.get(p.id) ?? []), l]);
  }
  return m;
}

export function existingUrl(foreign: Listener[]): string | undefined {
  if (foreign.length === 0) return undefined;
  return `http://localhost:${Math.min(...foreign.map((l) => l.port))}/`;
}

/**
 * GET / on a local port, with a hard limit counted from the start: a socket timeout alone only counts idle time, and a
 * server that accepts and never answers (workerd's inspector port) held the listing for Node's 5-second default.
 */
const PROBE_MS = 800;
function probe(port: number, judge: (res: IncomingMessage) => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean) => { if (!done) { done = true; clearTimeout(timer); req?.destroy(); resolve(v); } };
    const timer = setTimeout(() => finish(false), PROBE_MS);
    let req: ClientRequest | undefined;
    try {
      req = get({ host: '127.0.0.1', port, path: '/', agent: false }, (res) => { res.resume(); finish(judge(res)); });
      req.on('error', () => finish(false));
    } catch { finish(false); }
  });
}

/**
 * What a leftover listener's port answered, kept for a minute per process and port: the dashboard and the menu bar ask
 * every two seconds, and a port that serves no page (an assistant's own listener, a debugger) won't start to.
 */
const PROBE_TTL = 60_000;
const probed = new Map<string, { at: number; v: Promise<boolean> }>();
function remembered(key: string, ask: () => Promise<boolean>): Promise<boolean> {
  const hit = probed.get(key);
  if (hit && Date.now() - hit.at < PROBE_TTL) return hit.v;
  const v = ask();
  probed.set(key, { at: Date.now(), v });
  if (probed.size > 500) for (const [k, e] of probed) if (Date.now() - e.at >= PROBE_TTL) probed.delete(k);
  return v;
}

/** True if the port answers GET / with HTML. */
const servesHtml = (l: Listener): Promise<boolean> => remembered(`html:${l.pid}:${l.port}`, () => probe(l.port, (res) => /text\/html/i.test(String(res.headers['content-type'] ?? ''))));

/** True if the port answers GET / with a non-error status: a page, not a debugger port or raw TCP. */
const servesPage = (l: Listener): Promise<boolean> => remembered(`page:${l.pid}:${l.port}`, () => probe(l.port, (res) => (res.statusCode ?? 500) < 400));

/** Keeps only leftover listeners that serve pages; projects left with none are dropped. Every port is asked at once. */
export async function keepWebListeners(m: Map<string, Listener[]>): Promise<Map<string, Listener[]>> {
  const out = new Map<string, Listener[]>();
  await Promise.all([...m].map(async ([id, ls]) => {
    const ok = await Promise.all(ls.map(servesPage));
    const kept = ls.filter((_, i) => ok[i]);
    if (kept.length) out.set(id, kept);
  }));
  return new Map([...m.keys()].filter((id) => out.has(id)).map((id) => [id, out.get(id)!]));
}

/** The page of a leftover server: the lowest port that serves HTML (skips API ports), else the lowest port. */
export async function foreignUrl(foreign: Listener[]): Promise<string | undefined> {
  const byPort = [...new Map(foreign.map((l) => [l.port, l])).values()].sort((a, b) => a.port - b.port);
  const html = await Promise.all(byPort.map(servesHtml));
  const page = byPort.find((_, i) => html[i])?.port;
  return page ? `http://localhost:${page}/` : existingUrl(foreign);
}
