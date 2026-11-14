// Size limits: a member's daily download amount, a member's upload quota, and folder size caps.
import fs from 'node:fs';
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

export function downloadedToday(userId: number): number {
  return (
    db
      .prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM activity WHERE user_id = ? AND action IN ('download', 'zip') AND at >= ?")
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
  return (db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM file_owners WHERE user_id = ?').get(userId) as { n: number }).n;
}

const folderSizeCache = new Map<string, { at: number; size: number }>();
function folderSize(rel: string): number {
  const hit = folderSizeCache.get(rel);
  if (hit && Date.now() - hit.at < 60_000) return hit.size;
  let size = 0;
  try {
    const abs = absPath(rel);
    size = fs.statSync(abs).isDirectory() ? dirSize(abs, { files: 200_000 }) : 0;
  } catch {
    size = 0;
  }
  folderSizeCache.set(rel, { at: Date.now(), size });
  return size;
}
export const forgetFolderSizes = () => folderSizeCache.clear();

/** The capped folder that covers this path (most specific), if any. */
export function folderQuotaFor(rel: string): { path: string; bytes: number } | null {
  let best: { path: string; bytes: number } | null = null;
  for (const [path, gb] of Object.entries(getSettings().folderQuotas)) {
    if ((rel === path || rel.startsWith(path + '/')) && (!best || path.length > best.path.length)) best = { path, bytes: gb * GB };
  }
  return best;
}

/** Throws (507) if an upload of this size into this folder would go over a quota. */
export function assertUploadAllowed(user: User, dirRel: string, bytes: number): void {
  if (user.role !== 'admin' && user.upload_quota) {
    const used = uploadedBy(user.id);
    if (used + bytes > user.upload_quota) {
      throw new PathError(507, `올릴 수 있는 양(${fmtSize(user.upload_quota)})을 넘어요. 남은 양: ${fmtSize(Math.max(0, user.upload_quota - used))}`);
    }
  }
  const q = folderQuotaFor(dirRel);
  if (q) {
    const used = folderSize(q.path);
    if (used + bytes > q.bytes) {
      throw new PathError(507, `'${q.path}' 폴더는 ${fmtSize(q.bytes)}까지만 쓸 수 있어요. 남은 양: ${fmtSize(Math.max(0, q.bytes - used))}`);
    }
  }
}

/** What the member sees on 내 정보. */
export function usageOf(user: User) {
  return {
    downloadToday: downloadedToday(user.id),
    downloadLimit: user.role === 'admin' ? null : user.download_daily ?? null,
    uploaded: uploadedBy(user.id),
    uploadQuota: user.role === 'admin' ? null : user.upload_quota ?? null,
    speedDown: speedFor(user, 'down'),
    speedUp: speedFor(user, 'up'),
  };
}
