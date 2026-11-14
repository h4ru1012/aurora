// File-system access: path safety, per-user folder permissions, listing helpers.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import type { User } from './db.ts';
import { users } from './auth.ts';

/** App-internal folder inside the files root (uploads in progress, trash). Never listed. */
export const INTERNAL_DIR = '.alpha';
export const internalPath = (...parts: string[]) => path.join(config.filesRoot, INTERNAL_DIR, ...parts);

/** Names that are never shown: our own folder and NAS system folders. */
const HIDDEN = /^(\.alpha|@eaDir|#recycle|#snapshot|\.DS_Store|Thumbs\.db|desktop\.ini)$/i;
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

/** Top-level folders this user may see; null = everything (admin). */
export function allowedRoots(user: User): string[] | null {
  return user.role === 'admin' ? null : users.folders(user.id);
}

export function canAccess(user: User, rel: string): boolean {
  const roots = allowedRoots(user);
  if (roots === null) return true;
  if (rel === '') return true; // virtual root, filtered when listing
  return roots.some((r) => rel === r || rel.startsWith(r + '/'));
}

export function assertAccess(user: User, rel: string): void {
  if (!canAccess(user, rel)) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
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
    return roots.map((r) => statEntry(r, r.split('/').pop()!)).filter((e): e is Entry => e !== null);
  }
  assertAccess(user, rel);
  return listPath(rel);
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
