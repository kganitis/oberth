// Git worktrees of listed projects (docs/architecture.md, "Worktrees"): a worktree of a project, as a Claude worktree
// session makes, runs on its own, with its own log and address, and shows in its project's drawer, never as a row.
// Found with `git worktree list`, which only reads; the folders themselves are never written to.
import { execFile } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describeWorktree } from './discover.ts';
import { hostOf } from './proxy.ts';
import type { Project } from './types.ts';

export interface WorktreeEntry { path: string; branch?: string; bare: boolean; prunable: boolean }

/** `git worktree list --porcelain`: blocks of lines, one per worktree, the main checkout first. */
export function parseWorktrees(text: string): WorktreeEntry[] {
  const out: WorktreeEntry[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const path = lines.find((l) => l.startsWith('worktree '))?.slice(9);
    if (!path) continue;
    const branch = lines.find((l) => l.startsWith('branch '))?.slice(7).replace(/^refs\/heads\//, '');
    out.push({ path, ...(branch ? { branch } : {}), bare: lines.includes('bare'), prunable: lines.some((l) => l === 'prunable' || l.startsWith('prunable ')) });
  }
  return out;
}

/** A DNS label and a file name at once: lower case, a-z 0-9 and -, at most 40. */
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'worktree';
const realOr = (p: string): string => { try { return realpathSync(p); } catch { return p; } };
const isDir = (p: string): boolean => { try { return statSync(p).isDirectory(); } catch { return false; } };

/**
 * The worktrees of one project that Oberth can run: not the main checkout, not one gone from disk, and not one that is
 * listed as a project of its own (a worktree beside the others in a root). Each gets the id <project>~<folder>, the
 * address <folder>.<project's name>, and the name "<project> (<branch>)".
 */
export function worktreeProjects(parent: Project, entries: WorktreeEntry[], listed: Set<string>): Project[] {
  const mainReal = realOr(parent.dir);
  const taken = new Set<string>();
  const out: Project[] = [];
  for (const e of entries) {
    if (e.bare || e.prunable || !existsSync(e.path)) continue;
    const real = realOr(e.path);
    if (real === mainReal || listed.has(real)) continue;
    const d = describeWorktree(e.path, parent.dir);
    if (!d || d.starter.type === 'none') continue; // nothing to launch: no reason to list it
    let s = slug(basename(e.path));
    for (let i = 2; taken.has(s); i++) s = `${slug(basename(e.path))}-${i}`;
    taken.add(s);
    out.push({
      ...d, id: `${parent.id}~${s}`, relPath: `${parent.relPath}~${s}`, dir: e.path,
      name: `${parent.name} (${e.branch ?? basename(e.path)})`,
      host: `${s}.${parent.host ?? hostOf(parent.relPath)}`,
      worktreeOf: parent.id, ...(e.branch ? { branch: e.branch } : {}),
    });
  }
  return out;
}

export interface WorktreesOptions {
  /** `git worktree list --porcelain` in a folder; undefined when git fails */
  list?: (dir: string) => Promise<string | undefined>;
  /** how old the last look may be before the next request looks again */
  maxAgeMs?: number;
  now?: () => number;
}

const gitList = (pathEnv: string) => (dir: string) => new Promise<string | undefined>((resolve) => {
  execFile('git', ['--no-optional-locks', 'worktree', 'list', '--porcelain'], { cwd: dir, env: { PATH: pathEnv }, timeout: 5000 }, (err, out) => resolve(err ? undefined : out));
});

/**
 * Every listed project's runnable worktrees, from the last look. A look runs in the background when the last is older
 * than maxAgeMs, so a request never waits on git; the first answers come one look later. Only a project whose own
 * folder holds its repository (.git is a folder) is asked: a worktree's own .git is a file, and a project inside a
 * bigger repository would list that repository's worktrees.
 */
export class Worktrees {
  private found: Project[] = [];
  private at = 0;
  private looking?: Promise<void>;
  private list: (dir: string) => Promise<string | undefined>;
  private maxAgeMs: number;
  private now: () => number;

  constructor(o: WorktreesOptions & { pathEnv?: string } = {}) {
    this.list = o.list ?? gitList(o.pathEnv ?? process.env.PATH ?? '/usr/bin:/bin');
    this.maxAgeMs = o.maxAgeMs ?? 30_000;
    this.now = o.now ?? Date.now;
  }

  /** The worktrees of these projects as last seen, starting a new look when that is stale. */
  of(projects: Project[]): Project[] {
    if (this.now() - this.at > this.maxAgeMs) void this.refresh(projects);
    const ids = new Set(projects.map((p) => p.id));
    return this.found.filter((w) => ids.has(w.worktreeOf!));
  }

  refresh(projects: Project[]): Promise<void> {
    if (this.looking) return this.looking;
    this.at = this.now();
    const listed = new Set(projects.map((p) => realOr(p.dir)));
    this.looking = (async () => {
      const lists = await Promise.all(projects.filter((p) => !p.worktreeOf && isDir(join(p.dir, '.git'))).map(async (p) => {
        const text = await this.list(p.dir).catch(() => undefined);
        return text ? worktreeProjects(p, parseWorktrees(text), listed) : [];
      }));
      this.found = lists.flat();
    })().finally(() => { this.looking = undefined; });
    return this.looking;
  }
}
