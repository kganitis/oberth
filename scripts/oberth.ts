// oberth: Oberth from a terminal or any agent session. Talks to the running service on 127.0.0.1:7777.
// scripts/install.sh puts `oberth` on your PATH; `node <checkout>/scripts/oberth.ts` is the same.
//   oberth list
//   oberth show   [id|path]
//   oberth check  [id|path]
//   oberth about  [id|path] [--description D] [--status S|none] [--next N] [--released WHERE | --not-released]
//   oberth settings [id|path] [--name N] [--live-url URL] [--open-port | --no-open-port]
//   oberth ask "what the owner must do" [--detail D] [--project id|path]
//   oberth asks   [id|path]
//   oberth done   <ask id>
//   oberth agenda
//   oberth search "some words" [--project id|path] [--kind code|docs|notes|ideas|sessions]
//   oberth idea   "title" [--note N] [--project id|path|oberth | --here]
//   oberth idea   <idea id> --note N
//   oberth ideas  [--project id|path | --here]
//   oberth recap  [id|path]
//   oberth launch [id|path] [--open]
//   oberth stop   [id|path]
//   oberth output [id|path] [--lines N] [--previous]   (log is an older name for it)
//   oberth forget <id|path> [--yes]   removes a project from Oberth for good; says what goes and asks first (the folder stays)
//   oberth setup                 installs the rest after brew install (or reinstalls from a clone, as scripts/install.sh)
//   oberth doctor                checks Oberth itself: the service, Node, config.json, the menu bar app, the Claude sources
//   oberth report [--print]      opens a GitHub bug report filled in from doctor, for you to read and submit
// A path (or no argument: the current folder) is resolved to the project that contains it.
//   oberth --version
// Claude sessions get the same as tools from the MCP server, scripts/mcp.ts.
import { execFile, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { doctorFailed } from '../service/doctor.ts';
import * as ops from './client.ts';

const ctx: ops.Ctx = { api: ops.httpApi(), cwd: process.cwd(), sessionId: process.env.CLAUDE_CODE_HOST_SESSION_ID, source: 'cli' };

function fail(msg: string, code = 2): never { console.error(msg); process.exit(code); }

const BOOLEAN = ['not-released', 'open', 'here', 'open-port', 'no-open-port', 'previous', 'print', 'yes'];
function flags(args: string[], allowed: string[]): { pos: string[]; opts: Record<string, string | true> } {
  const pos: string[] = [];
  const opts: Record<string, string | true> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const key = a.slice(2);
    if (!allowed.includes(key)) fail(`Unknown option: --${key}`);
    if (BOOLEAN.includes(key)) { opts[key] = true; continue; }
    if (i + 1 >= args.length) fail(`--${key} needs a value`);
    opts[key] = args[++i];
  }
  return { pos, opts };
}
const str = (v: string | true | undefined) => (typeof v === 'string' ? v : undefined);

async function run(cmd: string | undefined, rest: string[]): Promise<string | undefined> {
  switch (cmd) {
    case 'list': return ops.list(ctx);
    case 'show': return ops.show(ctx, rest[0]);
    case 'check': {
      const r = await ops.check(ctx, rest[0], (line) => console.log(line));
      if (!r.ok) process.exit(1);
      return;
    }
    case 'about': {
      const { pos, opts } = flags(rest, ['description', 'next', 'notes', 'status', 'released', 'not-released']);
      if (!Object.keys(opts).length) return ops.show(ctx, pos[0]);
      return ops.setAbout(ctx, pos[0], {
        description: str(opts.description), notes: str(opts.next ?? opts.notes), status: str(opts.status),
        released: opts['not-released'] ? false : str(opts.released),
      });
    }
    case 'settings': {
      const { pos, opts } = flags(rest, ['name', 'live-url', 'open-port', 'no-open-port']);
      if (opts['open-port'] && opts['no-open-port']) fail('--open-port and --no-open-port together: pick one');
      if (!Object.keys(opts).length) return ops.settings(ctx, pos[0]);
      return ops.setSettings(ctx, pos[0], {
        name: str(opts.name), liveUrl: str(opts['live-url']),
        openPort: opts['open-port'] ? true : opts['no-open-port'] ? false : undefined,
      });
    }
    case 'ask': {
      const { pos, opts } = flags(rest, ['detail', 'project']);
      if (pos.length !== 1) fail('Usage: oberth ask "what the owner must do" [--detail D] [--project id|path]');
      return ops.ask(ctx, pos[0], str(opts.detail), str(opts.project));
    }
    case 'asks': return ops.asks(ctx, rest[0]);
    case 'done':
      if (!rest[0]) fail('Usage: oberth done <ask id>');
      return ops.done(ctx, rest[0]);
    case 'agenda': return ops.agenda(ctx);
    case 'search': {
      const { pos, opts } = flags(rest, ['project', 'kind']);
      if (pos.length !== 1) fail('Usage: oberth search "some words" [--project id|path] [--kind code|docs|notes|ideas|sessions]');
      return ops.search(ctx, pos[0], { project: str(opts.project), kind: str(opts.kind) });
    }
    case 'idea': {
      const { pos, opts } = flags(rest, ['note', 'project', 'here']);
      if (pos.length !== 1) fail('Usage: oberth idea "title" [--note N] [--project id|path|oberth | --here], or oberth idea <idea id> --note N');
      if (ops.isIdeaId(pos[0]) && str(opts.note) && !opts.project && !opts.here) return ops.ideaNote(ctx, pos[0], str(opts.note)!);
      return ops.idea(ctx, pos[0], { note: str(opts.note), project: opts.here ? 'here' : str(opts.project) });
    }
    case 'ideas': {
      const { opts } = flags(rest, ['project', 'here']);
      return ops.ideas(ctx, opts.here ? 'here' : str(opts.project));
    }
    case 'recap': return ops.recap(ctx, rest[0]);
    case 'launch': {
      const { pos, opts } = flags(rest, ['open']);
      return ops.launch(ctx, pos[0], { open: opts.open === true });
    }
    case 'stop': return ops.stop(ctx, rest[0]);
    case 'output':
    case 'log': { // log: its name until 2026-11-13, kept so old habits and notes still work
      const { pos, opts } = flags(rest, ['lines', 'previous']);
      return ops.output(ctx, pos[0], opts.lines ? Number(opts.lines) : undefined, opts.previous === true);
    }
    case 'forget': {
      const { pos, opts } = flags(rest, ['yes']);
      // never the current folder by default: what to forget is always named
      if (!pos[0]) fail('Name the project to forget: oberth forget <id|path>');
      const { p, warning } = await ops.forgetCheck(ctx, pos[0]);
      console.log(warning);
      if (opts.yes !== true) {
        if (!process.stdin.isTTY) fail(`\nNothing was removed. To forget ${p.name}, run: oberth forget ${p.id} --yes`, 1);
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        // Ctrl+D or Ctrl+C keeps it too
        const answer = await rl.question(`\nType ${p.id} to forget it, or press Enter to keep it: `).catch(() => '');
        rl.close();
        if (answer.trim() !== p.id) return 'Nothing was removed.';
      }
      return ops.forget(ctx, p.id);
    }
    case 'setup': {
      // a Homebrew install: the menu bar app, the MCP registration and brew services; a clone: the same as install.sh
      const child = spawn('bash', [new URL('./install.sh', import.meta.url).pathname, ...(ops.BREW ? ['--brew'] : [])], { stdio: 'inherit' });
      const code = await new Promise<number>((done) => child.on('exit', (c) => done(c ?? 1)));
      if (code) process.exit(code);
      return;
    }
    case 'doctor': {
      const r = await ops.doctor(ctx);
      console.log(r.local ? `${r.text}\n\n(The service didn't answer, so this was checked from here.)` : r.text);
      if (doctorFailed(r.report)) process.exit(1);
      return;
    }
    case 'report': {
      const { opts } = flags(rest, ['print']);
      const r = await ops.doctor(ctx);
      if (!r.issueUrl) fail("This copy of Oberth has no address for bug reports (package.json's bugs.url).");
      if (opts.print) return r.issueUrl;
      await new Promise<void>((done) => execFile('open', [r.issueUrl!], () => done()));
      return `Opened a bug report on GitHub, filled in with what oberth doctor found and the end of the service log, with your home folder, user name and emails taken out. Read it, say what happened, and submit it. Nothing was sent.\n${r.issueUrl}`;
    }
    case '--version': case 'version':
      return `oberth ${JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version}`;
    default: {
      const lines = readFileSync(new URL(import.meta.url), 'utf8').split('\n');
      const usage = lines.slice(0, lines.findIndex((l) => !l.startsWith('//'))).map((l) => l.slice(3)).join('\n');
      console.log(usage);
      process.exit(cmd ? 2 : 0);
    }
  }
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  const text = await run(cmd, rest);
  if (text) console.log(text);
} catch (e) {
  if (e instanceof ops.OberthError) fail(e.message, e.code);
  throw e;
}
