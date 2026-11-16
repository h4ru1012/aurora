// 컨테이너: every approved member's own folder ("컨테이너/<아이디>") with a size cap.
// The member may do anything inside it; admins can open all of them like any other folder.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { db, PERMS, type Grant, type User } from './db.ts';

export const CONTAINER_DIR = '컨테이너';
export const CONTAINER_DEFAULT_QUOTA = 16 * 1024 ** 3;
const SAFE_NAME = /^[A-Za-z0-9]{1,40}$/;

/** "컨테이너/alice" for an approved member; null while pending/disabled (or for an odd username). */
export function containerPath(u: Pick<User, 'username' | 'status'>): string | null {
  return u.status === 'active' && SAFE_NAME.test(u.username) ? `${CONTAINER_DIR}/${u.username}` : null;
}

/** Makes the folder the first time it is needed. Never throws. */
export function ensureContainer(u: Pick<User, 'username' | 'status'>): string | null {
  const rel = containerPath(u);
  if (!rel) return null;
  try {
    fs.mkdirSync(path.join(config.filesRoot, rel), { recursive: true });
  } catch {
    // the disk is read-only or gone: the folder simply isn't there
  }
  return rel;
}

/** Bytes this member's 컨테이너 may hold; null = no limit. (column: NULL = default, 0 = no limit) */
export function containerQuota(u: Pick<User, 'id' | 'role' | 'container_quota'>): number | null {
  if (u.container_quota === 0) return null;
  // The top admin (the oldest admin account) has no cap unless one was set on purpose.
  if (u.container_quota == null && isTopAdmin(u)) return null;
  return u.container_quota ?? CONTAINER_DEFAULT_QUOTA;
}

export function containerGrant(u: User): Grant | null {
  const rel = containerPath(u);
  return rel ? { path: rel, perms: [...PERMS], ownOnly: false } : null;
}

/** The oldest admin account: the one who owns the site. */
export function isTopAdmin(u: Pick<User, 'id' | 'role'>): boolean {
  if (u.role !== 'admin') return false;
  const top = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  return top?.id === u.id;
}

/** "컨테이너/alice/사진/a.jpg" -> "alice" (the folder name right under 컨테이너), or null. */
export function containerNameOf(rel: string): string | null {
  const parts = rel.split('/');
  return parts[0] === CONTAINER_DIR && parts[1] ? parts[1] : null;
}

/** The 컨테이너 folder itself (not something inside it). */
export const isContainerRoot = (rel: string) => rel === CONTAINER_DIR || (rel.startsWith(CONTAINER_DIR + '/') && rel.split('/').length === 2);

/**
 * When an account goes away the folder stays for the admin, under a name no new member can get
 * (an empty one is just removed). Always says where the old path now points, so leftovers that
 * still name it (trash, links) can be moved or dropped. `kept` = the folder still exists.
 */
export function retireContainer(username: string): { from: string; to: string; kept: boolean } | null {
  if (!SAFE_NAME.test(username)) return null;
  const from = `${CONTAINER_DIR}/${username}`;
  const abs = path.join(config.filesRoot, from);
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let to = `${from} (탈퇴 ${stamp})`;
  for (let i = 2; fs.existsSync(path.join(config.filesRoot, to)); i++) to = `${from} (탈퇴 ${stamp} ${i})`;
  try {
    if (!fs.statSync(abs).isDirectory()) return { from, to, kept: false };
    if (fs.readdirSync(abs).length === 0) {
      fs.rmdirSync(abs);
      return { from, to, kept: false };
    }
    fs.renameSync(abs, path.join(config.filesRoot, to));
    return { from, to, kept: true };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`[container] could not retire ${from}:`, err);
    return { from, to, kept: false };
  }
}
