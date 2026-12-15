// Oberth checking itself: the service, the launch agent, its Node, config.json, the menu bar app, the oberth command, the
// MCP registration, optional tools, the assistant's sources and the service log. `oberth doctor`, the MCP tool and the
// dashboard's Settings all show this one report; `oberth report` turns it into a pre-filled GitHub issue.
// Everything outside comes in through Probes, so tests run the checks with fakes and the CLI can run them while the
// service is down.
import { execFile } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { stripAnsi } from './ansi.ts';
import type { AgendaHealth } from './agenda.ts';

export type CheckState = 'ok' | 'warn' | 'fail' | 'off';
export interface Check { id: string; label: string; state: CheckState; detail: string; fix?: string }
export interface DoctorReport { version: string; node: string; macos: string; dir: string; checks: Check[] }

/** 'unknown': Claude Code didn't answer in time, as on a Mac that is very busy. */
export type McpState = 'registered' | 'missing' | 'no-claude' | 'unknown';

/** 'slow': something listens on the port but didn't answer in time. */
export type ServiceState = 'up' | 'slow' | 'down';

export interface Probes {
  version?: string;
  /** installed with Homebrew: brew services runs it, and `oberth setup` does the rest */
  brew?: boolean;
  /** Oberth's folder, shown with ~ */
  repoDir: string;
  home: string;
  label: string;
  port: number;
  proxyPort: number;
  logDir: string;
  /** the service's own log */
  serviceLog: string;
  stateDir: string;
  configFile: string;
  configProblems: string[];
  /** this process's Node */
  nodeVersion: string;
  macos(): Promise<string>;
  /** the launch agent install.sh writes: whether its plist exists, launchd has it, it runs, and the node it starts */
  agent(): Promise<{ plist: boolean; loaded: boolean; running: boolean; pid?: number; node?: string }>;
  nodeVersionAt(bin: string): Promise<string | null>;
  service(): Promise<ServiceState>;
  /** the command listening on a port, null when none */
  portHolder(port: number): Promise<string | null>;
  /** the token file's permission bits, null when missing */
  tokenMode(): number | null;
  app(): Promise<{ installed: boolean; version?: string; running: boolean }>;
  /** whether ~/.local/bin/oberth is Oberth's */
  cli(): boolean;
  mcp(): Promise<McpState>;
  has(cmd: string): boolean;
  logTail(lines: number): string[];
}

/** What only the running service knows. */
export interface ServiceFacts { health?: AgendaHealth; proxyUp?: boolean; proxyOn?: boolean; assistant?: string }

export const NODE_MIN = '22.18.0';
export function nodeOk(v: string): boolean {
  const [a, b] = v.replace(/^v/, '').split('.').map(Number);
  return a > 22 || (a === 22 && b >= 18);
}

const tilde = (p: string, home: string): string => (p === home ? '~' : p.startsWith(home + '/') ? `~${p.slice(home.length)}` : p);
/** A log line that reports a failure: "Error:", "TypeError", "uncaught exception", "EADDRINUSE"… */
const isErrorLine = (l: string): boolean => /\b(error|exception|uncaught|unhandled|crash(ed|es)?)\b/i.test(l) || /\w+Error\b|\bE(ADDRINUSE|ACCES|NOENT|PERM)\b/.test(l);

/** Runs every check. Without facts (the service is down), the checks only the service can make are left out. */
export async function diagnose(p: Probes, facts?: ServiceFacts): Promise<DoctorReport> {
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  const kick = p.brew ? 'brew services restart oberth' : `launchctl kickstart -k gui/$UID/${p.label}`;
  const install = p.brew ? 'oberth setup' : `bash ${tilde(p.repoDir, p.home)}/scripts/install.sh`;
  const [service, agent, app, mcp, macos] = await Promise.all([p.service(), p.agent(), p.app(), p.mcp(), p.macos()]);

  // the service and what keeps it running
  const pid = agent.pid ? ` (pid ${agent.pid})` : '';
  if (service === 'up') add({ id: 'service', label: 'Service', state: 'ok', detail: `running on http://127.0.0.1:${p.port}/${pid}` });
  else {
    const holder = await p.portHolder(p.port);
    add(holder && !/^node$/i.test(holder)
      ? { id: 'service', label: 'Service', state: 'fail', detail: `not answering: port ${p.port} is held by ${holder}`, fix: `set "port" in config.json to a free one, then run ${install}` }
      : service === 'slow'
      ? { id: 'service', label: 'Service', state: 'warn', detail: `slow to answer on port ${p.port}${pid}`, fix: `run oberth doctor again when the Mac is less busy; if it still says this, ${kick}` }
      : { id: 'service', label: 'Service', state: 'fail', detail: `not answering on port ${p.port}`, fix: `${kick}, then read ${tilde(p.serviceLog, p.home)} if it stops again` });
  }
  if (!agent.plist) add({ id: 'agent', label: 'Launch agent', state: 'fail', detail: `not installed (${p.label})`, fix: install });
  else if (!agent.loaded) add({ id: 'agent', label: 'Launch agent', state: 'fail', detail: `installed but not loaded (${p.label})`, fix: p.brew ? kick : `launchctl bootstrap gui/$UID ~/Library/LaunchAgents/${p.label}.plist` });
  else add({ id: 'agent', label: 'Launch agent', state: agent.running ? 'ok' : 'warn', detail: agent.running ? `${p.brew ? 'brew services' : p.label}, starts at login` : `${p.label} is loaded but not running`, ...(agent.running ? {} : { fix: kick }) });

  if (agent.node) {
    const v = await p.nodeVersionAt(agent.node);
    if (!v) add({ id: 'node', label: 'Node.js', state: 'fail', detail: `the launch agent's Node at ${tilde(agent.node, p.home)} is gone`, fix: `install Node ${NODE_MIN} or newer, then run ${install}` });
    else if (!nodeOk(v)) add({ id: 'node', label: 'Node.js', state: 'fail', detail: `${v} at ${tilde(agent.node, p.home)} is older than ${NODE_MIN}`, fix: `install a newer Node, then run ${install}` });
    else add({ id: 'node', label: 'Node.js', state: 'ok', detail: `${v} at ${tilde(agent.node, p.home)}` });
  } else add({ id: 'node', label: 'Node.js', state: nodeOk(p.nodeVersion) ? 'ok' : 'fail', detail: p.nodeVersion, ...(nodeOk(p.nodeVersion) ? {} : { fix: `install Node ${NODE_MIN} or newer` }) });

  // settings
  if (!existsSync(p.configFile)) add({ id: 'config', label: 'config.json', state: 'ok', detail: 'none, so the defaults (projects in ~/Dev)' });
  else if (p.configProblems.length) add({ id: 'config', label: 'config.json', state: 'warn', detail: p.configProblems.join('; '), fix: `fix ${tilde(p.configFile, p.home)}: each field with a problem uses its default meanwhile` });
  else add({ id: 'config', label: 'config.json', state: 'ok', detail: tilde(p.configFile, p.home) });
  const mode = p.tokenMode();
  if (mode === null) add({ id: 'token', label: 'Token', state: service === 'down' ? 'off' : 'warn', detail: 'no token file yet', ...(service !== 'down' ? { fix: kick } : {}) });
  else if (mode & 0o077) add({ id: 'token', label: 'Token', state: 'warn', detail: 'readable by other users', fix: `chmod 600 "${tilde(p.stateDir, p.home)}/token"` });

  if (facts?.proxyOn) {
    if (facts.proxyUp) add({ id: 'proxy', label: 'Stable addresses', state: 'ok', detail: `http://<name>.localhost:${p.proxyPort}/` });
    else {
      const holder = await p.portHolder(p.proxyPort);
      add({ id: 'proxy', label: 'Stable addresses', state: 'warn', detail: `not listening on port ${p.proxyPort}${holder ? `, held by ${holder}` : ''}`, fix: `set "proxyPort" in config.json to a free one, then ${kick}` });
    }
  }

  // the parts around it
  if (!app.installed) add({ id: 'app', label: 'Menu bar app', state: 'warn', detail: 'not installed', fix: `${install} (it needs the Xcode Command Line Tools: xcode-select --install)` });
  else if (p.version && app.version && app.version !== p.version) add({ id: 'app', label: 'Menu bar app', state: 'warn', detail: `version ${app.version}, but Oberth is ${p.version}`, fix: install });
  else add({ id: 'app', label: 'Menu bar app', state: app.running ? 'ok' : 'warn', detail: app.running ? 'running' : 'installed but not running', ...(app.running ? {} : { fix: 'open ~/Applications/Oberth.app' }) });
  if (!p.brew) add(p.cli() ? { id: 'cli', label: 'oberth command', state: 'ok', detail: '~/.local/bin/oberth' } : { id: 'cli', label: 'oberth command', state: 'warn', detail: 'not installed', fix: install });
  if (mcp === 'no-claude') add({ id: 'mcp', label: 'MCP server', state: 'off', detail: 'Claude Code not found; other agents can add scripts/mcp.ts' });
  else if (mcp === 'unknown') add({ id: 'mcp', label: 'MCP server', state: 'warn', detail: "couldn't check: Claude Code took too long to answer", fix: 'run oberth doctor again when the Mac is less busy' });
  else add(mcp === 'registered' ? { id: 'mcp', label: 'MCP server', state: 'ok', detail: "registered with Claude Code as 'oberth'" } : { id: 'mcp', label: 'MCP server', state: 'warn', detail: 'not registered with Claude Code', fix: install });

  // the assistant's sources and the rest, as the service reads them
  const h = facts?.health;
  if (h?.sessions) add(h.sessions.ok
    ? { id: 'sessions', label: 'Claude sessions', state: 'ok', detail: h.sessions.files ? `${h.sessions.parsed} of ${h.sessions.files} session files read` : 'no sessions yet' }
    : { id: 'sessions', label: 'Claude sessions', state: 'warn', detail: `the Claude app's session files couldn't be read (${h.sessions.parsed} of ${h.sessions.files}); a Claude update may have changed them`, fix: 'update Oberth; if the latest still says this, run oberth report' });
  if (h?.activity) add({ id: 'activity', label: 'Claude activity', state: h.activity.ok ? 'ok' : 'warn', detail: h.activity.ok ? 'claude agents answers' : "claude agents --json didn't answer, so working and waiting sessions may be missed", ...(h.activity.ok ? {} : { fix: 'update Claude Code' }) });
  if (h?.search) add({ id: 'search', label: 'Search index', state: h.search.ok ? 'ok' : 'warn', detail: h.search.ok ? 'up to date' : "can't open or update, so search matches one exact phrase", ...(h.search.ok ? {} : { fix: `${kick}; if it persists, delete the index in the state folder and restart` }) });
  if (h?.backup) add({ id: 'backup', label: 'Backup log', state: h.backup.ok ? 'ok' : 'warn', detail: h.backup.ok ? 'read' : "can't be read", ...(h.backup.ok ? {} : { fix: 'check "backup.log" in config.json' }) });
  if (h?.outside) add({ id: 'outside', label: 'Outside checks', state: h.outside.ok ? 'ok' : 'warn', detail: h.outside.ok ? 'GitHub, PyPI and live sites checked' : `failed: ${h.outside.error ?? 'unknown error'}` });
  if (!facts && service !== 'up') add({ id: 'sources', label: 'Sources', state: 'off', detail: `the Claude sources, search and outside checks are checked once the service ${service === 'slow' ? 'answers' : 'runs'}` });

  add(p.has('rg') ? { id: 'rg', label: 'ripgrep', state: 'ok', detail: 'search across code' } : { id: 'rg', label: 'ripgrep', state: 'off', detail: 'not installed, so search skips code', fix: 'brew install ripgrep' });
  add(p.has('gh') ? { id: 'gh', label: 'GitHub CLI', state: 'ok', detail: 'stars and issues on released projects' } : { id: 'gh', label: 'GitHub CLI', state: 'off', detail: 'not installed, so released projects show no GitHub facts', fix: 'brew install gh && gh auth login' });

  const tail = p.logTail(200);
  const errors = tail.filter(isErrorLine);
  add(errors.length
    ? { id: 'log', label: 'Service log', state: 'warn', detail: `${errors.length === 1 ? 'one error line' : `${errors.length} error lines`} in its last ${tail.length} lines; the latest: ${errors[errors.length - 1].slice(0, 160)}`, fix: `tail -50 "${tilde(p.serviceLog, p.home)}"` }
    : { id: 'log', label: 'Service log', state: 'ok', detail: tail.length ? 'no errors lately' : 'empty' });

  return { version: p.version ?? 'unknown', node: p.nodeVersion, macos, dir: tilde(p.repoDir, p.home), checks };
}

const MARK: Record<CheckState, string> = { ok: '✓', warn: '!', fail: '✗', off: '–' };

/** The report as `oberth doctor` prints it. */
export function formatReport(r: DoctorReport): string {
  const w = Math.max(...r.checks.map((c) => c.label.length));
  const lines = [`Oberth ${r.version}, Node ${r.node.replace(/^v/, '')}, macOS ${r.macos}, in ${r.dir}`, ''];
  for (const c of r.checks) {
    lines.push(`${MARK[c.state]} ${c.label.padEnd(w)}  ${c.detail}`);
    if (c.fix && c.state !== 'ok') lines.push(`  ${' '.repeat(w)}  → ${c.fix}`);
  }
  const fails = r.checks.filter((c) => c.state === 'fail').length, warns = r.checks.filter((c) => c.state === 'warn').length;
  lines.push('', fails || warns
    ? `${[fails ? `${fails} ${fails === 1 ? 'problem' : 'problems'}` : '', warns ? `${warns} ${warns === 1 ? 'warning' : 'warnings'}` : ''].filter(Boolean).join(' and ')}. If a fix doesn't help, oberth report opens a bug report with this.`
    : 'Everything Oberth needs works.');
  return lines.join('\n');
}

export const doctorFailed = (r: DoctorReport): boolean => r.checks.some((c) => c.state === 'fail');

/** Personal details out of text bound for a public issue: the home path, the login name, emails and long hex strings. */
export function scrub(text: string, home: string, user: string): string {
  let s = text.split(home).join('~')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\b[0-9a-f]{32,}\b/gi, '<hex>');
  if (user.length > 2) s = s.replace(new RegExp(`\\b${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '<user>');
  return s;
}

/** GitHub refuses very long URLs; the issue's text stays under this. */
export const ISSUE_URL_MAX = 7500;

/**
 * A new issue on the bug-report form, filled with the version, the system and the report, plus as much of the log's end
 * as fits. The person reads it and submits it themselves on GitHub; nothing is sent from here.
 */
export function issueUrl(issues: string, r: DoctorReport, log: string[], home: string, user: string): string {
  const clean = (t: string) => scrub(t, home, user);
  const head = `${issues.replace(/\/$/, '')}/new?template=bug_report.yml&version=${encodeURIComponent(r.version)}&macos=${encodeURIComponent(`macOS ${r.macos}, Node ${r.node.replace(/^v/, '')}`)}&logs=`;
  const report = clean(formatReport(r));
  let lines = log.map((l) => clean(l).slice(0, 300));
  const build = () => head + encodeURIComponent(`oberth doctor:\n${report}${lines.length ? `\n\nThe end of service.log:\n${lines.join('\n')}` : ''}`);
  let url = build();
  while (url.length > ISSUE_URL_MAX && lines.length) { lines = lines.slice(Math.ceil(lines.length / 4)); url = build(); }
  return url;
}

// ---------- the real probes ----------

const run = (cmd: string, args: string[], timeout = 5000): Promise<{ ok: boolean; out: string; timedOut: boolean }> =>
  new Promise((done) => execFile(cmd, args, { timeout, encoding: 'utf8' }, (err, out) => done({ ok: !err, out: String(out ?? ''), timedOut: err?.killed === true })));

/** Whether the service answers. Only running out of time counts as slow; a refused connection or an error is down. */
export async function serviceState(port: number, timeout = 2000): Promise<ServiceState> {
  try { return (await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(timeout) })).ok ? 'up' : 'down'; }
  catch (e) { return (e as Error)?.name === 'TimeoutError' ? 'slow' : 'down'; }
}

/** Whether Claude Code has Oberth's MCP server. Only its own answer counts as missing, not running out of time. */
export async function mcpState(claude: string, timeout = 10_000): Promise<McpState> {
  const r = await run(claude, ['mcp', 'get', 'oberth'], timeout);
  return r.ok ? 'registered' : r.timedOut ? 'unknown' : 'missing';
}

export function onPath(cmd: string, pathEnv = process.env.PATH ?? ''): boolean {
  return pathEnv.split(':').some((d) => { try { return d !== '' && statSync(join(d, cmd)).isFile(); } catch { return false; } });
}

export function lastLines(file: string, n: number, bytes = 65_536): string[] {
  try {
    const size = statSync(file).size;
    const len = Math.min(bytes, size);
    const buf = Buffer.alloc(len);
    const fd = openSync(file, 'r');
    try { readSync(fd, buf, 0, len, size - len); } finally { closeSync(fd); }
    const lines = stripAnsi(buf.toString('utf8')).split('\n').filter((l) => l.trim());
    return (len < size ? lines.slice(1) : lines).slice(-n);
  } catch { return []; }
}

export interface RealProbeOpts {
  version?: string; repoDir: string; home: string; label: string; port: number; proxyPort: number;
  logDir: string; serviceLog: string; stateDir: string; configFile: string; configProblems: string[];
  brew?: boolean;
  /** the PATH to look for tools on (the service's own, which install.sh sets) */
  pathEnv?: string;
  /** the service itself is asking, so it is up */
  inService?: boolean;
}

export function realProbes(o: RealProbeOpts): Probes {
  const uid = process.getuid?.() ?? 501;
  const plist = join(o.home, 'Library/LaunchAgents', `${o.label}.plist`);
  const appDir = join(o.home, 'Applications/Oberth.app');
  return {
    version: o.version, brew: o.brew, repoDir: o.repoDir, home: o.home, label: o.label, port: o.port, proxyPort: o.proxyPort,
    logDir: o.logDir, serviceLog: o.serviceLog, stateDir: o.stateDir, configFile: o.configFile, configProblems: o.configProblems,
    nodeVersion: process.version,
    macos: async () => (await run('sw_vers', ['-productVersion'])).out.trim() || 'unknown',
    async agent() {
      if (!existsSync(plist)) return { plist: false, loaded: false, running: false };
      const [printed, node] = await Promise.all([run('launchctl', ['print', `gui/${uid}/${o.label}`]), run('plutil', ['-extract', 'ProgramArguments.0', 'raw', plist])]);
      const pid = Number(/^\s*pid = (\d+)/m.exec(printed.out)?.[1]) || undefined;
      return { plist: true, loaded: printed.ok, running: printed.ok && /^\s*state = running/m.test(printed.out), ...(pid ? { pid } : {}), ...(node.ok && node.out.trim() ? { node: node.out.trim() } : {}) };
    },
    async nodeVersionAt(bin) { const r = await run(bin, ['--version']); return r.ok ? r.out.trim() : null; },
    service: async () => (o.inService ? 'up' : serviceState(o.port)),
    async portHolder(port) {
      const r = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fc']);
      return /^c(.+)$/m.exec(r.out)?.[1] ?? null;
    },
    tokenMode() { try { return statSync(join(o.stateDir, 'token')).mode & 0o777; } catch { return null; } },
    async app() {
      if (!existsSync(appDir)) return { installed: false, running: false };
      const [v, running] = await Promise.all([run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(appDir, 'Contents/Info.plist')]), run('pgrep', ['-x', 'Oberth'])]);
      return { installed: true, running: running.ok, ...(v.ok && v.out.trim() ? { version: v.out.trim() } : {}) };
    },
    cli() { try { return readFileSync(join(o.home, '.local/bin/oberth'), 'utf8').includes('installed by Oberth'); } catch { return false; } },
    async mcp() {
      const claude = [o.pathEnv ?? process.env.PATH ?? '', join(o.home, '.local/bin')].join(':').split(':').map((d) => join(d, 'claude')).find((f) => { try { return statSync(f).isFile(); } catch { return false; } });
      if (!claude) return 'no-claude';
      return mcpState(claude);
    },
    has: (cmd) => onPath(cmd, o.pathEnv ?? process.env.PATH),
    logTail: (n) => lastLines(o.serviceLog, n),
  };
}
