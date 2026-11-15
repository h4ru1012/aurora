// File-system access: path safety, per-user folder permissions, listing helpers.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { db, PERMS, type Grant, type Perm, type User } from './db.ts';
import { effectiveGrants } from './groups.ts';
import { CONTAINER_DIR, containerPath, isContainerRoot } from './containers.ts';

/** App-internal folder inside the files root (uploads in progress, trash). Never listed. */
export const INTERNAL_DIR = '.aurora';
export const internalPath = (...parts: string[]) => path.join(config.filesRoot, INTERNAL_DIR, ...parts);

/** Names that are never shown: our own folder and NAS system folders. */
const HIDDEN = /^(\.aurora|\.alpha|@eaDir|#recycle|#snapshot|\.DS_Store|Thumbs\.db|desktop\.ini)$/i;
export const isHiddenName = (name: string) => HIDDEN.test(name);

export class PathError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Turns a client path ("사진/2026 제주 여행") into a clean relative path.
 * Rejects "..", empty segments, backslashes, control characters and hidden names.
 */
export function cleanRel(input: unknown): string {
  if (input === undefined || input === null || input === '') return '';
  if (typeof input !== 'string') throw new PathError(400, '경로가 올바르지 않아요.');
  const parts = input.split('/').filter((p) => p !== '');
  for (const p of parts) {
    if (p === '.' || p === '..' || p.includes('\\') || /[\x00-\x1f]/.test(p) || isHiddenName(p)) {
      throw new PathError(400, '경로가 올바르지 않아요.');
    }
  }
  return parts.join('/');
}

/** A single new file/folder name. */
export function cleanName(input: unknown): string {
  if (typeof input !== 'string') throw new PathError(400, '이름이 올바르지 않아요.');
  const name = input.trim();
  if (!name || name === '.' || name === '..' || /[/\\\x00-\x1f<>:"|?*]/.test(name) || isHiddenName(name) || name.length > 200) {
    throw new PathError(400, '이름에 쓸 수 없는 글자가 있어요.');
  }
  return name;
}

const rootReal = () => fs.realpathSync(config.filesRoot);

/** Absolute path for a clean relative path; guarantees it stays inside the files root (also via symlinks). */
export function absPath(rel: string): string {
  const root = path.resolve(config.filesRoot);
  const abs = path.resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new PathError(400, '경로가 올바르지 않아요.');
  try {
    const real = fs.realpathSync(abs);
    const r = rootReal();
    if (real !== r && !real.startsWith(r + path.sep)) throw new PathError(403, '접근할 수 없는 위치예요.');
  } catch (err) {
    if (err instanceof PathError) throw err;
    // Doesn't exist (yet): the lexical check above is enough.
  }
  return abs;
}

/** The member's grant that covers this path (the most specific one), or null. */
export function grantFor(user: User, rel: string): Grant | null {
  let best: Grant | null = null;
  for (const g of effectiveGrants(user.id)) {
    if ((rel === g.path || rel.startsWith(g.path + '/')) && (!best || g.path.length > best.path.length)) best = g;
  }
  return best;
}

/** May this user do `perm` at this path? Admins: always. Members: only inside a granted folder. */
export function can(user: User, rel: string, perm: Perm): boolean {
  if (user.role === 'admin') return true;
  if (rel === '') return perm === 'list'; // the virtual root just lists the granted folders
  return grantFor(user, rel)?.perms.includes(perm) ?? false;
}

/**
 * The top-most folders this member may see (list); null = everything (admin).
 * "사진" and "사진/2026" both granted → only "사진" is a root (2026 is inside it).
 */
export function allowedRoots(user: User): string[] | null {
  if (user.role === 'admin') return null;
  const visible = effectiveGrants(user.id).filter((g) => g.perms.includes('list')).map((g) => g.path);
  return visible.filter((p) => !visible.some((q) => q !== p && p.startsWith(q + '/')) && canAccess(user, p));
}

export function canAccess(user: User, rel: string): boolean {
  return can(user, rel, 'list');
}

export function assertAccess(user: User, rel: string): void {
  // Not "403": a member shouldn't even learn that a folder they can't see exists.
  if (!canAccess(user, rel)) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
}

const NO_PERM: Record<Perm, string> = {
  list: '파일이나 폴더를 찾을 수 없어요.',
  open: '이 파일을 열어 볼 권한이 없어요.',
  download: '내려받을 권한이 없어요.',
  zip: '한꺼번에 내려받을 권한이 없어요.',
  upload: '여기에 올릴 권한이 없어요.',
  edit: '수정할 권한이 없어요.',
  delete: '삭제할 권한이 없어요.',
  share: '공유 링크를 만들 권한이 없어요.',
};

export function assertCan(user: User, rel: string, perm: Perm): void {
  assertAccess(user, rel);
  if (!can(user, rel, perm)) throw new PathError(403, NO_PERM[perm]);
}

// ------------------------------------------------------------ ownership

export function setOwner(rel: string, userId: number, size = 0): void {
  db.prepare('INSERT OR REPLACE INTO file_owners (path, user_id, at, size) VALUES (?, ?, ?, ?)').run(rel, userId, Date.now(), size);
}

/** A deleted item (and everything inside it) no longer belongs to anyone or counts toward a quota. */
export function forgetOwners(rel: string): void {
  db.prepare("DELETE FROM file_owners WHERE path = ? OR path LIKE ? ESCAPE '\\'").run(rel, `${rel.replace(/[\\%_]/g, '\\$&')}/%`);
}

const ownerOf = (rel: string) => (db.prepare('SELECT user_id FROM file_owners WHERE path = ?').get(rel) as { user_id: number } | undefined)?.user_id;

/** Paths (of the given ones) this user uploaded or created. */
export function ownedSet(userId: number, rels: string[]): Set<string> {
  if (!rels.length) return new Set();
  const rows = db
    .prepare(`SELECT path FROM file_owners WHERE user_id = ? AND path IN (${rels.map(() => '?').join(',')})`)
    .all(userId, ...rels) as { path: string }[];
  return new Set(rows.map((r) => r.path));
}

/** A file they uploaded, or a folder they made in which everything is theirs too. */
export function owns(userId: number, rel: string): boolean {
  if (ownerOf(rel) !== userId) return false;
  let abs: string;
  try {
    abs = absPath(rel);
    if (!fs.statSync(abs).isDirectory()) return true;
  } catch {
    return false;
  }
  let budget = 5000;
  const walk = (dirRel: string): boolean => {
    for (const name of fs.readdirSync(absPath(dirRel))) {
      if (isHiddenName(name)) continue;
      if (budget-- <= 0) return false; // too big to check: not "theirs"
      const childRel = `${dirRel}/${name}`;
      if (ownerOf(childRel) !== userId) return false;
      if (fs.statSync(absPath(childRel)).isDirectory() && !walk(childRel)) return false;
    }
    return true;
  };
  return walk(rel);
}

/** Edit (rename/move) or delete: the permission, and when it is "own files only", ownership. */
export function assertChange(user: User, rel: string, perm: 'edit' | 'delete'): void {
  assertCan(user, rel, perm);
  if (user.role === 'admin') return;
  if (isContainerRoot(rel)) throw new PathError(403, '컨테이너 자체는 바꾸거나 지울 수 없어요. 안에 있는 것만 돼요.');
  const g = grantFor(user, rel);
  if (g?.ownOnly && !owns(user.id, rel)) {
    throw new PathError(403, perm === 'edit' ? '내가 올린 파일만 수정할 수 있어요.' : '내가 올린 파일만 삭제할 수 있어요.');
  }
}

/** What the UI should offer in this folder. */
export function permsAt(user: User, rel: string): { perms: Perm[]; ownOnly: boolean } {
  if (user.role === 'admin') return { perms: [...PERMS], ownOnly: false };
  if (rel === '') return { perms: ['list'], ownOnly: false };
  const g = grantFor(user, rel);
  return g ? { perms: g.perms, ownOnly: g.ownOnly } : { perms: [], ownOnly: false };
}

export type Kind = 'folder' | 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'archive' | 'doc' | 'other';

const EXT: Record<string, Kind> = {};
const add = (kind: Kind, list: string) => list.split(' ').forEach((e) => (EXT[e] = kind));
add('image', 'jpg jpeg png gif webp avif heic heif bmp tif tiff svg');
add('video', 'mp4 m4v mov mkv webm avi wmv flv ts mts m2ts 3gp mpg mpeg');
add('audio', 'mp3 m4a aac flac wav ogg opus wma');
add('pdf', 'pdf');
add('text', 'txt md log csv json xml yml yaml ini conf srt vtt js ts tsx jsx css html py sh');
add('archive', 'zip 7z rar tar gz tgz bz2 xz');
add('doc', 'doc docx xls xlsx ppt pptx hwp hwpx key pages numbers');

export function kindOf(name: string, isDir: boolean): Kind {
  if (isDir) return 'folder';
  return EXT[path.extname(name).slice(1).toLowerCase()] ?? 'other';
}

export interface Entry {
  name: string;
  path: string;
  kind: Kind;
  size: number;
  mtime: number;
  /** Folders: number of visible items inside (cheap readdir). */
  count?: number;
}

export function statEntry(rel: string, name: string): Entry | null {
  try {
    const st = fs.statSync(absPath(rel));
    const isDir = st.isDirectory();
    if (!isDir && !st.isFile()) return null;
    let count: number | undefined;
    if (isDir) {
      try {
        count = fs.readdirSync(absPath(rel)).filter((n) => !isHiddenName(n)).length;
      } catch {
        count = undefined;
      }
    }
    return { name, path: rel, kind: kindOf(name, isDir), size: isDir ? 0 : st.size, mtime: st.mtimeMs, count };
  } catch {
    return null;
  }
}

export function listDir(user: User, rel: string): Entry[] {
  const roots = allowedRoots(user);
  // A member's root shows only the folders they were given.
  if (rel === '' && roots !== null) {
    // Their own 컨테이너 has its own menu; it isn't mixed into 스토리지.
    const home = containerPath(user);
    return roots.filter((r) => r !== home).map((r) => statEntry(r, r.split('/').pop()!)).filter((e): e is Entry => e !== null);
  }
  assertAccess(user, rel);
  const all = listPath(rel).filter((e) => rel !== '' || e.path !== CONTAINER_DIR);
  return user.role === 'admin' ? all : all.filter((e) => canAccess(user, e.path));
}

/** Folder contents without any permission check (callers check first). */
export function listPath(rel: string): Entry[] {
  const names = fs.readdirSync(absPath(rel)).filter((n) => !isHiddenName(n));
  return names
    .map((n) => statEntry(rel ? `${rel}/${n}` : n, n))
    .filter((e): e is Entry => e !== null);
}

/** "name (1).ext" style free name in a folder. */
export function freeName(dirAbs: string, name: string): string {
  if (!fs.existsSync(path.join(dirAbs, name))) return name;
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let i = 1; i < 10_000; i++) {
    const candidate = `${base} (${i})${ext}`;
    if (!fs.existsSync(path.join(dirAbs, candidate))) return candidate;
  }
  throw new PathError(409, '같은 이름이 너무 많아요.');
}

/** Recursive name search inside the folders the user can see. */
export function search(user: User, query: string, limit = 200): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const roots = allowedRoots(user) ?? [''];
  const out: Entry[] = [];
  const deadline = Date.now() + 3000; // keep the NAS responsive on huge trees
  const walk = (rel: string, depth: number) => {
    if (out.length >= limit || depth > 12 || Date.now() > deadline) return;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(absPath(rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of dirents) {
      if (out.length >= limit) return;
      if (isHiddenName(d.name)) continue;
      const childRel = rel ? `${rel}/${d.name}` : d.name;
      if (!canAccess(user, childRel)) continue; // a hidden sub-folder: not listed, not searched
      if (d.name.toLowerCase().includes(q)) {
        const e = statEntry(childRel, d.name);
        if (e) out.push(e);
      }
      if (d.isDirectory()) walk(childRel, depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return out;
}

/** Total size of a folder (for trash and activity); bounded so huge trees don't stall. */
export function dirSize(abs: string, budget = { files: 50_000 }): number {
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    if (budget.files-- <= 0) break;
    const p = path.join(abs, e.name);
    if (e.isDirectory()) total += dirSize(p, budget);
    else if (e.isFile()) {
      try {
        total += fs.statSync(p).size;
      } catch {
        // vanished
      }
    }
  }
  return total;
}
