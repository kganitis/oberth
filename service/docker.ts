// Docker Desktop for launches that use docker: a command whose program is docker or docker-compose, or a shell script
// (bash -c "…") that runs one. When the daemon isn't up, the runner starts Docker Desktop and waits for it before the
// step is spawned (ensureDocker), and the pre-flight check says so beforehand (dockerRunning).
import { execFile } from 'node:child_process';
import { basename } from 'node:path';

const DOCKER = new Set(['docker', 'docker-compose']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash']);
/** words that may stand before the command itself in a shell segment */
const PREFIX = new Set(['exec', 'command', 'time', 'nohup', 'sudo', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', '!']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

const unquote = (w: string): string => w.replace(/^(['"])(.*)\1$/, '$2');

interface Frame { buf: string; close: ')' | '`' | null; q: '' | '"' | "'" }

/** The simple commands of a shell script, roughly: split at ; & | newlines and brackets outside quotes, with $( ) and
 *  backticks as commands of their own. Quoted text stays inside its command, so `echo "docker ps"` is one echo. */
export function shellCommands(s: string): string[] {
  const out: string[] = [];
  const stack: Frame[] = [{ buf: '', close: null, q: '' }];
  const flush = (f: Frame) => { if (f.buf.trim()) out.push(f.buf.trim()); f.buf = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const f = stack[stack.length - 1];
    if (f.q === "'") { if (c === "'") f.q = ''; f.buf += c; continue; }
    if (c === '\\') { f.buf += c + (s[i + 1] ?? ''); i++; continue; }
    if (c === '$' && s[i + 1] === '(') { if (!f.q) flush(f); stack.push({ buf: '', close: ')', q: '' }); i++; continue; }
    if (c === '`') {
      if (f.close === '`' && !f.q) { flush(f); stack.pop(); } else { if (!f.q) flush(f); stack.push({ buf: '', close: '`', q: '' }); }
      continue;
    }
    if (f.q === '"') { if (c === '"') f.q = ''; f.buf += c; continue; }
    if (c === "'" || c === '"') { f.q = c; f.buf += c; continue; }
    if (c === ')' && f.close === ')' && stack.length > 1) { flush(f); stack.pop(); continue; }
    if (';&|\n(){}'.includes(c)) { flush(f); continue; }
    f.buf += c;
  }
  for (const f of stack) flush(f);
  return out;
}

/** Does this shell script run docker or docker-compose as a command (not just mention the word)? */
export function scriptRunsDocker(script: string): boolean {
  for (const cmd of shellCommands(script)) {
    const words = cmd.split(/\s+/).filter(Boolean);
    let i = 0;
    while (i < words.length && (PREFIX.has(words[i]) || ASSIGNMENT.test(words[i]))) i++;
    if (i < words.length && DOCKER.has(basename(unquote(words[i])))) return true;
  }
  return false;
}

/** Does this command line run docker: its program, through env, or a shell's -c script? */
export function usesDocker(argv: string[]): boolean {
  const prog = basename(argv[0] ?? '');
  if (DOCKER.has(prog)) return true;
  if (prog === 'env') {
    const rest = argv.slice(1);
    const at = rest.findIndex((a) => !a.startsWith('-') && !ASSIGNMENT.test(a));
    return at >= 0 && usesDocker(rest.slice(at));
  }
  if (SHELLS.has(prog)) {
    const c = argv.findIndex((a, i) => i > 0 && /^-[a-z]*c[a-z]*$/.test(a));
    return c > 0 && typeof argv[c + 1] === 'string' && scriptRunsDocker(argv[c + 1]);
  }
  return false;
}

// ---- starting Docker Desktop ----

export type DockerState = 'up' | 'down' | 'missing';

export interface DockerTools {
  /** docker info: up, down (the daemon doesn't answer), missing (no docker on the PATH) */
  info(env: Record<string, string>): Promise<DockerState>;
  /** open -g -a Docker; an error message when it couldn't */
  start(env: Record<string, string>): Promise<string | undefined>;
  sleep(ms: number): Promise<void>;
  now(): number;
}

const run = (cmd: string, args: string[], env: Record<string, string>, timeout: number) =>
  new Promise<{ error?: { code?: string | number | null; message: string }; stderr: string }>((resolve) => {
    execFile(cmd, args, { env, timeout }, (error, _stdout, stderr) => resolve({ error: error ?? undefined, stderr: String(stderr ?? '') }));
  });

export const systemDocker: DockerTools = {
  async info(env) {
    const r = await run('docker', ['info', '--format', '{{.ServerVersion}}'], env, 10_000);
    return !r.error ? 'up' : r.error.code === 'ENOENT' ? 'missing' : 'down';
  },
  async start(env) {
    if (process.platform !== 'darwin') return 'Oberth starts Docker Desktop on macOS only';
    // -g: in the background, so it doesn't take the focus or bring its window forward
    const r = await run('/usr/bin/open', ['-g', '-a', 'Docker'], env, 15_000);
    return r.error ? (r.stderr.trim() || r.error.message) : undefined;
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
};

export const DOCKER_WAIT_MS = 120_000;

export interface EnsureOptions { timeoutMs?: number; intervalMs?: number; tools?: DockerTools }

/**
 * Makes sure the Docker daemon answers before a docker command is spawned: when it doesn't, starts Docker Desktop and
 * polls docker info until it does. Writes what it does to the launch's output. Gives an error message when Docker
 * didn't come up in time (or couldn't be started), else undefined; also undefined when docker itself is missing (the
 * spawn says so) or the launch was stopped meanwhile (cancelled).
 */
export async function ensureDocker(env: Record<string, string>, write: (text: string) => void, cancelled: () => boolean, o: EnsureOptions = {}): Promise<string | undefined> {
  const { timeoutMs = DOCKER_WAIT_MS, intervalMs = 2000, tools = systemDocker } = o;
  if ((await tools.info(env)) !== 'down' || cancelled()) return undefined;
  write('Docker is not running; starting Docker Desktop…\n');
  const failed = (msg: string) => { write(`${msg}\n`); return msg; };
  const err = await tools.start(env);
  if (err) return failed(`Docker is not running, and Docker Desktop could not be started: ${err}`);
  const end = tools.now() + timeoutMs;
  while (tools.now() < end) {
    await tools.sleep(intervalMs);
    if (cancelled()) return undefined;
    if ((await tools.info(env)) === 'up') { write('Docker is up.\n'); return undefined; }
  }
  return failed(`Docker Desktop did not start within ${Math.round(timeoutMs / 1000)}s. Start it by hand, then launch again.`);
}

// ---- for the pre-flight check ----

const REFRESH_MS = 30_000;
const FORGET_MS = 120_000;

/**
 * Whether the Docker daemon answers, for the pre-flight check, which runs on every listing. It never waits: it gives
 * the last answer while that is under 2 minutes old (undefined before the first, or after that: no note rather than a
 * wrong one), and asks docker again in the background when the answer is over 30 s old and something is listing.
 * Launch doesn't rely on it: the runner asks docker itself.
 */
export function dockerProbe(info: () => Promise<DockerState>, now: () => number = Date.now): () => boolean | undefined {
  let known: { at: number; up: boolean } | undefined;
  let asking = false;
  return () => {
    const t = now();
    if (!asking && (!known || t - known.at > REFRESH_MS)) {
      asking = true;
      info().then((s) => { known = { at: now(), up: s === 'up' }; }, () => {}).finally(() => { asking = false; });
    }
    return known && t - known.at <= FORGET_MS ? known.up : undefined;
  };
}
