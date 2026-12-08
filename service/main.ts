// The only place real dependencies are wired: config.json decides the roots, the assistant, the editor, the browser
// and which modules run; everything below hands those to the parts that need them. Tests build the same createApp()
// with fakes (tests/server.test.ts). When config.json changes, reload() takes up what can change while running.
import { readFileSync, realpathSync } from 'node:fs';
import { createServer as netServer } from 'node:net';
import { join } from 'node:path';
import { loadAbout } from './about.ts';
import { ActivityLog } from './activity.ts';
import { Agenda, type AgendaSources } from './agenda.ts';
import { assistantOf } from './assistant.ts';
import { ensureToken } from './auth.ts';
import { readBackupStatus } from './backupstatus.ts';
import { baseEnv } from './commands.ts';
import { applyConfig, basePath, config, loadConfig, REPO_DIR, resolveNodeBin, serviceLogPath, watchConfig, writeProjectSettings, forgetInConfig } from './config.ts';
import { discoverProjects } from './discover.ts';
import { EDITORS, editorOf } from './editors.ts';
import { makeEffects } from './effects.ts';
import { branchCommits, gitFacts, reflogStamp } from './gitinfo.ts';
import { LiveChecker } from './livecheck.ts';
import { Logbook } from './logbook.ts';
import { nodeVersionOf } from './preflight.ts';
import { dockerProbe, systemDocker } from './docker.ts';
import { loadIdeas } from './ideas.ts';
import { openable, Outside, type OutsideProject } from './outside.ts';
import { reviewItem, reviewSeen } from './review.ts';
import { lastWeekStart } from './week.ts';
import type { AgendaItem } from './agenda.ts';
import { liveUrl as liveUrlOf, repoUrl } from './live.ts';
import { pypiVersion, pyprojectName, visibilityOf } from './facts.ts';
import { listListeners } from './ports.ts';
import { Recall } from './recall.ts';
import { backgroundLastActive } from './claudesessions.ts';
import { SearchIndex, sqliteAvailable } from './searchindex.ts';
import { Runner } from './runner.ts';
import { ScriptRunner } from './scripts.ts';
import { createApp } from './server.ts';
import { diagnose, lastLines as serviceLogTail, realProbes } from './doctor.ts';
import { homedir } from 'node:os';

/** Oberth's own version, from its package.json, for the sidebar; undefined if it can't be read. */
const ownPackage = (): { version?: string; bugs?: { url?: string } } => { try { return JSON.parse(readFileSync(join(REPO_DIR, 'package.json'), 'utf8')); } catch { return {}; } };
const ownVersion = (): string | undefined => ownPackage().version;
import { createProxy } from './proxy.ts';

const root = REPO_DIR;
const on = config.modules;
const defaults = config.projects;
const assistant = assistantOf(config.assistant);
// what effects and the pages read: the same objects throughout, changed in place by settle()
const fx = { browser: config.browser, editor: editorOf(config.editor), assistant };
const ui = { editor: { id: fx.editor.id, label: fx.editor.label }, browser: config.browser, modules: { ...on }, problems: [] as string[], mcp: config.mcp as string };
let restart: string[] = [];
/** why the latest config.json couldn't be taken up, while that lasts */
let unreadable: string | undefined;
/** whether a config.json was ever taken up (or none was there, which means the defaults on purpose) */
let hadGood = !config.unreadable;
/** The editor, browser and problems from config as it is now. */
function settle() {
  const editor = editorOf(config.editor);
  fx.browser = config.browser; fx.editor = editor;
  ui.editor = { id: editor.id, label: editor.label }; ui.browser = config.browser; ui.mcp = config.mcp;
  ui.problems = [
    ...(unreadable ? [`${unreadable.replace(/; using the defaults$/, '')}; ${hadGood ? 'still running with the last good settings' : 'using the defaults'}`] : config.problems),
    ...(EDITORS.some((e) => e.id === config.editor) ? [] : [`editor: "${config.editor}" isn't one of ${EDITORS.map((e) => e.id).join(', ')}; using ${editor.label}`]),
    ...(restart.length ? [`${restart.join(', ')} changed; that takes effect when Oberth restarts`] : []),
  ];
}
settle();
for (const p of ui.problems) console.error(`config: ${p}`);
/** config.json was written (by hand, an agent or the drawer): take up what can change while running. */
function reload() {
  const r = applyConfig(config, loadConfig());
  unreadable = r.error;
  if (!r.error) { restart = r.restart; hadGood = true; }
  settle();
  console.log(`config.json reloaded${ui.problems.length ? `: ${ui.problems.join('; ')}` : ''}`);
}

const projects = () => discoverProjects(config.roots, defaults, config.exclude);
const realOr = (p: string) => { try { return realpathSync(p); } catch { return p; } };
// Oberth's folder is listed when it lies in a root; when it doesn't (cloned elsewhere), what was done on it is still
// worth finding and keeping, under this stand-in (config.json "self")
const self = { id: 'oberth', name: 'Oberth', dir: root };
const withSelf = <T extends { dir: string },>(list: T[], me: T): T[] =>
  (config.self && !list.some((p) => realOr(p.dir) === realOr(root)) ? [...list, me] : list);

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = netServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number };
    s.close(() => resolve(port));
  });
  s.on('error', reject);
});

const pathEnv = basePath(resolveNodeBin());
let app: ReturnType<typeof createApp>;
const activity = new ActivityLog(config.stateDir);
// CI=1 keeps test runners (vitest, jest) in run-once mode and tools from prompting
const scripts = new ScriptRunner({ logDir: config.logDir, stateDir: config.stateDir, env: { ...baseEnv(pathEnv), CI: '1' }, onFinish: (id, name, r) => app.onScript(id, name, r) });
// released work seen from outside (outside.ts): only projects marked Released, and of those the public GitHub repo,
// the published PyPI package and the live site
const outside = on.outside ? new Outside({
  stateDir: config.stateDir,
  projects: async (): Promise<OutsideProject[]> => {
    const about = loadAbout(config.stateDir);
    const released = projects().filter((p) => about[p.id]?.released);
    return Promise.all(released.map(async (p) => {
      const repo = await repoUrl(p.dir);
      const github = repo?.startsWith('https://github.com/') ? repo : undefined;
      const pub = github && (await visibilityOf(github)) === 'public';
      const pkg = pyprojectName(p.dir);
      const published = pkg && (await pypiVersion(p.dir));
      const site = await liveUrlOf(p, defaults);
      return { id: p.id, name: p.name, ...(pub ? { repo: github!.replace('https://github.com/', '') } : {}), ...(published ? { pypi: pkg } : {}), ...(site ? { liveUrl: site } : {}) };
    }));
  },
}) : undefined;
const sessions = assistant.sessions;
// what was said in sessions and the projects' docs, indexed in the background for search; a cache, rebuilt if deleted
const searchIndex = on.recall ? SearchIndex.open(join(config.stateDir, 'search.db'), {
  ...(sessions?.transcriptsRoot ? { transcriptsRoot: sessions.transcriptsRoot } : {}),
  docRoots: () => withSelf<{ dir: string }>(projects(), self).map((p) => p.dir),
  log: (m) => console.error(m),
}) : undefined;
searchIndex?.start();
let reviewNow: AgendaItem | undefined;
const sources: AgendaSources = {
  git: gitFacts,
  ...(sessions ? {
    sessions: () => sessions.scan(), liveSessions: sessions.live, pending: (s) => sessions.pending(s),
    ...(sessions.activity ? { activity: sessions.activity, lastActive: (cwd: string, sessionId: string, id?: string) => backgroundLastActive(cwd, sessionId, id, sessions.transcriptsRoot), canAttach: !!assistant.openBackground } : {}),
  } : {}),
  // an index that should be there but couldn't open, or whose last pass failed; none at all on a Node without node:sqlite
  ...(on.recall && sqliteAvailable() ? { searchIndex: () => !!searchIndex?.healthy() } : {}),
  ...(on.backup ? { backup: () => readBackupStatus(config.backup.log) } : {}),
  ...(outside ? { outside: () => outside.items(), outsideError: () => outside.githubError() } : {}),
  ...(on.logbook ? { review: () => (reviewNow && !reviewSeen(config.stateDir, reviewNow.fingerprint) ? reviewNow : undefined) } : {}),
  // servers that stopped answering their address (Runner.watch); runner is made below, before anything asks
  stalled: () => withSelf<{ id: string; dir: string }>(projects(), self).flatMap((p) => { const st = runner.state(p.id); return st.status === 'running' && st.notRespondingSince ? [{ projectId: p.id, since: st.notRespondingSince }] : []; }),
};
const runner = new Runner({ logDir: config.logDir, onReady: (id, url) => app.onReady(id, url), onStatus: (id, st, from) => app.onStatus(id, st, from) });
let proxyUp = false;
app = createApp({
  projects,
  runner,
  scripts,
  effects: makeEffects(fx),
  assistant,
  token: ensureToken(config.stateDir),
  stateDir: config.stateDir,
  // icons for projects without a favicon of their own, by project id: <state dir>/icons/<id>.svg
  iconsDir: join(config.stateDir, 'icons'),
  dashboardDir: join(root, 'dashboard'),
  defaults,
  saveProjectConfig: (id, patch) => { writeProjectSettings(config.file, id, patch); reload(); },
  forgetInConfig: (id, folder) => { forgetInConfig(config.file, id, folder); reload(); },
  listeners: listListeners,
  pathEnv,
  dockerRunning: dockerProbe(() => systemDocker.info(baseEnv(pathEnv))),
  node: nodeVersionOf(pathEnv),
  roots: config.roots, exclude: config.exclude, ...(config.self ? { self } : {}),
  port: config.port,
  ui,
  proxyUp: () => proxyUp, proxyPort: config.proxyPort,
  ...(outside ? { outside: { facts: (id: string) => outside.facts(id), openable: (url: string) => openable(url, outside.projects()) } } : {}),
  freePort,
  activity,
  backupLog: config.backup.log,
  ...(on.backup ? { backupStatus: () => readBackupStatus(config.backup.log) } : {}),
  version: ownVersion(),
  configFile: config.file,
  doctor: (facts) => diagnose(realProbes({
    version: ownVersion(), repoDir: REPO_DIR, home: homedir(), brew: process.env.OBERTH_BREW === '1', label: process.env.OBERTH_BREW === '1' ? 'homebrew.mxcl.oberth' : process.env.OBERTH_LABEL ?? 'local.oberth', port: config.port, proxyPort: config.proxyPort,
    logDir: config.logDir, serviceLog: serviceLogPath(config.logDir), stateDir: config.stateDir, configFile: config.file, configProblems: ui.problems, pathEnv, inService: true,
  }), facts),
  ...(ownPackage().bugs?.url ? { issues: ownPackage().bugs!.url } : {}),
  serviceLog: (n) => serviceLogTail(serviceLogPath(config.logDir), n),
  live: new LiveChecker(),
  ...(on.recall ? {
    recall: new Recall({
      projects: () => withSelf<{ id: string; name: string; dir: string }>(projects(), self),
      ...(sessions ? { sessions: () => sessions.scan(true).sessions, transcriptsRoot: sessions.transcriptsRoot } : {}),
      about: () => loadAbout(config.stateDir),
      ideas: () => (on.ideas ? loadIdeas(config.stateDir) : []),
      ...(searchIndex ? { index: searchIndex } : {}),
    }),
  } : {}),
  ...(on.agenda ? { agenda: new Agenda({ stateDir: config.stateDir, roots: config.roots.map((r) => realOr(r.path)), sources }) } : {}),
});

watchConfig(config.file, reload, { log: (m) => console.error(m) });

app.server.listen(config.port, '127.0.0.1', () => console.log(`oberth on http://127.0.0.1:${config.port}/`));

// stable addresses: http://<name>.localhost:<proxyPort> for every project, on 127.0.0.1 only (proxy.ts)
if (on.proxy) {
  const proxy = createProxy({
    port: config.proxyPort, table: () => app.proxyTable(), target: (id) => app.proxyTarget(id), nameOf: (id) => app.nameOf(id),
    dashboard: `http://127.0.0.1:${config.port}/`,
  });
  proxy.on('error', (err: NodeJS.ErrnoException) => {
    proxyUp = false;
    console.error(`stable addresses are off: port ${config.proxyPort} ${err.code === 'EADDRINUSE' ? 'is taken' : `failed (${err.message})`}`);
  });
  proxy.listen(config.proxyPort, '127.0.0.1', () => { proxyUp = true; console.log(`stable addresses on http://<name>.localhost:${config.proxyPort}/`); });
}

if (on.logbook) {
  const logbook = new Logbook({
    stateDir: config.stateDir, log: activity,
    projects: () => withSelf<{ id: string; dir: string }>(projects(), self),
    ...(sessions ? { sessions: () => sessions.scan(true).sessions, transcriptsRoot: sessions.transcriptsRoot } : {}),
    commits: branchCommits, stamp: reflogStamp,
  });
  const record = () => logbook.tick().catch((err) => console.error('logbook:', err));
  setTimeout(record, 10_000);
  setInterval(record, 60_000);
  // last week's review for the Agenda, worked out again every 10 minutes (it reads a week of the Logbook and runs git)
  const refreshReview = () => app.reviewFor(lastWeekStart(Date.now())).then((r) => { reviewNow = reviewItem(r); }, (err) => console.error('review:', err));
  setTimeout(refreshReview, 15_000);
  setInterval(refreshReview, 10 * 60_000);
}
if (outside) {
  // the outside-world checks decide for themselves what is due (GitHub every 30 min, sites every 10, PyPI daily)
  setTimeout(() => void outside.tick(), 20_000);
  setInterval(() => void outside.tick(), 5 * 60_000);
}

const shutdown = async () => { await Promise.all([runner.stopAll(), scripts.stopAll()]); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
// A bug in one project's handling must not take the service (and every tracked server) down.
process.on('uncaughtException', (e) => console.error('uncaught:', e));
process.on('unhandledRejection', (e) => console.error('unhandled rejection:', e));
