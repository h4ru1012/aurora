// 저장 공간 page: which disk the files are on, and what fills it (folders, biggest files, kinds).
// One walk over the whole tree is kept in memory and refreshed in the background, so opening the
// page never waits on the disk after the first time.
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { currentUser, requireUser } from './auth.ts';
import { config } from './config.ts';
import type { User } from './db.ts';
import { allowedRoots, canAccess, cleanRel, isHiddenName, kindOf, PathError } from './files.ts';
import { filesVersionNow } from './limits.ts';
import { fail } from './util.ts';

interface DirInfo {
  /** Bytes in this folder and everything under it. */
  size: number;
  /** Files in this folder and everything under it. */
  files: number;
  /** Bytes of the files sitting directly in this folder. */
  loose: number;
  subdirs: string[];
}

interface BigFile {
  path: string;
  size: number;
  mtime: number;
}

export interface Scan {
  dirs: Map<string, DirInfo>;
  largest: BigFile[];
  byKind: Record<string, number>;
  files: number;
  /** The walk stopped early (a very large tree): sizes are lower than the truth. */
  partial: boolean;
  at: number;
  ms: number;
  version: number;
}

const KEEP_LARGEST = 1000;
const ENTRY_BUDGET = 2_000_000;

const kindBucket = (name: string) => {
  const k = kindOf(name, false);
  return k === 'image' || k === 'video' || k === 'audio' || k === 'archive' ? k : k === 'doc' || k === 'pdf' || k === 'text' ? 'doc' : 'other';
};

/** Walks the whole files root once. Exported for tests. */
export async function scanTree(root = config.filesRoot): Promise<Scan> {
  const started = Date.now();
  const version = filesVersionNow();
  const dirs = new Map<string, DirInfo>();
  const byKind: Record<string, number> = {};
  let largest: BigFile[] = [];
  let minKept = 0;
  let files = 0;
  let budget = ENTRY_BUDGET;

  const keep = (f: BigFile) => {
    if (largest.length >= KEEP_LARGEST && f.size <= minKept) return;
    largest.push(f);
    if (largest.length >= KEEP_LARGEST * 2) {
      largest.sort((a, b) => b.size - a.size);
      largest = largest.slice(0, KEEP_LARGEST);
      minKept = largest[largest.length - 1].size;
    }
  };

  const walk = async (rel: string, depth: number): Promise<DirInfo> => {
    const info: DirInfo = { size: 0, files: 0, loose: 0, subdirs: [] };
    dirs.set(rel, info);
    if (depth > 40) return info;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(path.join(root, rel), { withFileTypes: true });
    } catch {
      return info;
    }
    for (const e of entries) {
      if (budget-- <= 0) break;
      if (isHiddenName(e.name)) continue;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        const sub = await walk(childRel, depth + 1);
        info.subdirs.push(e.name);
        info.size += sub.size;
        info.files += sub.files;
      } else if (e.isFile()) {
        try {
          const st = await fs.promises.stat(path.join(root, childRel));
          info.size += st.size;
          info.loose += st.size;
          info.files++;
          files++;
          const k = kindBucket(e.name);
          byKind[k] = (byKind[k] ?? 0) + st.size;
          keep({ path: childRel, size: st.size, mtime: st.mtimeMs });
        } catch {
          // vanished while walking
        }
      }
    }
    return info;
  };

  await walk('', 0);
  largest.sort((a, b) => b.size - a.size);
  return { dirs, largest: largest.slice(0, KEEP_LARGEST), byKind, files, partial: budget <= 0, at: Date.now(), ms: Date.now() - started, version };
}

let scan: Scan | null = null;
let running: Promise<void> | null = null;
const MAX_AGE = 10 * 60_000;
const MIN_GAP = 30_000;

function refresh(): Promise<void> {
  if (!running) {
    running = scanTree()
      .then((s) => void (scan = s))
      .catch(() => {})
      .finally(() => (running = null));
  }
  return running;
}

/** The last walk; starts a new one in the background when it is old or files have changed since. */
async function currentScan(): Promise<{ scan: Scan | null; scanning: boolean }> {
  if (!scan) {
    // First time: wait a little, a small NAS answers at once; a big one says "still counting".
    await Promise.race([refresh(), new Promise((r) => setTimeout(r, 4000))]);
  } else {
    const age = Date.now() - scan.at;
    if (age > MAX_AGE || (scan.version !== filesVersionNow() && age > MIN_GAP)) void refresh();
  }
  return { scan, scanning: running !== null };
}

export function resetStorageScan(): void {
  scan = null;
}

// ------------------------------------------------------------------ the disk itself

const FS_TYPES: Record<number, string> = {
  0xef53: 'ext4',
  0x9123683e: 'btrfs',
  0x58465342: 'xfs',
  0x2fc12fc1: 'zfs',
  0x01021994: 'tmpfs',
  0x794c7630: 'overlay',
  0x5346544e: 'NTFS',
  0x65735546: 'FUSE',
  0x6969: 'NFS',
  0xff534d42: 'SMB',
  0xfe534d42: 'SMB',
  0x4d44: 'FAT',
};

/** Which disk holds the files: device, file system and where it is mounted (Linux), or the drive (Windows). */
export function diskInfo(dir = config.filesRoot) {
  const st = fs.statfsSync(dir);
  const total = st.blocks * st.bsize;
  const free = st.bavail * st.bsize;
  // What the system keeps for itself (root-reserved blocks) is neither "used by files" nor "free to you".
  const used = Math.max(0, total - st.bfree * st.bsize);
  let device: string | null = null;
  let mount: string | null = null;
  let fsType: string | null = FS_TYPES[Number(st.type)] ?? null;
  if (process.platform === 'linux') {
    try {
      const abs = fs.realpathSync(dir);
      let best = '';
      for (const line of fs.readFileSync('/proc/self/mounts', 'utf8').split('\n')) {
        const [dev, mnt, type] = line.split(' ');
        if (!mnt) continue;
        const m = mnt.replace(/\\040/g, ' ');
        if ((abs === m || abs.startsWith(m === '/' ? '/' : `${m}/`)) && m.length >= best.length) {
          best = m;
          device = dev;
          fsType = type || fsType;
        }
      }
      mount = best || null;
    } catch {
      // no /proc: keep what statfs said
    }
  } else if (process.platform === 'win32') {
    mount = path.parse(path.resolve(dir)).root || null;
  }
  return { total, used, free, device, fsType, mount };
}

// ------------------------------------------------------------------ the route

interface Slice {
  name: string;
  path: string;
  size: number;
  files: number;
  /** Has folders inside to open. */
  deeper: boolean;
}

/** What one person may see of a folder: its sub-folders as slices, and the files sitting in it. */
export function folderView(s: Scan, user: User, rel: string) {
  const admin = user.role === 'admin';
  const roots = allowedRoots(user);
  const slice = (p: string): Slice | null => {
    const d = s.dirs.get(p);
    if (!d) return null;
    return { name: p.split('/').pop()!, path: p, size: d.size, files: d.files, deeper: d.subdirs.length > 0 };
  };
  let slices: Slice[];
  let loose = 0;
  if (rel === '' && roots !== null) {
    slices = roots.map(slice).filter((x): x is Slice => x !== null);
  } else {
    const d = s.dirs.get(rel);
    if (!d) return null;
    slices = d.subdirs
      .map((n) => (rel ? `${rel}/${n}` : n))
      .filter((p) => admin || canAccess(user, p))
      .map(slice)
      .filter((x): x is Slice => x !== null);
    loose = d.loose;
  }
  slices.sort((a, b) => b.size - a.size);
  const inside = (p: string) => (rel === '' ? true : p.startsWith(`${rel}/`));
  const largest = s.largest
    .filter((f) => inside(f.path))
    .filter((f) => admin || canAccess(user, f.path.split('/').slice(0, -1).join('/')))
    .slice(0, 20)
    .map((f) => ({ name: f.path.split('/').pop()!, path: f.path, size: f.size, mtime: f.mtime, kind: kindOf(f.path, false) }));
  const size = slices.reduce((n, x) => n + x.size, 0) + loose;
  const files = slices.reduce((n, x) => n + x.files, 0) + (rel === '' && roots !== null ? 0 : countLoose(s, rel));
  return { path: rel, size, files, loose, slices, largest };
}

function countLoose(s: Scan, rel: string): number {
  const d = s.dirs.get(rel);
  if (!d) return 0;
  let sub = 0;
  for (const n of d.subdirs) sub += s.dirs.get(rel ? `${rel}/${n}` : n)?.files ?? 0;
  return d.files - sub;
}

export async function storageRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { path?: string } }>('/api/storage', { preHandler: requireUser }, async (req, reply) => {
    const user = currentUser(req)!;
    let rel: string;
    try {
      rel = cleanRel(req.query.path);
    } catch (err) {
      return fail(reply, err instanceof PathError ? err.code : 400, (err as Error).message);
    }
    // Not "403": a member shouldn't learn that a folder they can't see exists.
    if (rel !== '' && user.role !== 'admin' && !canAccess(user, rel)) return fail(reply, 404, '파일이나 폴더를 찾을 수 없어요.');
    const disk = diskInfo();
    const { scan: s, scanning } = await currentScan();
    if (!s) return { disk, scanning: true, at: null, partial: false, byKind: null, totalFiles: null, folder: null };
    const folder = folderView(s, user, rel);
    if (!folder) return fail(reply, 404, '파일이나 폴더를 찾을 수 없어요.');
    return {
      disk,
      scanning,
      at: s.at,
      partial: s.partial,
      // The whole disk by kind is only the admin's to see; members see their own folders.
      byKind: user.role === 'admin' ? s.byKind : null,
      totalFiles: user.role === 'admin' ? s.files : null,
      folder,
    };
  });
}
