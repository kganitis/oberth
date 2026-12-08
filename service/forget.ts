import { readdirSync, readFileSync, rmSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadAbout } from './about.ts';
import { loadAgendaState } from './agenda.ts';
import { loadIdeas, type Idea } from './ideas.ts';
import { loadSettings, saveSettings } from './settings.ts';

/**
 * Forget a project: what Oberth itself keeps about it, everywhere in its state folder and logs, so it is as if the
 * project was never listed. The project's own folder is never touched. The caller also stops it, cancels its scripts,
 * drops its activity (ActivityLog.forget) and leaves its folder out in config.json (forgetInConfig).
 */

/** What Forget would remove from the state files, for the dashboard's warning. */
export interface ForgetPlan { about: boolean; asks: number; ideas: number; logs: number; pinnedOrHidden: boolean }

const ideasOf = (all: Idea[], id: string): Idea[] => all.filter((i) => i.projectId === id || (!i.projectId && i.started?.projectId === id));

// the Agenda's put-off items that name the project (agenda.ts and outside.ts make these keys), and its asks'
const laterOf = (key: string, id: string, askIds: Set<string>): boolean =>
  key.startsWith(`git:${id}:`) || key.startsWith(`run:${id}:`) || key === `outside:site:${id}` || key === `outside:growth:${id}` || (key.startsWith('ask:') && askIds.has(key.slice(4)));

/** The project's own logs: its dev server's, the run before, and each script's. */
function logsOf(logDir: string, id: string): string[] {
  try { return readdirSync(logDir).filter((f) => f === `${id}.log` || f === `${id}.prev.log` || (f.startsWith(`${id}.script.`) && f.endsWith('.log'))); } catch { return []; }
}

export function forgetPlan(stateDir: string, logDir: string, id: string): ForgetPlan {
  const s = loadSettings(stateDir);
  return {
    about: !!loadAbout(stateDir)[id],
    asks: loadAgendaState(stateDir).asks.filter((a) => a.projectId === id).length,
    ideas: ideasOf(loadIdeas(stateDir), id).length,
    logs: logsOf(logDir, id).length,
    pinnedOrHidden: s.hidden.includes(id) || s.pinned.includes(id),
  };
}

/** Rewrites a JSON file whole and renames it into place; a file that isn't there stays absent. */
function rewrite(path: string, change: (v: any) => any): void {
  if (!existsSync(path)) return;
  let v: any;
  try { v = JSON.parse(readFileSync(path, 'utf8')); } catch { return; } // unreadable: leave it as it is
  writeFileSync(`${path}.tmp`, JSON.stringify(change(v), null, 2) + '\n');
  renameSync(`${path}.tmp`, path);
}

export function forgetState(stateDir: string, logDir: string, id: string): void {
  rewrite(join(stateDir, 'about.json'), (all) => { delete all[id]; return all; });
  const asks = new Set(loadAgendaState(stateDir).asks.filter((a) => a.projectId === id).map((a) => a.id));
  rewrite(join(stateDir, 'agenda.json'), (a) => ({
    ...a,
    asks: (Array.isArray(a.asks) ? a.asks : []).filter((x: any) => x?.projectId !== id),
    later: Object.fromEntries(Object.entries(a.later ?? {}).filter(([k]) => !laterOf(k, id, asks))),
  }));
  const gone = new Set(ideasOf(loadIdeas(stateDir), id).map((i) => i.id));
  rewrite(join(stateDir, 'ideas.json'), (f) => ({ ...f, ideas: (Array.isArray(f.ideas) ? f.ideas : []).filter((i: any) => !gone.has(i?.id)) }));
  const s = loadSettings(stateDir);
  if (s.hidden.includes(id) || s.pinned.includes(id) || id in s.lastLaunched) {
    delete s.lastLaunched[id];
    saveSettings(stateDir, { ...s, hidden: s.hidden.filter((h) => h !== id), pinned: s.pinned.filter((h) => h !== id) });
  }
  rewrite(join(stateDir, 'activity.imported.json'), (all) => (Array.isArray(all) ? all.filter((e: any) => e?.id !== id) : all));
  for (const f of logsOf(logDir, id)) rmSync(join(logDir, f), { force: true });
}
