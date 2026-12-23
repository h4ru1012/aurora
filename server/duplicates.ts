// 같은 파일 찾기: files with the very same contents, wherever they are and whatever they are called. Sizes are compared
// first, then the beginnings, and only what still looks alike is read in full.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { isHiddenName, kindOf } from './files.ts';
import type { Job } from './jobs.ts';

export interface SameFiles {
  size: number;
  files: { path: string; name: string; mtime: number; kind: string }[];
}
export interface DuplicateReport {
  at: number;
  /** Bytes that would come free if one of each stayed. */
  waste: number;
  groups: SameFiles[];
  /** There are more groups than are listed (the ones wasting the most are). */
  more: boolean;
}
let report: DuplicateReport | null = null;
export const lastDuplicates = () => report;

const MIN_SIZE = 64 * 1024;
const HEAD = 64 * 1024;
const MAX_GROUPS = 300;

interface F {
  rel: string;
  size: number;
  mtime: number;
}

function add<K>(m: Map<K, F[]>, k: K, f: F): void {
  const list = m.get(k);
  if (list) list.push(f);
  else m.set(k, [f]);
}

async function hash(rel: string, bytes: number | null, job: Job): Promise<string | null> {
  const h = crypto.createHash('sha256');
  try {
    const s = fs.createReadStream(path.join(config.filesRoot, rel), { ...(bytes ? { end: bytes - 1 } : {}), highWaterMark: 1024 * 1024, signal: job.stop.signal });
    for await (const b of s) {
      h.update(b as Buffer);
      if (!bytes) job.done += (b as Buffer).length;
    }
    return h.digest('hex');
  } catch (err) {
    if (job.stop.signal.aborted) throw err;
    return null; // gone or unreadable
  }
}

/** Splits groups further by some key; only what still has company stays. */
async function split(groups: F[][], key: (f: F) => Promise<string | null>): Promise<F[][]> {
  const out: F[][] = [];
  for (const g of groups) {
    const by = new Map<string, F[]>();
    for (const f of g) {
      const k = await key(f);
      if (k !== null) add(by, k, f);
    }
    out.push(...[...by.values()].filter((x) => x.length > 1));
  }
  return out;
}

export async function findDuplicates(job: Job): Promise<{ groups: number }> {
  const bySize = new Map<number, F[]>();
  const inodes = new Set<string>();
  const queue = [''];
  while (queue.length) {
    job.stop.signal.throwIfAborted();
    await Promise.all(
      queue.splice(-8).map(async (dir) => {
        for (const e of await fs.promises.readdir(path.join(config.filesRoot, dir), { withFileTypes: true }).catch(() => [])) {
          if (isHiddenName(e.name)) continue;
          const rel = dir ? `${dir}/${e.name}` : e.name;
          if (e.isDirectory()) queue.push(rel);
          if (!e.isFile()) continue;
          const st = await fs.promises.stat(path.join(config.filesRoot, rel), { bigint: true }).catch(() => null);
          if (!st || st.size < MIN_SIZE) continue;
          // Two names for one file on the disk take no extra room.
          const id = `${st.dev}:${st.ino}`;
          if (st.nlink > 1n && inodes.has(id)) continue;
          inodes.add(id);
          const size = Number(st.size);
          add(bySize, size, { rel, size, mtime: Number(st.mtimeMs) });
        }
      }),
    );
  }
  let groups = [...bySize.values()].filter((g) => g.length > 1);
  groups = await split(groups, (f) => hash(f.rel, HEAD, job));
  job.total = groups.reduce((n, g) => n + g.length * g[0].size, 0);
  groups = await split(groups, (f) => (f.size <= HEAD ? Promise.resolve('same') : hash(f.rel, null, job)));
  groups.sort((a, b) => b[0].size * (b.length - 1) - a[0].size * (a.length - 1));
  report = {
    at: Date.now(),
    waste: groups.reduce((n, g) => n + g[0].size * (g.length - 1), 0),
    more: groups.length > MAX_GROUPS,
    // The oldest first: most likely the original.
    groups: groups.slice(0, MAX_GROUPS).map((g) => ({
      size: g[0].size,
      files: g.sort((a, b) => a.mtime - b.mtime).map((f) => ({ path: f.rel, name: f.rel.split('/').pop()!, mtime: f.mtime, kind: kindOf(f.rel, false) })),
    })),
  };
  return { groups: groups.length };
}

/**
 * Checks what is about to be thrown away against the last report: every group keeps a file that is still there with the
 * same size and date. (The report may be old; what changed since isn't "the same" any more.)
 */
export function safeToTrash(paths: string[]): boolean {
  const gone = new Set(paths);
  const same = (g: SameFiles, f: SameFiles['files'][number]) => {
    const st = fs.statSync(path.join(config.filesRoot, f.path), { throwIfNoEntry: false });
    return !!st && st.size === g.size && Math.abs(st.mtimeMs - f.mtime) < 2;
  };
  const known = new Set<string>();
  for (const g of report?.groups ?? []) {
    const going = g.files.filter((f) => gone.has(f.path));
    if (!going.length) continue;
    if (!going.every((f) => same(g, f)) || !g.files.some((f) => !gone.has(f.path) && same(g, f))) return false;
    for (const f of going) known.add(f.path);
  }
  return paths.every((p) => known.has(p));
}
/** Tells of a file in the report whether it is still as it was then. */
export function unchanged(): (rel: string) => boolean {
  const was = new Map((report?.groups ?? []).flatMap((g) => g.files.map((f) => [f.path, { size: g.size, mtime: f.mtime }] as const)));
  return (rel) => {
    const f = was.get(rel);
    const st = fs.statSync(path.join(config.filesRoot, rel), { throwIfNoEntry: false });
    return !!f && !!st && st.size === f.size && Math.abs(st.mtimeMs - f.mtime) < 2;
  };
}
/** Taken out of the report once they are in the trash. */
export function forgetDuplicates(paths: string[]): void {
  if (!report) return;
  const gone = new Set(paths);
  const groups = report.groups.map((g) => ({ ...g, files: g.files.filter((f) => !gone.has(f.path)) })).filter((g) => g.files.length > 1);
  report = { ...report, groups, waste: groups.reduce((n, g) => n + g.size * (g.files.length - 1), 0) };
}
