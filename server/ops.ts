// Moving, trashing and zipping files.
import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import yazl from 'yazl';
import { config } from './config.ts';
import { db, type TrashItem } from './db.ts';
import { absPath, dirSize, forgetOwners, freeName, internalPath, isHiddenName, PathError, UNDER, under } from './files.ts';
import { bumpGrants } from './groups.ts';
import { randomId } from './util.ts';

const TRASH = internalPath('trash');

/** What is written down about one item, all of it or nothing: one write to the disk instead of one for each line. */
export function together<T>(fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw err;
  }
}

/** For long lists: called between items, it lets everybody else's requests in now and then. */
export function breather(): () => Promise<void> {
  let since = Date.now();
  return async () => {
    if (Date.now() - since < 40) return;
    await new Promise((r) => setImmediate(r));
    since = Date.now();
  };
}

/** rename, or copy + delete when source and target are on different mounts. */
export function moveFs(from: string, to: string): void {
  try {
    fs.renameSync(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

/**
 * Something new is about to be at this path (its name was free). Links, owners and icons that still name it are left
 * from something that was deleted there on the NAS itself: they must not open or claim the new one.
 */
export function newAt(rel: string): void {
  db.prepare(`DELETE FROM shares WHERE trash_id IS NULL AND ${UNDER}`).run(...under(rel));
  db.prepare(`DELETE FROM folder_icons WHERE ${UNDER}`).run(...under(rel));
  forgetOwners(rel);
}

/** Makes the folders on the way to `rel` that aren't there yet; each is new, whatever had its name before. */
export function makeFolders(rel: string, onMade?: (rel: string) => void): void {
  let at = '';
  for (const part of rel.split('/').filter(Boolean)) {
    at = at ? `${at}/${part}` : part;
    if (fs.existsSync(absPath(at))) continue;
    fs.mkdirSync(absPath(at), { recursive: true });
    newAt(at);
    onMade?.(at);
  }
}

export function assertMovable(rels: string[], destRel: string): void {
  if (!fs.statSync(absPath(destRel)).isDirectory()) throw new PathError(400, '옮길 곳이 폴더가 아니에요.');
  for (const rel of rels) {
    if (!rel) throw new PathError(400, '최상위는 옮길 수 없어요.');
    if (destRel === rel || destRel.startsWith(rel + '/')) throw new PathError(400, '폴더를 자기 안으로 옮길 수 없어요.');
  }
}

/**
 * Moves items into a folder; returns the new relative paths. Name clashes get " (1)". onMoved is called after
 * each one, so what points at it is kept right even if a later one can't be moved.
 */
export function moveInto(rels: string[], destRel: string, onMoved?: (from: string, to: string) => void): string[] {
  assertMovable(rels, destRel);
  const destAbs = absPath(destRel);
  const out: string[] = [];
  for (const rel of rels) {
    const src = absPath(rel);
    const name = path.basename(src);
    if (path.dirname(src) === destAbs) {
      out.push(rel);
      continue; // already there
    }
    const finalName = freeName(destAbs, name);
    moveFs(src, path.join(destAbs, finalName));
    const to = destRel ? `${destRel}/${finalName}` : finalName;
    out.push(to);
    together(() => onMoved?.(rel, to));
  }
  return out;
}

/** keepLinks: something takes its place right away (overwriting), so links stay with the path. */
export function trashItems(rels: string[], userId: number, onTrashed?: (rel: string) => void, keepLinks = false): number {
  fs.mkdirSync(TRASH, { recursive: true });
  let n = 0;
  for (const rel of rels) {
    if (!rel) throw new PathError(400, '최상위는 지울 수 없어요.');
    const src = absPath(rel);
    const st = fs.statSync(src);
    const id = randomId(12);
    const size = st.isDirectory() ? dirSize(src) : st.size;
    moveFs(src, path.join(TRASH, id));
    together(() => {
      db.prepare(
        'INSERT INTO trash (id, original_path, name, is_dir, size, deleted_by, deleted_at, owners_kept) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      ).run(id, rel, path.basename(src), st.isDirectory() ? 1 : 0, size, userId, Date.now());
      // Whose it was (and everything in it), so restoring gives it back to them and not to who deleted it.
      db.prepare(
        `INSERT INTO trash_owners (trash_id, path, user_id, at, size) SELECT ?, substr(path, ?), user_id, at, size FROM file_owners WHERE ${UNDER}`,
      ).run(id, [...rel].length + 1, ...under(rel));
      if (!keepLinks) db.prepare(`UPDATE shares SET trash_id = ?, trash_rel = substr(path, ?) WHERE trash_id IS NULL AND ${UNDER}`).run(id, [...rel].length + 1, ...under(rel));
      onTrashed?.(rel);
    });
    n++;
  }
  return n;
}
/**
 * The same for a long list, without holding everyone else up. Others may change things meanwhile, so each is looked at
 * again when its turn comes (`still`: false = leave it); what is gone by then is passed over.
 */
export async function trashMany(rels: string[], userId: number, still: (rel: string) => boolean, onTrashed: (rel: string) => void): Promise<number> {
  const pause = breather();
  let n = 0;
  let gone: unknown = null;
  for (const rel of rels) {
    await pause();
    try {
      if (still(rel)) n += trashItems([rel], userId, onTrashed);
    } catch (err) {
      const e = err as NodeJS.ErrnoException;
      if (e.code !== 'ENOENT' && !(err instanceof PathError && err.code === 404)) throw err;
      gone = err;
    }
  }
  if (gone && !n) throw gone;
  return n;
}

/** Everything in the trash, or only what this person deleted. */
export function listTrash(deletedBy?: number): TrashItem[] {
  return (
    deletedBy === undefined
      ? db.prepare('SELECT * FROM trash ORDER BY deleted_at DESC').all()
      : db.prepare('SELECT * FROM trash WHERE deleted_by = ? ORDER BY deleted_at DESC').all(deletedBy)
  ) as unknown as TrashItem[];
}

/** Back to the original folder (recreated if needed), with a free name. */
export function restoreTrash(ids: string[]): string[] {
  const restored: string[] = [];
  for (const id of ids) {
    const item = db.prepare('SELECT * FROM trash WHERE id = ?').get(id) as TrashItem | undefined;
    if (!item) continue;
    const parentRel = item.original_path.split('/').slice(0, -1).join('/');
    const parentAbs = absPath(parentRel);
    makeFolders(parentRel);
    const name = freeName(parentAbs, item.name);
    moveFs(path.join(TRASH, id), path.join(parentAbs, name));
    const rel = parentRel ? `${parentRel}/${name}` : name;
    together(() => {
      newAt(rel);
      db.prepare("UPDATE shares SET path = ? || trash_rel, trash_id = NULL, trash_rel = NULL WHERE trash_id = ?").run(rel, id);
      db.prepare('INSERT OR REPLACE INTO file_owners (path, user_id, at, size) SELECT ? || path, user_id, at, size FROM trash_owners WHERE trash_id = ?').run(rel, id);
      db.prepare('DELETE FROM trash_owners WHERE trash_id = ?').run(id);
      db.prepare('DELETE FROM trash WHERE id = ?').run(id);
    });
    restored.push(rel);
  }
  return restored;
}

export async function purgeTrash(ids: string[] | 'all'): Promise<number> {
  const items = ids === 'all' ? listTrash() : ids.map((id) => db.prepare('SELECT * FROM trash WHERE id = ?').get(id) as TrashItem | undefined).filter((x): x is TrashItem => !!x);
  let n = 0;
  for (const item of items) {
    // Out of reach first: nobody can put back something that is half deleted.
    const at = path.join(TRASH, item.id);
    const going = `${at}.gone`;
    if (fs.existsSync(at)) fs.renameSync(at, going);
    await fs.promises.rm(going, { recursive: true, force: true });
    if (!db.prepare('SELECT 1 FROM trash WHERE id = ?').get(item.id)) continue; // put back or deleted by someone else meanwhile
    together(() => {
      db.prepare('DELETE FROM trash_owners WHERE trash_id = ?').run(item.id);
      db.prepare('DELETE FROM shares WHERE trash_id = ?').run(item.id);
      db.prepare('DELETE FROM trash WHERE id = ?').run(item.id);
      // Gone for good, and nothing else has its place: a new folder of that name starts without the old one's permissions.
      let there = true;
      try {
        there = fs.existsSync(absPath(item.original_path));
      } catch {
        // can't tell: leave them
      }
      if (!there) {
        newAt(item.original_path);
        for (const t of ['user_folders', 'group_folders', 'favorites']) db.prepare(`DELETE FROM ${t} WHERE ${UNDER}`).run(...under(item.original_path));
      }
    });
    n++;
  }
  if (n) bumpGrants();
  return n;
}

/** One that can't be deleted doesn't keep the others: `failed` hears about it, and it is tried again the next time. */
export async function purgeOldTrash(failed?: (err: Error) => void): Promise<number> {
  const cutoff = Date.now() - config.trashDays * 86_400_000;
  const ids = (db.prepare('SELECT id FROM trash WHERE deleted_at < ?').all(cutoff) as { id: string }[]).map((r) => r.id);
  let n = 0;
  for (const id of ids) {
    try {
      n += await purgeTrash([id]);
    } catch (err) {
      failed?.(err as Error);
    }
  }
  return n;
}

/**
 * A zip being written, as a stream to send. A file that can't be read ends the stream with an error (yazl's own
 * 'error' event would otherwise stop the whole server), and a visitor who leaves closes the file being read.
 */
export function newZip() {
  const zip = new yazl.ZipFile();
  const out = zip.outputStream as Readable;
  let reading: fs.ReadStream | null = null;
  zip.on('error', (err: Error) => out.destroy(err));
  out.on('error', () => {}); // whoever sends it hears about it too; this only keeps an early one from being unheard
  out.on('close', () => reading?.destroy());
  /** The file is opened only when its turn comes, and goes in as it is then (it may grow while the zip is made). */
  const addFile = (abs: string, name: string, st: fs.Stats, compress = false) =>
    zip.addReadStreamLazy(name, { compress, mtime: st.mtime, mode: st.mode }, (cb) => {
      if (out.destroyed) return; // nobody is waiting for it any more
      reading = fs.createReadStream(abs);
      reading.on('error', (err) => out.destroy(err));
      cb(null, reading);
    });
  return { zip, out, addFile };
}

/**
 * Streams a zip of files/folders. Stored without compression: photos and videos
 * don't shrink, and the NAS CPU stays free.
 */
export function makeZip(items: { abs: string; name: string; rel?: string }[], allow?: (rel: string) => boolean): Readable {
  const { zip, out, addFile } = newZip();
  const used = new Set<string>();
  const unique = (name: string) => {
    let n = name;
    for (let i = 1; used.has(n.toLowerCase()); i++) {
      const ext = path.extname(name);
      n = `${name.slice(0, name.length - ext.length)} (${i})${ext}`;
    }
    used.add(n.toLowerCase());
    return n;
  };
  // allow: a member's zip leaves out sub-folders hidden from them.
  // Folders are read a little at a time, so a big one doesn't keep everyone else waiting.
  const addDir = async (abs: string, inZip: string, rel?: string): Promise<void> => {
    const entries = (await fs.promises.readdir(abs, { withFileTypes: true })).filter(
      (e) => !isHiddenName(e.name) && !(e.isDirectory() && rel !== undefined && allow && !allow(`${rel}/${e.name}`)),
    );
    if (entries.length === 0) zip.addEmptyDirectory(inZip);
    for (const e of entries) {
      if (out.destroyed) return;
      const child = path.join(abs, e.name);
      if (e.isDirectory()) await addDir(child, `${inZip}/${e.name}`, rel === undefined ? undefined : `${rel}/${e.name}`);
      else if (e.isFile()) {
        const st = await fs.promises.stat(child).catch(() => null);
        if (st) addFile(child, `${inZip}/${e.name}`, st); // else: deleted this very moment
      }
    }
  };
  // Asked for something that isn't there: say so now, not in the middle of the download.
  const top = items.map((it) => ({ ...it, st: fs.statSync(it.abs), name: unique(it.name) }));
  void (async () => {
    for (const it of top) {
      if (it.st.isDirectory()) await addDir(it.abs, it.name, it.rel);
      else addFile(it.abs, it.name, it.st);
    }
    zip.end();
  })().catch((err: Error) => out.destroy(err));
  return out;
}
