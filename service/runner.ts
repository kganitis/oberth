import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, createWriteStream, mkdirSync, openSync, readSync, renameSync, statSync, unlinkSync, writeFileSync, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import { ensureDocker, usesDocker } from './docker.ts';
import { ErrorTracker } from './errors.ts';
import { foreignUrl, listListeners } from './ports.ts';
import { findPageUrlDetail, probe } from './readiness.ts';
import type { Listener, Mode, RunPlan, RunState, RunStatus } from './types.ts';

/** How much of the previous run's log is kept. */
const PREV_LOG_CAP = 2 * 1024 * 1024;

export interface RunnerOptions {
  logDir: string;
  onReady: (id: string, url: string) => void;
  /** every settled change: running, failed (with the status it failed from), stopped */
  onStatus?: (id: string, state: RunState, from: RunStatus) => void;
  /**
   * How long a starting server may go without printing anything before the launch fails. Output resets it, so a
   * Docker build or image pull that keeps printing may take longer, up to readyMaxMs in all.
   */
  readyTimeoutMs?: number;
  /** The longest a server may take to become ready, however much it prints. */
  readyMaxMs?: number;
  windowGraceMs?: number;
  /** How long a bare (unlabelled) URL waits for a labelled one before it is used. */
  weakGraceMs?: number;
  /** after this long without a URL in the output, look for ports the run's process group listens on */
  portFallbackMs?: number;
  listeners?: () => Promise<Listener[]>;
  /**
   * Before a step that runs docker: start Docker Desktop if its daemon isn't up, and wait for it (docker.ts). Gives an
   * error message to fail the launch with. Its wait has its own budget (2 minutes): readyTimeoutMs starts once the step
   * is spawned. Tests pass fakes.
   */
  ensureDocker?: (env: Record<string, string>, write: (text: string) => void, cancelled: () => boolean) => Promise<string | undefined>;
  /** while a server runs, how often its address is checked, how long each check waits, and how many misses in a row mean it stopped answering */
  watchMs?: number;
  watchTimeoutMs?: number;
  watchMisses?: number;
}

interface Run {
  state: RunState;
  child?: ChildProcess;
  log?: WriteStream;
  stopping: boolean;
  exited?: Promise<void>;
  timers: NodeJS.Timeout[];
  /** the process group was killed and swept; never signal it again (its pgid may be reused) */
  swept?: boolean;
  /** errors in the server's own output (the last step), since this launch */
  errors: ErrorTracker;
  /** the next check that the running server still answers, and the misses in a row so far (watch) */
  watch?: NodeJS.Timeout;
  misses?: { count: number; since: number };
}

const ACTIVE = new Set(['installing', 'starting', 'running']);

export class Runner {
  private runs = new Map<string, Run>();
  private opts: Required<RunnerOptions>;

  constructor(opts: RunnerOptions) {
    this.opts = { onStatus: () => {}, readyTimeoutMs: 60_000, readyMaxMs: 10 * 60_000, windowGraceMs: 3000, weakGraceMs: 3000, portFallbackMs: 5000, watchMs: 60_000, watchTimeoutMs: 10_000, watchMisses: 3, listeners: listListeners, ensureDocker: (env, write, cancelled) => ensureDocker(env, write, cancelled), ...opts };
    mkdirSync(opts.logDir, { recursive: true });
  }

  logPath(id: string): string { return join(this.opts.logDir, `${id}.log`); }
  /** The run before this one's log, kept at each launch so a crash's output survives the relaunch that tries again. */
  prevLogPath(id: string): string { return join(this.opts.logDir, `${id}.prev.log`); }

  /** Moves the last run's log aside, its last 2 MB at most; an empty one is left to be overwritten. */
  private keepPrevious(id: string): void {
    const cur = this.logPath(id), prev = this.prevLogPath(id);
    try {
      const size = statSync(cur).size;
      if (!size) return;
      if (size <= PREV_LOG_CAP) { renameSync(cur, prev); return; }
      const buf = Buffer.alloc(PREV_LOG_CAP);
      const fd = openSync(cur, 'r');
      try { readSync(fd, buf, 0, PREV_LOG_CAP, size - PREV_LOG_CAP); } finally { closeSync(fd); }
      // from the first whole line
      const nl = buf.indexOf(10);
      writeFileSync(prev, nl >= 0 ? buf.subarray(nl + 1) : buf);
      unlinkSync(cur);
    } catch { /* no log yet, or it can't be moved: the new run overwrites it as before */ }
  }

  state(id: string): RunState { return this.runs.get(id)?.state ?? { id, status: 'stopped', mode: 'local' }; }

  /** Errors seen in the current (or last) run's server output. */
  errors(id: string): ErrorTracker | undefined { return this.runs.get(id)?.errors; }

  /** Process group → project id, for the runs that are alive. */
  managedByPgid(): Map<number, string> {
    const m = new Map<number, string>();
    for (const [id, r] of this.runs) if (r.child?.pid && r.child.exitCode === null && r.child.signalCode === null) m.set(r.child.pid, id);
    return m;
  }

  managedPgids(): Set<number> { return new Set(this.managedByPgid().keys()); }

  /** Starts a run; while one is active for this id, returns its state unchanged. */
  start(id: string, plan: RunPlan, mode: Mode): RunState {
    const existing = this.runs.get(id);
    // active, or being stopped: a click now must not start a second copy
    if (existing && (ACTIVE.has(existing.state.status) || existing.state.status === 'stopping')) return existing.state;
    const run: Run = { state: { id, status: 'starting', mode, startedAt: Date.now(), lanNote: plan.lanNote }, stopping: false, timers: [], errors: new ErrorTracker() };
    this.runs.set(id, run);
    this.keepPrevious(id);
    const log = createWriteStream(this.logPath(id), { flags: 'w' });
    run.log = log;
    this.step(run, plan, 0, log);
    return run.state;
  }

  private fail(run: Run, error: string): void {
    if (run.stopping) return;
    const from = run.state.status;
    run.state = { ...run.state, status: 'failed', error, pid: undefined };
    this.opts.onStatus(run.state.id, run.state, from);
    run.timers.forEach(clearTimeout);
    clearTimeout(run.watch);
    void this.terminate(run);
  }

  /** SIGTERM the group, wait up to 5 s for the leader, then SIGKILL whatever is left, once. */
  private async terminate(run: Run): Promise<void> {
    const child = run.child;
    if (!child?.pid || run.swept) return;
    run.swept = true;
    const leaderAlive = child.exitCode === null && child.signalCode === null;
    this.killGroup(child.pid, 'SIGTERM');
    if (leaderAlive) {
      const killer = setTimeout(() => this.killGroup(child.pid!, 'SIGKILL'), 5000);
      await run.exited;
      clearTimeout(killer);
    }
    this.killGroup(child.pid, 'SIGKILL');
  }

  private step(run: Run, plan: RunPlan, i: number, log: WriteStream): void {
    const step = plan.steps[i];
    run.state.status = step.label === 'install' ? 'installing' : 'starting';
    run.state.command = step.argv.join(' ');
    if (!usesDocker(step.argv)) { this.spawnStep(run, plan, i, log); return; }
    // a docker step waits for Docker Desktop first; stopping meanwhile ends the wait
    const write = (text: string) => { if (!run.stopping) log.write(text); };
    this.opts.ensureDocker(plan.env, write, () => run.stopping)
      .catch((e: Error) => { const m = `could not check Docker: ${e.message}`; write(`${m}\n`); return m; })
      .then((error) => {
        if (run.stopping) return;
        if (error) { log.end(); this.fail(run, error); return; }
        // inside a promise, a throw from spawn (an argument with a NUL byte) would leave the run starting forever
        try { this.spawnStep(run, plan, i, log); } catch (e) { log.end(); this.fail(run, `could not start ${step.argv[0]}: ${(e as Error).message}`); }
      });
  }

  private spawnStep(run: Run, plan: RunPlan, i: number, log: WriteStream): void {
    const step = plan.steps[i];
    const last = i === plan.steps.length - 1;
    const [cmd, ...args] = step.argv;
    const child = spawn(cmd, args, { cwd: plan.cwd, env: plan.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    run.child = child;
    run.state.pid = child.pid;
    run.exited = new Promise((r) => child.once('close', () => r()));
    let output = '';
    let chosen = false;
    const begun = Date.now();
    let lastOutput = begun;
    let weakTimer: NodeJS.Timeout | undefined;
    const choose = (url: string) => { chosen = true; clearTimeout(weakTimer); void this.awaitReady(run, url); };
    if (last && plan.localUrl && !plan.window) choose(plan.localUrl);
    else if (last && !plan.window) {
      // Fallback for servers that never print a URL: the ports their own process group listens on.
      const look = async () => {
        if (chosen || run.state.status !== 'starting' || run.stopping || run.child !== child) return;
        const mine = (await this.opts.listeners()).filter((l) => l.pgid === child.pid);
        if (chosen) return;
        if (mine.length) { choose((await foreignUrl(mine))!); return; }
        run.timers.push(setTimeout(look, 1000));
      };
      run.timers.push(setTimeout(look, this.opts.portFallbackMs));
    }
    const onData = (b: Buffer) => {
      log.write(b);
      lastOutput = Date.now();
      if (last) run.errors.feed(b.toString());
      if (!last || plan.window || chosen) return;
      output = (output + b.toString()).slice(-65536);
      const found = findPageUrlDetail(output);
      if (!found) return;
      if (found.strong) choose(found.url);
      else if (!weakTimer) {
        weakTimer = setTimeout(() => { if (!chosen) choose(findPageUrlDetail(output)!.url); }, this.opts.weakGraceMs);
        run.timers.push(weakTimer);
      }
    };
    child.stdout!.on('data', onData);
    child.stderr!.on('data', onData);
    child.once('error', (e) => this.fail(run, `could not start ${cmd}: ${e.message}`));
    child.once('close', (code, signal) => {
      if (!run.stopping && !last && code === 0) { this.step(run, plan, i + 1, log); return; }
      log.end();
      if (run.stopping || run.state.status === 'failed') return;
      this.fail(run, `${step.argv.join(' ')} exited with ${signal ? `signal ${signal}` : `code ${code}`}`);
    });
    if (!last) return;
    if (plan.window) {
      run.timers.push(setTimeout(() => {
        if (run.state.status !== 'starting') return;
        run.state.status = 'running';
        this.opts.onStatus(run.state.id, run.state, 'starting');
      }, this.opts.windowGraceMs));
    } else {
      // Fails after readyTimeoutMs without output, or readyMaxMs in all: a build that keeps printing is still working.
      const { readyTimeoutMs: quiet, readyMaxMs: max } = this.opts;
      const secs = (ms: number) => `${Math.round(ms / 1000)}s`;
      const check = () => {
        if (run.state.status !== 'starting' || run.stopping || run.child !== child) return;
        const now = Date.now();
        if (now - begun >= max) { this.fail(run, `not ready after ${secs(max)}`); return; }
        if (now - lastOutput >= quiet) {
          this.fail(run, now - begun - quiet < 1000 ? `not ready after ${secs(quiet)}` : `not ready after ${secs(now - begun)}, with no output for the last ${secs(quiet)}`);
          return;
        }
        run.timers.push(setTimeout(check, Math.min(lastOutput + quiet, begun + max) - now));
      };
      run.timers.push(setTimeout(check, Math.min(quiet, max)));
    }
  }

  private async awaitReady(run: Run, url: string): Promise<void> {
    while (run.state.status === 'starting' && !run.stopping) {
      if (await probe(url, 1000)) {
        if (run.state.status !== 'starting' || run.stopping) return;
        run.state = { ...run.state, status: 'running', url };
        this.opts.onStatus(run.state.id, run.state, 'starting');
        this.opts.onReady(run.state.id, url);
        this.watch(run, url);
        return;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  /**
   * Ready once doesn't mean it stays so: a server can hang with its process alive (stuck on an error that never
   * responds, a frozen Python server), and it would look green. So its address is asked every minute; any answer
   * counts, an error page too. After a few misses in a row the run is marked, and the first answer clears it.
   * Read-only: nothing is restarted.
   */
  private watch(run: Run, url: string): void {
    const next = () => {
      run.watch = setTimeout(async () => {
        if (run.state.status !== 'running' || run.stopping || run.state.url !== url) return;
        const ok = await probe(url, this.opts.watchTimeoutMs);
        if (run.state.status !== 'running' || run.stopping || run.state.url !== url) return;
        if (ok) {
          run.misses = undefined;
          if (run.state.notRespondingSince) { const { notRespondingSince: _, ...rest } = run.state; run.state = rest; }
        } else {
          run.misses = { count: (run.misses?.count ?? 0) + 1, since: run.misses?.since ?? Date.now() };
          if (run.misses.count >= this.opts.watchMisses && !run.state.notRespondingSince) run.state = { ...run.state, notRespondingSince: run.misses.since };
        }
        next();
      }, this.opts.watchMs);
      run.watch.unref?.();
    };
    next();
  }

  private killGroup(pgid: number, signal: NodeJS.Signals): void {
    try { process.kill(-pgid, signal); } catch { /* already gone */ }
  }

  async stop(id: string): Promise<void> {
    const run = this.runs.get(id);
    if (!run) return;
    if (run.stopping) { await run.exited; return; }
    const from = run.state.status;
    run.stopping = true;
    run.timers.forEach(clearTimeout);
    clearTimeout(run.watch);
    if (ACTIVE.has(run.state.status)) run.state = { ...run.state, status: 'stopping' };
    await this.terminate(run);
    run.log?.end();
    run.state = { id, status: 'stopped', mode: run.state.mode };
    run.child = undefined;
    if (from !== 'stopped' && from !== 'failed') this.opts.onStatus(id, run.state, from);
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.runs.keys()].map((id) => this.stop(id)));
  }
}
