// Size limits: a member's daily download amount, a member's upload quota, and folder size caps.
import fs from 'node:fs';
import path from 'node:path';
import { users } from './auth.ts';
import { config } from './config.ts';
import { CONTAINER_DIR, containerNameOf, containerPath, containerQuota } from './containers.ts';
import { hasScreen } from './screens.ts';
import { db, type User } from './db.ts';
import { absPath, dirSize, PathError } from './files.ts';
import { getSettings } from './settings.ts';
import { speedFor } from './throttle.ts';

const GB = 1024 ** 3;

export function fmtSize(n: number): string {
  if (n >= GB) return `${(n / GB).toFixed(n >= 10 * GB ? 0 : 1)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Midnight today in the server's time zone (TZ=Asia/Seoul in the Docker image). */
export function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// ------------------------------------------------------------ downloads

/** What the numbers on 관리 count as one download, and whose bytes they add up (a resumed one goes on in parts). */
export const DOWNLOADS = "('download', 'zip', 'share-download', 'share-zip')";
export const DOWNLOAD_BYTES = "('download', 'download-part', 'zip', 'share-download', 'share-part', 'share-zip')";

/** What counts toward a member's daily amount. */
const COUNTED = "('download', 'download-part', 'view', 'view-part', 'zip')";

/** Empties the activity log. What each member downloaded today stays counted (as hidden lines), or wiping would refill their daily amount. */
export function wipeActivity(): number {
  const today = db
    .prepare(`SELECT user_id, SUM(bytes) AS n FROM activity WHERE user_id IS NOT NULL AND action IN ${COUNTED} AND at >= ? GROUP BY user_id HAVING n > 0`)
    .all(startOfToday()) as { user_id: number; n: number }[];
  db.exec('BEGIN');
  try {
    const gone = Number(db.prepare('DELETE FROM activity').run().changes);
    for (const t of today) db.prepare("INSERT INTO activity (user_id, action, path, bytes, at) VALUES (?, 'download-part', '', ?, ?)").run(t.user_id, t.n, Date.now());
    db.exec('COMMIT');
    return gone;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function downloadedToday(userId: number): number {
  return (
    db
      .prepare(`SELECT COALESCE(SUM(bytes), 0) AS n FROM activity WHERE user_id = ? AND action IN ${COUNTED} AND at >= ?`)
      .get(userId, startOfToday()) as { n: number }
  ).n;
}

/** Throws (429) if this download would go over the member's daily amount. */
export function assertDownloadAllowed(user: User, bytes: number): void {
  if (user.role === 'admin' || !user.download_daily) return;
  const used = downloadedToday(user.id);
  if (used + bytes > user.download_daily) {
    const left = Math.max(0, user.download_daily - used);
    throw new PathError(429, `하루에 내려받을 수 있는 양(${fmtSize(user.download_daily)})을 넘어요. 오늘 남은 양: ${fmtSize(left)}`);
  }
}

// ------------------------------------------------------------ uploads

/** Bytes of files this member uploaded that still exist (deleted files stop counting). */
export function uploadedBy(userId: number): number {
  return (db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM file_owners WHERE user_id = ? AND missing_at IS NULL').get(userId) as { n: number }).n;
}

const checkedAt = new Map<number, number>();
/**
 * Files deleted or moved away on the NAS itself don't tell the app. Looks which of a member's files are still there
 * (at most once a minute each); ones gone for a month are forgotten, sooner they may only be on a disk that is away.
 */
export async function checkOwned(userId: number): Promise<void> {
  if ((checkedAt.get(userId) ?? 0) > Date.now() - 60_000) return;
  checkedAt.set(userId, Date.now());
  const rows = db.prepare('SELECT path, missing_at FROM file_owners WHERE user_id = ?').all(userId) as { path: string; missing_at: number | null }[];
  for (let i = 0; i < rows.length; i += 50) {
    await Promise.all(
      rows.slice(i, i + 50).map(async (r) => {
        const there = await fs.promises.access(path.join(config.filesRoot, r.path)).then(() => true, (e: NodeJS.ErrnoException) => e.code !== 'ENOENT');
        if (there && r.missing_at) db.prepare('UPDATE file_owners SET missing_at = NULL WHERE path = ?').run(r.path);
        else if (!there && !r.missing_at) db.prepare('UPDATE file_owners SET missing_at = ? WHERE path = ?').run(Date.now(), r.path);
        else if (!there && r.missing_at! < Date.now() - 30 * 86_400_000) db.prepare('DELETE FROM file_owners WHERE path = ?').run(r.path);
      }),
    );
  }
}

// How much a capped folder (a 컨테이너, or a folder with a size limit) holds. Walking a big folder is slow, so:
// measured once, then kept current as uploads finish, and measured again in the background now and then
// (files can also arrive over the NAS's own file sharing). Deleting or moving forgets it, so the next check measures afresh.
interface SizeEntry {
  at: number;
  size: number;
  refreshing: boolean;
  /** Bytes that arrived while a background measurement was running (it may have missed them). */
  added: number;
}
const SIZE_TTL = 60_000;
const folderSizeCache = new Map<string, SizeEntry>();

async function dirSizeAsync(abs: string, budget = { files: 200_000 }): Promise<number> {
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(abs, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    if (budget.files-- <= 0) break;
    const p = path.join(abs, e.name);
    if (e.isDirectory()) total += await dirSizeAsync(p, budget);
    else if (e.isFile()) {
      try {
        total += (await fs.promises.stat(p)).size;
      } catch {
        // vanished
      }
    }
  }
  return total;
}

function folderSize(rel: string): number {
  const hit = folderSizeCache.get(rel);
  if (!hit) {
    let size = 0;
    try {
      const abs = absPath(rel);
      size = fs.statSync(abs).isDirectory() ? dirSize(abs, { files: 200_000 }) : 0;
    } catch {
      size = 0;
    }
    folderSizeCache.set(rel, { at: Date.now(), size, refreshing: false, added: 0 });
    return size;
  }
  if (Date.now() - hit.at > SIZE_TTL && !hit.refreshing) {
    hit.refreshing = true;
    hit.added = 0;
    let abs: string;
    try {
      abs = absPath(rel);
    } catch {
      hit.refreshing = false;
      return hit.size;
    }
    void dirSizeAsync(abs)
      .then((size) => {
        hit.size = size + hit.added;
        hit.at = Date.now();
      })
      .catch(() => {})
      .finally(() => {
        hit.refreshing = false;
      });
  }
  return hit.size;
}
/** Goes up whenever files are added, moved or removed (lets cached lists know they are old). */
let filesVersion = 0;
export const filesChanged = () => void filesVersion++;
export const filesVersionNow = () => filesVersion;

export const forgetFolderSizes = () => {
  folderSizeCache.clear();
  filesChanged();
};

/** A finished upload: every measured folder above it grows by that much (no need to walk it all again). */
export function addFolderSize(rel: string, bytes: number): void {
  filesChanged();
  for (const [p, e] of folderSizeCache) {
    if (rel === p || rel.startsWith(p + '/')) {
      e.size += bytes;
      if (e.refreshing) e.added += bytes;
    }
  }
}

/** Something was moved: the measured folders it left and came into change by its size, without walking them all again. */
export function moveFolderSize(from: string, to: string): void {
  filesChanged();
  const inside = (rel: string, p: string) => rel === p || rel.startsWith(p + '/');
  let bytes: number | null = null;
  for (const [p, e] of folderSizeCache) {
    // The measured folder itself moved along (or something else now has its name): measured afresh when asked.
    if (inside(p, from) || inside(p, to)) {
      folderSizeCache.delete(p);
      continue;
    }
    const [left, came] = [inside(from, p), inside(to, p)];
    if (left === came) continue;
    if (bytes === null) {
      const st = fs.statSync(absPath(to), { throwIfNoEntry: false });
      bytes = st?.isDirectory() ? dirSize(absPath(to), { files: 200_000 }) : (st?.size ?? 0);
    }
    e.size = Math.max(0, e.size + (came ? bytes : -bytes));
    if (came && e.refreshing) e.added += bytes;
  }
}

/** The capped folder that covers this path (most specific), if any. */
export function folderQuotaFor(rel: string): { path: string; bytes: number } | null {
  let best: { path: string; bytes: number } | null = null;
  for (const [path, gb] of Object.entries(getSettings().folderQuotas)) {
    if ((rel === path || rel.startsWith(path + '/')) && (!best || path.length > best.path.length)) best = { path, bytes: gb * GB };
  }
  return best;
}

/** The 컨테이너 this path is in, with its cap (null = not in one, or no limit). */
function containerCapFor(rel: string): { path: string; bytes: number } | null {
  const name = containerNameOf(rel);
  const owner = name ? users.byUsername(name) : undefined;
  if (!owner || containerPath(owner) !== `${CONTAINER_DIR}/${name}`) return null;
  const bytes = containerQuota(owner);
  return bytes === null ? null : { path: `${CONTAINER_DIR}/${name}`, bytes };
}

/** Throws (507) if putting this much into this folder would overfill a 컨테이너. Applies to everyone, admins too. */
export function assertContainerRoom(dirRel: string, bytes: number): void {
  const c = containerCapFor(dirRel);
  if (!c) return;
  const used = folderSize(c.path);
  if (used + bytes > c.bytes) {
    throw new PathError(507, `컨테이너는 ${fmtSize(c.bytes)}까지만 쓸 수 있어요. 남은 양: ${fmtSize(Math.max(0, c.bytes - used))}`);
  }
}

/** Throws (507) if an upload of this size into this folder would go over a quota. */
export function assertUploadAllowed(user: User, dirRel: string, bytes: number): void {
  if (user.role !== 'admin' && user.upload_quota) {
    const used = uploadedBy(user.id);
    if (used + bytes > user.upload_quota) {
      void checkOwned(user.id); // maybe some of it is long gone from the NAS: right on the next try
      throw new PathError(507, `올릴 수 있는 양(${fmtSize(user.upload_quota)})을 넘어요. 남은 양: ${fmtSize(Math.max(0, user.upload_quota - used))}`);
    }
  }
  assertContainerRoom(dirRel, bytes);
  assertFolderRoom(dirRel, bytes);
}

/** Throws (507) if putting this much into this folder would go over its folder size cap (관리 → 설정). */
export function assertFolderRoom(dirRel: string, bytes: number): void {
  const q = folderQuotaFor(dirRel);
  if (!q) return;
  const used = folderSize(q.path);
  if (used + bytes > q.bytes) {
    throw new PathError(507, `'${q.path}' 폴더는 ${fmtSize(q.bytes)}까지만 쓸 수 있어요. 남은 양: ${fmtSize(Math.max(0, q.bytes - used))}`);
  }
}

/** What the member sees on 내 정보. */
export async function usageOf(user: User) {
  await checkOwned(user.id);
  const home = hasScreen(user, 'container') ? containerPath(user) : null;
  return {
    container: home ? { path: home, used: folderSize(home), quota: containerQuota(user) } : null,
    downloadToday: downloadedToday(user.id),
    downloadLimit: user.role === 'admin' ? null : user.download_daily ?? null,
    uploaded: uploadedBy(user.id),
    uploadQuota: user.role === 'admin' ? null : user.upload_quota ?? null,
    speedDown: speedFor(user, 'down'),
    speedUp: speedFor(user, 'up'),
  };
}
