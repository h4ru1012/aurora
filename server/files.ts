// File-system access: path safety, per-user folder permissions, listing helpers.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { db, PERMS, type ChangePerm, type Grant, type Perm, type User } from './db.ts';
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
  if (!name || name === '.' || name === '..' || BAD_CHARS.test(name)) throw new PathError(400, '이름에 쓸 수 없는 글자가 있어요.');
  if (isHiddenName(name)) throw new PathError(400, '시스템이 쓰는 이름이라 쓸 수 없어요.');
  if (name.length > 200 || Buffer.byteLength(name) > NAME_BYTES) throw new PathError(400, '이름이 너무 길어요. 한글은 80자쯤까지 돼요.');
  return name;
}
const BAD_CHARS = /[/\\\x00-\x1f<>:"|?*]/;
/** The longest name Linux keeps, in bytes (a Korean letter is three). */
const NAME_BYTES = 255;

/** Cuts a name to fit, at the end of the part before the extension. */
function fitName(name: string, room = NAME_BYTES): string {
  if (Buffer.byteLength(name) <= room && name.length <= 200) return name;
  const ext = path.extname(name).slice(0, 20);
  const chars = [...name.slice(0, name.length - path.extname(name).length)];
  while (chars.length && (Buffer.byteLength(chars.join('') + ext) > room || chars.length > 180)) chars.pop();
  return chars.join('').trimEnd() + ext;
}

/** The name of something sent here from another system: what can't be in a name here is replaced, not refused. */
export function incomingName(input: unknown): string {
  if (typeof input !== 'string') throw new PathError(400, '이름이 올바르지 않아요.');
  return cleanName(fitName(input.trim().replace(/[<>:"|?*\x00-\x1f]/g, '_')));
}

// .native: asks the system once; the plain one looks at every folder on the way by itself (very slow on Windows).
const rootReal = () => fs.realpathSync.native(config.filesRoot);

/** Absolute path for a clean relative path; guarantees it stays inside the files root (also via symlinks). */
export function absPath(rel: string): string {
  const root = path.resolve(config.filesRoot);
  const abs = path.resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new PathError(400, '경로가 올바르지 않아요.');
  // Follow links: the real place must be inside too. For something not made yet (a new folder, an upload),
  // the nearest folder that exists is checked, so a linked folder can't lead a new file outside.
  let probe = abs;
  for (;;) {
    try {
      const real = fs.realpathSync.native(probe);
      const r = rootReal();
      if (real !== r && !real.startsWith(r + path.sep)) throw new PathError(403, '접근할 수 없는 위치예요.');
      break;
    } catch (err) {
      if (err instanceof PathError) throw err;
      const up = path.dirname(probe);
      if (up === probe || probe === root) break; // reached the top: the lexical check above is enough
      probe = up;
    }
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
  mkdir: '여기에 새 폴더를 만들 권한이 없어요.',
  rename: '이름을 바꿀 권한이 없어요.',
  move: '옮길 권한이 없어요.',
  delete: '삭제할 권한이 없어요.',
  share: '공유 링크를 만들 권한이 없어요.',
};

export function assertCan(user: User, rel: string, perm: Perm): void {
  assertAccess(user, rel);
  // The list of everyone's 컨테이너 only ever holds the containers themselves.
  if (rel === CONTAINER_DIR && perm !== 'list' && perm !== 'open' && perm !== 'download' && perm !== 'zip') {
    throw new PathError(403, '컨테이너 목록에는 직접 넣거나 바꿀 수 없어요. 각자의 컨테이너 안에서 해 주세요.');
  }
  if (!can(user, rel, perm)) throw new PathError(403, NO_PERM[perm]);
}

// ------------------------------------------------------------ ownership

export function setOwner(rel: string, userId: number, size = 0): void {
  db.prepare('INSERT OR REPLACE INTO file_owners (path, user_id, at, size) VALUES (?, ?, ?, ?)').run(rel, userId, Date.now(), size);
}

/** A deleted item (and everything inside it) no longer belongs to anyone or counts toward a quota. */
export function forgetOwners(rel: string): void {
  for (const t of ['file_owners', 'media_index']) db.prepare(`DELETE FROM ${t} WHERE ${UNDER}`).run(...under(rel));
}

/**
 * SQL for "this path or anything under it", with under(rel) as its values. (Not LIKE: that takes "photos" and
 * "Photos" for the same, which on the NAS are two folders. "0" is the character right after "/".)
 */
export const UNDER = '(path = ? OR (path > ? AND path < ?))';
export const under = (rel: string): [string, string, string] => [rel, `${rel}/`, `${rel}0`];

const ownerOf = (rel: string) => (db.prepare('SELECT user_id FROM file_owners WHERE path = ?').get(rel) as { user_id: number } | undefined)?.user_id;

/** Paths (of the given ones) this user uploaded or created. */
export function ownedSet(userId: number, rels: string[]): Set<string> {
  if (!rels.length) return new Set();
  const rows = db
    .prepare('SELECT path FROM file_owners WHERE user_id = ? AND path IN (SELECT value FROM json_each(?))')
    .all(userId, JSON.stringify(rels)) as { path: string }[];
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

const OWN_ONLY: Record<ChangePerm, string> = {
  rename: '내가 올린 파일만 이름을 바꿀 수 있어요.',
  move: '내가 올린 파일만 옮길 수 있어요.',
  delete: '내가 올린 파일만 삭제할 수 있어요.',
};

/** Rename, move or delete: the permission, and when it is "own files only", ownership. */
export function assertChange(user: User, rel: string, perm: ChangePerm): void {
  assertCan(user, rel, perm);
  // The CDN folder is picked in the settings only: outside links depend on it, so nobody renames, moves or deletes it here.
  if (config.cdnFolder && rel === config.cdnFolder) {
    throw new PathError(403, 'CDN 폴더 자체는 이름을 바꾸거나 옮기거나 지울 수 없어요. 다른 폴더를 쓰려면 관리 → 설정에서 바꿔 주세요.');
  }
  // A container's name is its owner's id: even an admin can't rename or move it (deleting it stays possible).
  if (perm !== 'delete' && isContainerRoot(rel)) throw new PathError(403, '컨테이너 자체는 이름을 바꾸거나 옮길 수 없어요.');
  if (user.role === 'admin') return;
  if (isContainerRoot(rel)) throw new PathError(403, '컨테이너 자체는 바꾸거나 지울 수 없어요. 안에 있는 것만 돼요.');
  // A folder the admin opened to this member (or their group) is shared with others: only what is inside it may change.
  if (effectiveGrants(user.id).some((g) => g.path === rel)) {
    throw new PathError(403, '관리자가 열어 준 폴더 자체는 이름을 바꾸거나 옮기거나 지울 수 없어요. 안에 있는 것만 돼요.');
  }
  const g = grantFor(user, rel);
  if (g?.ownOnly && !owns(user.id, rel)) {
    throw new PathError(403, OWN_ONLY[perm]);
  }
  // Moving or deleting a folder takes along everything in it: also what the admin hid from them or keeps from being changed.
  if (perm !== 'rename') {
    for (const inner of effectiveGrants(user.id)) {
      if (!inner.path.startsWith(`${rel}/`)) continue;
      if (!inner.perms.includes(perm) || (inner.ownOnly && !owns(user.id, inner.path))) {
        throw new PathError(403, `이 폴더 안에 내가 ${perm === 'move' ? '옮길' : '지울'} 수 없는 것이 있어서 통째로는 안 돼요. 안에 있는 것을 하나씩 해 주세요.`);
      }
    }
  }
}

/**
 * Putting other contents into an existing file: allowed for who may put files there, on their own files, or on others'
 * when they may delete those (for everyone else there the old contents are gone just the same).
 */
export function assertReplace(user: User, rel: string): void {
  assertCan(user, rel.split('/').slice(0, -1).join('/'), 'upload');
  assertCan(user, rel, 'open');
  if (user.role !== 'admin' && ownerOf(rel) !== user.id) assertChange(user, rel, 'delete');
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
    return entryAt(absPath(rel), rel, name);
  } catch {
    return null;
  }
}

function entryAt(abs: string, rel: string, name: string): Entry | null {
  try {
    const st = fs.statSync(abs);
    const isDir = st.isDirectory();
    if (!isDir && !st.isFile()) return null;
    let count: number | undefined;
    if (isDir) {
      try {
        count = fs.readdirSync(abs).filter((n) => !isHiddenName(n)).length;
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
  const dir = absPath(rel);
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => !isHiddenName(d.name))
    .map((d) => {
      const child = rel ? `${rel}/${d.name}` : d.name;
      // Only a link can lead outside the files root; anything else is where its folder is.
      return d.isFile() || d.isDirectory() ? entryAt(path.join(dir, d.name), child, d.name) : statEntry(child, d.name);
    })
    .filter((e): e is Entry => e !== null);
}

/** "name (1).ext" style free name in a folder. */
export function freeName(dirAbs: string, name: string): string {
  if (!fs.existsSync(path.join(dirAbs, name))) return name;
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let i = 1; i < 10_000; i++) {
    const tail = ` (${i})${ext}`;
    const candidate = Buffer.byteLength(base + tail) > NAME_BYTES ? fitName(base + ext, NAME_BYTES - 7).slice(0, -ext.length || undefined) + tail : base + tail;
    if (!fs.existsSync(path.join(dirAbs, candidate))) return candidate;
  }
  throw new PathError(409, '같은 이름이 너무 많아요.');
}

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
/** "제주 여행" -> "ㅈㅈ ㅇㅎ" (first consonants), so "ㅈㅈㅇㅎ"-style typing finds it. */
const chosung = (s: string) =>
  [...s].map((ch) => {
    const c = ch.charCodeAt(0) - 0xac00;
    return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch;
  }).join('');

/**
 * `*` = any run of characters, `?` = exactly one; the whole name has to fit.
 * Done by hand rather than as a regular expression: a typed pattern like "*a*a*a*a*b" must not be able
 * to make the server think for minutes (this is at worst pattern length x name length).
 */
function globMatch(pattern: string[], text: string[]): boolean {
  let p = 0;
  let t = 0;
  let star = -1;
  let mark = 0;
  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === '?' || pattern[p] === text[t])) {
      p++;
      t++;
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p++;
      mark = t;
    } else if (star !== -1) {
      p = star + 1;
      t = ++mark;
    } else return false;
  }
  while (p < pattern.length && pattern[p] === '*') p++;
  return p === pattern.length;
}

/**
 * Turns what was typed into a scorer for file names (0 = no match, higher = closer).
 * - several words: every word must be in the name ("제주 2026")
 * - `*` (anything) and `?` (one character) match the whole name ("*.zip", "IMG_????.jpg")
 * - only first consonants ("ㅈㅈㅇㅎ") match the Korean initials
 * Case and Unicode form (macOS stores Korean decomposed) don't matter.
 */
export function nameMatcher(query: string): ((name: string) => number) | null {
  const terms = query.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!terms.length) return null;
  const tests = terms.map((t) => {
    if (/[*?]/.test(t)) {
      const pattern = [...t.replace(/\*+/g, '*')];
      return (n: string) => (globMatch(pattern, [...n]) ? 2 : 0);
    }
    if ([...t].every((ch) => CHO.includes(ch))) return (n: string) => (chosung(n).includes(t) || n.includes(t) ? 1 : 0);
    return (n: string) => (n === t ? 4 : n.startsWith(t) ? 3 : n.includes(t) ? 2 : 0);
  });
  return (name) => {
    const n = name.normalize('NFC').toLowerCase();
    let score = 0;
    for (const test of tests) {
      const s = test(n);
      if (!s) return 0;
      score += s;
    }
    return score;
  };
}

export interface SearchResult {
  entries: Entry[];
  /** Why the list may be incomplete: it hit the result limit, or the time allowed on a very large tree. */
  more: 'limit' | 'time' | null;
}

/**
 * Recursive name search, only ever inside what this user may list:
 * a member's granted folders and their own 컨테이너; everything for an admin.
 * Reads folders without blocking the server (other people's downloads keep going while it looks),
 * nearest folders first, and says so when it had to stop early.
 */
/** Is it worth asking the disk about a file of this kind? */
const kindMay = (want: string, is: Kind) => is === want || (want === 'doc' && (is === 'pdf' || is === 'text'));

export interface SearchFilter {
  kind?: string;
  /** Changed at or after this time (ms). */
  since?: number;
  minSize?: number;
  maxSize?: number;
}
export async function search(user: User, query: string, filter: SearchFilter = {}, limit = 300): Promise<SearchResult> {
  const { kind, since = 0, minSize = 0, maxSize = Infinity } = filter;
  const sized = minSize > 0 || maxSize < Infinity;
  // Without words a filter is enough ("every video over 1 GB").
  const match = nameMatcher(query) ?? (kind || since || sized ? () => 1 : null);
  const fits = (e: Entry) => (!kind || e.kind === kind || (kind === 'doc' && (e.kind === 'pdf' || e.kind === 'text'))) && e.mtime >= since && (!sized || (e.kind !== 'folder' && e.size >= minSize && e.size <= maxSize));
  if (!match) return { entries: [], more: null };
  const roots = allowedRoots(user) ?? [''];
  const out: { e: Entry; score: number }[] = [];
  const deadline = Date.now() + 8000;
  let more: SearchResult['more'] = null;
  const queue: { rel: string; depth: number }[] = [];
  for (const r of roots) {
    // A granted folder (or the 컨테이너) can itself be what they are looking for.
    if (r) {
      const name = r.split('/').pop()!;
      const score = match(name);
      const e = score ? statEntry(r, name) : null;
      if (e && fits(e)) out.push({ e, score });
    }
    queue.push({ rel: r, depth: 0 });
  }
  const visit = async ({ rel, depth }: { rel: string; depth: number }) => {
    let dirents: fs.Dirent[];
    try {
      dirents = await fs.promises.readdir(absPath(rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of dirents) {
      if (isHiddenName(d.name)) continue;
      const childRel = rel ? `${rel}/${d.name}` : d.name;
      if (!canAccess(user, childRel)) continue; // a hidden sub-folder: not listed, not searched
      const score = match(d.name);
      if (score) {
        if (out.length >= limit) {
          more = 'limit';
          return;
        }
        const e = kind && !d.isSymbolicLink() && !kindMay(kind, kindOf(d.name, d.isDirectory())) ? null : statEntry(childRel, d.name);
        if (e && fits(e)) out.push({ e, score });
      }
      if (d.isDirectory() && depth < 24) queue.push({ rel: childRel, depth: depth + 1 });
    }
  };
  while (queue.length && !more) {
    if (Date.now() > deadline) {
      more = 'time';
      break;
    }
    await Promise.all(queue.splice(0, 8).map(visit));
  }
  const words = !!nameMatcher(query);
  const entries = out.sort((a, b) => b.score - a.score || (words ? 0 : b.e.mtime - a.e.mtime) || a.e.name.localeCompare(b.e.name, 'ko')).map((x) => x.e);
  return { entries, more };
}

/**
 * A folder's whole size without blocking the server, or complete = false when it holds more than maxFiles
 * entries (then the count stopped early). For limits that must not be slipped past by a very big folder.
 */
export async function dirSizeFull(abs: string, maxFiles = 1_000_000): Promise<{ bytes: number; complete: boolean }> {
  let bytes = 0;
  let left = maxFiles;
  const walk = async (dir: string): Promise<void> => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (left-- <= 0) return;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) {
        try {
          bytes += (await fs.promises.stat(p)).size;
        } catch {
          // vanished
        }
      }
    }
  };
  await walk(abs);
  return { bytes, complete: left >= 0 };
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
