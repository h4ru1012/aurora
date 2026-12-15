// 저장 공간 page: which disk the files are on, and what fills it (folders, biggest files, kinds).
// One walk over the whole tree is kept in memory and refreshed in the background, so opening the
// page never waits on the disk after the first time.
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { currentUser, requireAdmin } from './auth.ts';
import { config } from './config.ts';
import type { User } from './db.ts';
import { absPath, allowedRoots, canAccess, cleanRel, internalPath, isHiddenName, kindOf, PathError } from './files.ts';
import { effectiveGrants } from './groups.ts';
import { filesVersionNow } from './limits.ts';
import { fail } from './util.ts';

interface DirInfo {
  /** Bytes in this folder and everything under it. */
  size: number;
  /** Files in this folder and everything under it. */
  files: number;
  /** Bytes of the files sitting directly in this folder. */
  loose: number;
  /** Folders under this one, at any depth. */
  folders: number;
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
    const info: DirInfo = { size: 0, files: 0, loose: 0, folders: 0, subdirs: [] };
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
        info.folders += 1 + sub.folders;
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

/** Bytes under a folder (0 if it isn't there). */
async function dirBytes(dir: string): Promise<number> {
  let n = 0;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += await dirBytes(p);
    else if (e.isFile()) n += await fs.promises.stat(p).then((st) => st.size, () => 0);
  }
  return n;
}

/** Room Aurora takes for itself, outside the files people see. */
export interface AppSpace {
  db: number;
  thumbs: number;
  trash: number;
  uploads: number;
}

async function appSpace(): Promise<AppSpace> {
  const dbFile = path.join(config.dataDir, 'aurora.db');
  let db = 0;
  for (const ext of ['', '-wal', '-shm']) db += await fs.promises.stat(dbFile + ext).then((st) => st.size, () => 0);
  return { db, thumbs: await dirBytes(path.join(config.dataDir, 'thumbs')), trash: await dirBytes(internalPath('trash')), uploads: await dirBytes(internalPath('uploads')) };
}

let scan: Scan | null = null;
let appUse: AppSpace | null = null;
let running: Promise<void> | null = null;
const MAX_AGE = 10 * 60_000;
const MIN_GAP = 30_000;
/** "다시 세기" can't start walks back to back (members wait longer: a walk is real disk work). */
const RESCAN_GAP = 10_000;
const RESCAN_GAP_MEMBER = 60_000;

function refresh(): Promise<void> {
  if (!running) {
    running = Promise.all([scanTree(), appSpace().catch(() => null)])
      .then(([s, a]) => {
        scan = s;
        appUse = a;
      })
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
  appUse = null;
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
  /** Its biggest folders (for the outer ring and the line under it in the list). */
  kids: { name: string; size: number }[];
}

/** Folders shown in the chart (the rest fold into "그 밖의 폴더"), so only these need their sub-folders. */
const SLOTS = 8;

/** What one person may see of a folder: its sub-folders as slices, and the files sitting in it. */
export function folderView(s: Scan, user: User, rel: string) {
  const admin = user.role === 'admin';
  const roots = allowedRoots(user);
  const see = (p: string) => admin || canAccess(user, p);
  // A member's folder can hold a sub-folder they may not see (a narrower grant without 'list').
  // Its bytes, files and folders come off every folder above it, so totals never hint at it.
  const hidden = admin
    ? []
    : effectiveGrants(user.id)
        .filter((g) => !g.perms.includes('list'))
        .map((g) => g.path)
        .filter((p, _, all) => !all.some((q) => q !== p && p.startsWith(`${q}/`)));
  const seen = (p: string) => {
    const d = s.dirs.get(p);
    if (!d) return null;
    let { size, files, folders } = d;
    for (const h of hidden) {
      if (!h.startsWith(`${p}/`)) continue;
      const x = s.dirs.get(h);
      if (x) {
        size -= x.size;
        files -= x.files;
        folders -= x.folders + 1;
      }
    }
    return { d, size, files, folders };
  };
  const slice = (p: string): Slice | null => {
    const v = seen(p);
    if (!v) return null;
    return { name: p.split('/').pop()!, path: p, size: v.size, files: v.files, deeper: v.d.subdirs.length > 0, kids: [] };
  };
  let slices: Slice[];
  let loose = 0;
  let files = 0;
  if (rel === '' && roots !== null) {
    slices = roots.map(slice).filter((x): x is Slice => x !== null);
  } else {
    const d = s.dirs.get(rel);
    if (!d) return null;
    slices = d.subdirs
      .map((n) => (rel ? `${rel}/${n}` : n))
      .filter(see)
      .map(slice)
      .filter((x): x is Slice => x !== null);
    loose = d.loose;
    files = countLoose(s, rel);
  }
  slices.sort((a, b) => b.size - a.size);
  // The biggest folders inside each folder on the chart (the outer ring).
  for (const x of slices.slice(0, SLOTS)) {
    x.kids = s.dirs
      .get(x.path)!
      .subdirs.map((n) => `${x.path}/${n}`)
      .filter(see)
      .map((p) => ({ name: p.split('/').pop()!, size: seen(p)?.size ?? 0 }))
      .filter((k) => k.size > 0)
      .sort((a, b) => b.size - a.size)
      .slice(0, 4);
  }
  const inside = (p: string) => (rel === '' ? true : p.startsWith(`${rel}/`));
  const largest = s.largest
    .filter((f) => inside(f.path))
    .filter((f) => see(f.path.split('/').slice(0, -1).join('/')))
    .slice(0, 20)
    .map((f) => ({ name: f.path.split('/').pop()!, path: f.path, size: f.size, mtime: f.mtime, kind: kindOf(f.path, false) }));
  const size = slices.reduce((n, x) => n + x.size, 0) + loose;
  files += slices.reduce((n, x) => n + x.files, 0);
  const folders = slices.reduce((n, x) => n + 1 + (seen(x.path)?.folders ?? 0), 0);
  return { path: rel, size, files, folders, loose, slices, largest };
}

/**
 * The files sitting directly in a folder, biggest first (read from the disk when asked: one folder is quick).
 * Shown as the slices of a folder with no folders inside, and as the line under "이 폴더에 바로 있는 파일".
 */
async function looseFiles(rel: string, keep = 20) {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(absPath(rel), { withFileTypes: true });
  } catch {
    return [];
  }
  const out: { name: string; path: string; size: number; kind: ReturnType<typeof kindOf> }[] = [];
  for (const e of entries.slice(0, 5000)) {
    if (!e.isFile() || isHiddenName(e.name)) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    const size = await fs.promises.stat(absPath(p)).then((st) => st.size, () => -1);
    if (size >= 0) out.push({ name: e.name, path: p, size, kind: kindOf(e.name, false) });
  }
  return out.sort((a, b) => b.size - a.size).slice(0, keep);
}

function countLoose(s: Scan, rel: string): number {
  const d = s.dirs.get(rel);
  if (!d) return 0;
  let sub = 0;
  for (const n of d.subdirs) sub += s.dirs.get(rel ? `${rel}/${n}` : n)?.files ?? 0;
  return d.files - sub;
}

export async function storageRoutes(app: FastifyInstance): Promise<void> {
  // 저장 공간 is for the admin only (members don't see the tab either).
  app.get<{ Querystring: { path?: string } }>('/api/storage', { preHandler: requireAdmin }, async (req, reply) => {
    const user = currentUser(req)!;
    let rel: string;
    try {
      rel = cleanRel(req.query.path);
    } catch (err) {
      return fail(reply, err instanceof PathError ? err.code : 400, (err as Error).message);
    }
    // Not "403": a member shouldn't learn that a folder they can't see exists.
    if (rel !== '' && user.role !== 'admin' && !canAccess(user, rel)) return fail(reply, 404, '파일이나 폴더를 찾을 수 없어요.');
    const d0 = diskInfo();
    // Which device and where it is mounted on the server is the admin's to know; members get the numbers.
    const disk = user.role === 'admin' ? d0 : { ...d0, device: null, fsType: null, mount: null };
    const { scan: s, scanning } = await currentScan();
    if (!s) return { disk, scanning: true, at: null, partial: false, byKind: null, totalFiles: null, app: null, folder: null };
    const view = folderView(s, user, rel);
    if (!view) return fail(reply, 404, '파일이나 폴더를 찾을 수 없어요.');
    // A member's top level is the list of their folders, not a real folder with files in it.
    const folder = { ...view, looseFiles: view.loose > 0 && (rel !== '' || user.role === 'admin') ? await looseFiles(rel) : [] };
    return {
      disk,
      scanning,
      at: s.at,
      partial: s.partial,
      // The whole disk by kind is only the admin's to see; members see their own folders.
      byKind: user.role === 'admin' ? s.byKind : null,
      totalFiles: user.role === 'admin' ? s.files : null,
      app: user.role === 'admin' ? appUse : null,
      folder,
    };
  });

  // "다시 세기": walk again now instead of waiting for the next refresh.
  app.post('/api/storage/rescan', { preHandler: requireAdmin }, async (req) => {
    const gap = currentUser(req)!.role === 'admin' ? RESCAN_GAP : RESCAN_GAP_MEMBER;
    if (!running && (!scan || Date.now() - scan.at > gap)) void refresh();
    return { scanning: running !== null };
  });
}
