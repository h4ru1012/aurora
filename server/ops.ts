// Moving, trashing and zipping files.
import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import yazl from 'yazl';
import { config } from './config.ts';
import { db, type TrashItem } from './db.ts';
import { absPath, dirSize, freeName, internalPath, isHiddenName, PathError } from './files.ts';
import { randomId } from './util.ts';

const TRASH = internalPath('trash');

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

/** Moves items into a folder; returns the new relative paths. Name clashes get " (1)". */
export function moveInto(rels: string[], destRel: string): string[] {
  const destAbs = absPath(destRel);
  if (!fs.statSync(destAbs).isDirectory()) throw new PathError(400, '옮길 곳이 폴더가 아니에요.');
  const out: string[] = [];
  for (const rel of rels) {
    if (!rel) throw new PathError(400, '최상위는 옮길 수 없어요.');
    if (destRel === rel || destRel.startsWith(rel + '/')) throw new PathError(400, '폴더를 자기 안으로 옮길 수 없어요.');
    const src = absPath(rel);
    const name = path.basename(src);
    if (path.dirname(src) === destAbs) {
      out.push(rel);
      continue; // already there
    }
    const finalName = freeName(destAbs, name);
    moveFs(src, path.join(destAbs, finalName));
    out.push(destRel ? `${destRel}/${finalName}` : finalName);
  }
  return out;
}

export function trashItems(rels: string[], userId: number): number {
  fs.mkdirSync(TRASH, { recursive: true });
  let n = 0;
  for (const rel of rels) {
    if (!rel) throw new PathError(400, '최상위는 지울 수 없어요.');
    const src = absPath(rel);
    const st = fs.statSync(src);
    const id = randomId(12);
    const size = st.isDirectory() ? dirSize(src) : st.size;
    moveFs(src, path.join(TRASH, id));
    db.prepare(
      'INSERT INTO trash (id, original_path, name, is_dir, size, deleted_by, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, rel, path.basename(src), st.isDirectory() ? 1 : 0, size, userId, Date.now());
    n++;
  }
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
    fs.mkdirSync(parentAbs, { recursive: true });
    const name = freeName(parentAbs, item.name);
    moveFs(path.join(TRASH, id), path.join(parentAbs, name));
    db.prepare('DELETE FROM trash WHERE id = ?').run(id);
    restored.push(parentRel ? `${parentRel}/${name}` : name);
  }
  return restored;
}

export function purgeTrash(ids: string[] | 'all'): number {
  const items = ids === 'all' ? listTrash() : ids.map((id) => db.prepare('SELECT * FROM trash WHERE id = ?').get(id) as TrashItem | undefined).filter((x): x is TrashItem => !!x);
  for (const item of items) {
    fs.rmSync(path.join(TRASH, item.id), { recursive: true, force: true });
    db.prepare('DELETE FROM trash WHERE id = ?').run(item.id);
  }
  return items.length;
}

export function purgeOldTrash(): number {
  const cutoff = Date.now() - config.trashDays * 86_400_000;
  const ids = (db.prepare('SELECT id FROM trash WHERE deleted_at < ?').all(cutoff) as { id: string }[]).map((r) => r.id);
  return ids.length ? purgeTrash(ids) : 0;
}

/**
 * Streams a zip of files/folders. Stored without compression: photos and videos
 * don't shrink, and the NAS CPU stays free.
 */
export function makeZip(items: { abs: string; name: string; rel?: string }[], allow?: (rel: string) => boolean): Readable {
  const zip = new yazl.ZipFile();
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
  const addDir = (abs: string, inZip: string, rel?: string) => {
    const entries = fs
      .readdirSync(abs, { withFileTypes: true })
      .filter((e) => !isHiddenName(e.name) && !(e.isDirectory() && rel !== undefined && allow && !allow(`${rel}/${e.name}`)));
    if (entries.length === 0) zip.addEmptyDirectory(inZip);
    for (const e of entries) {
      const child = path.join(abs, e.name);
      if (e.isDirectory()) addDir(child, `${inZip}/${e.name}`, rel === undefined ? undefined : `${rel}/${e.name}`);
      else if (e.isFile()) zip.addFile(child, `${inZip}/${e.name}`, { compress: false });
    }
  };
  for (const it of items) {
    const st = fs.statSync(it.abs);
    const name = unique(it.name);
    if (st.isDirectory()) addDir(it.abs, name, it.rel);
    else zip.addFile(it.abs, name, { compress: false });
  }
  zip.end();
  return zip.outputStream as Readable;
}
