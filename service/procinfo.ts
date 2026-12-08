import { execFile } from 'node:child_process';

/** Resident memory of a whole process group in bytes; undefined when ps fails or the group is gone. */
export function groupRss(pgid: number): Promise<number | undefined> {
  return new Promise((resolve) => {
    execFile('ps', ['-A', '-o', 'pgid=,rss='], { timeout: 2000 }, (err, out) => {
      if (err) return resolve(undefined);
      let kb = 0, seen = false;
      for (const line of out.split('\n')) {
        const [g, rss] = line.trim().split(/\s+/).map(Number);
        if (g === pgid) { kb += rss || 0; seen = true; }
      }
      resolve(seen ? kb * 1024 : undefined);
    });
  });
}

/** Resident memory of several process groups together, in bytes, from one ps call; undefined when ps fails or none is there. */
export function groupsRss(pgids: number[]): Promise<number | undefined> {
  const want = new Set(pgids);
  return new Promise((resolve) => {
    if (!want.size) return resolve(undefined);
    execFile('ps', ['-A', '-o', 'pgid=,rss='], { timeout: 2000 }, (err, out) => {
      if (err) return resolve(undefined);
      let kb = 0, seen = false;
      for (const line of out.split('\n')) {
        const [g, rss] = line.trim().split(/\s+/).map(Number);
        if (want.has(g)) { kb += rss || 0; seen = true; }
      }
      resolve(seen ? kb * 1024 : undefined);
    });
  });
}

export type GroupStats = { memory: number; cpu: number; processes: number };

/** Resident memory (bytes), CPU (percent of one core) and process count of each process group, from one ps call; an empty map when ps fails. */
export function groupsStats(pgids: number[]): Promise<Map<number, GroupStats>> {
  const want = new Set(pgids);
  return new Promise((resolve) => {
    const out = new Map<number, GroupStats>();
    if (!want.size) return resolve(out);
    execFile('ps', ['-A', '-o', 'pgid=,rss=,%cpu='], { timeout: 2000 }, (err, text) => {
      if (err) return resolve(out);
      for (const line of text.split('\n')) {
        const [g, rss, cpu] = line.trim().split(/\s+/).map(Number);
        if (!want.has(g)) continue;
        const s = out.get(g) ?? { memory: 0, cpu: 0, processes: 0 };
        s.memory += (rss || 0) * 1024; s.cpu += cpu || 0; s.processes += 1;
        out.set(g, s);
      }
      resolve(out);
    });
  });
}
