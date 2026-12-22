// Copying files and folders, and unpacking a zip on the NAS. Both build the result in the hidden folder first and move
// it into place when it is whole, so nobody ever sees half of it and a stop in between leaves nothing behind.
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import { config } from './config.ts';
import { db } from './db.ts';
import { absPath, freeName, incomingName, internalPath, isHiddenName, PathError, setOwner } from './files.ts';
import type { Job } from './jobs.ts';
import { addFolderSize } from './limits.ts';
import { newAt } from './ops.ts';
import { randomId } from './util.ts';

const WORK = internalPath('work');
// Whatever a stopped server left half done.
fs.rmSync(WORK, { recursive: true, force: true });

/** What was made, with its place inside the result ('' = the result itself). */
type Made = { inner: string; size: number }[];

/** A temporary place that is gone afterwards, whatever happens. */
async function inWork<T>(f: (tmp: string) => Promise<T>): Promise<T> {
  const tmp = path.join(WORK, randomId(12));
  fs.mkdirSync(WORK, { recursive: true });
  try {
    return await f(tmp);
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
}

/** Moves the finished thing to its folder under a free name; everything in it belongs to `userId`. */
async function place(tmp: string, destRel: string, name: string, made: Made, userId: number): Promise<string> {
  const destAbs = absPath(destRel);
  const free = freeName(destAbs, name);
  const to = path.join(destAbs, free);
  try {
    fs.renameSync(tmp, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    await fs.promises.cp(tmp, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
  }
  const rel = destRel ? `${destRel}/${free}` : free;
  newAt(rel);
  db.exec('BEGIN');
  try {
    for (const m of made) setOwner(m.inner ? `${rel}/${m.inner}` : rel, userId, m.size);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  addFolderSize(rel, made.reduce((n, m) => n + m.size, 0));
  return rel;
}

export function assertDiskRoom(bytes: number): void {
  const disk = fs.statfsSync(config.filesRoot);
  if (disk.bavail * disk.bsize < bytes + 512 * 1024 ** 2) throw new PathError(507, 'NAS 저장 공간이 부족해요.');
}

/** One file, a piece at a time so it can be stopped and says how far it is; at once where the disk can share the data (btrfs). */
async function copyFile(from: string, to: string, st: fs.Stats, job: Job): Promise<void> {
  try {
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_FICLONE_FORCE);
    job.done += st.size;
  } catch {
    const count = new Transform({
      transform(b: Buffer, _e, cb) {
        job.done += b.length;
        cb(null, b);
      },
    });
    await pipeline(fs.createReadStream(from, { highWaterMark: 1024 * 1024 }), count, fs.createWriteStream(to), { signal: job.stop.signal });
  }
  await fs.promises.utimes(to, st.atime, st.mtime).catch(() => {});
}

/** Copies rel into destRel. `allow`: leaves out what this person may not take (as a zip does). */
export async function copyInto(rel: string, destRel: string, userId: number, job: Job, allow?: (rel: string) => boolean): Promise<string> {
  return inWork(async (tmp) => {
    const made: Made = [];
    const walk = async (from: string, to: string, inner: string): Promise<void> => {
      job.stop.signal.throwIfAborted();
      const st = await fs.promises.stat(from);
      if (!st.isDirectory()) {
        await copyFile(from, to, st, job);
        made.push({ inner, size: st.size });
        return;
      }
      await fs.promises.mkdir(to);
      made.push({ inner, size: 0 });
      for (const e of await fs.promises.readdir(from, { withFileTypes: true })) {
        if (isHiddenName(e.name) || !(e.isFile() || e.isDirectory())) continue;
        const next = inner ? `${inner}/${e.name}` : e.name;
        if (allow && !allow(`${rel}/${next}`)) continue;
        await walk(path.join(from, e.name), path.join(to, e.name), next);
      }
      await fs.promises.utimes(to, st.atime, st.mtime).catch(() => {});
    };
    await walk(absPath(rel), tmp, '');
    return place(tmp, destRel, rel.split('/').pop()!, made, userId);
  });
}

// ------------------------------------------------------------------ zip

/** Names in zips made by Windows in Korea are in the old encoding unless the zip says otherwise. */
function entryName(e: yauzl.Entry): string {
  const raw = e.fileName as unknown as Buffer;
  if (!(e.generalPurposeBitFlag & 0x800)) {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(raw);
    } catch {
      return new TextDecoder('euc-kr').decode(raw);
    }
  }
  return raw.toString('utf8');
}

interface Item {
  entry: yauzl.Entry;
  parts: string[];
  dir: boolean;
}
const MAX_ENTRIES = 100_000;

const openZip = (abs: string) =>
  new Promise<yauzl.ZipFile>((ok, no) =>
    // decodeStrings off: the names are read above, and checked here rather than by yauzl.
    yauzl.open(abs, { lazyEntries: true, autoClose: false, decodeStrings: false }, (err, z) => (err ? no(new PathError(400, '열 수 없는 zip 이에요. 파일이 깨졌거나 zip 이 아니에요.')) : ok(z))),
  );

/** What is in the zip: safe names only (nothing can land outside the new folder), and how big it says it will be. */
async function listZip(z: yauzl.ZipFile): Promise<{ items: Item[]; bytes: number }> {
  if (z.entryCount > MAX_ENTRIES) throw new PathError(413, 'zip 안에 파일이 너무 많아요.');
  const items: Item[] = [];
  let bytes = 0;
  await new Promise<void>((ok, no) => {
    z.on('error', () => no(new PathError(400, '열 수 없는 zip 이에요. 파일이 깨졌어요.')));
    z.on('end', () => ok());
    z.on('entry', (entry: yauzl.Entry) => {
      try {
        const name = entryName(entry).replaceAll('\\', '/');
        const parts = name.split('/').filter((p) => p && p !== '.');
        const link = ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000;
        // A Mac's own leftovers, hidden names and links are left out.
        if (parts.length && !parts.includes('..') && !link && parts[0] !== '__MACOSX' && !parts.some(isHiddenName)) {
          if (entry.generalPurposeBitFlag & 1) throw new PathError(400, '비밀번호가 걸린 zip 은 풀 수 없어요. 내려받아서 풀어 주세요.');
          items.push({ entry, parts: parts.map(incomingName), dir: name.endsWith('/') });
          bytes += entry.uncompressedSize;
        }
        z.readEntry();
      } catch (err) {
        no(err as Error);
      }
    });
    z.readEntry();
  });
  return { items, bytes };
}

/** Unpacks rel into a new folder beside it, named like the zip. `check` may refuse once the size is known. */
export async function unzip(rel: string, userId: number, job: Job, check: (bytes: number) => void): Promise<string> {
  const z = await openZip(absPath(rel));
  try {
    const { items, bytes } = await listZip(z);
    if (!items.length) throw new PathError(400, '풀 것이 없는 zip 이에요.');
    check(bytes);
    assertDiskRoom(bytes);
    job.total = bytes;
    return await inWork(async (tmp) => {
      const made = new Map<string, number>([['', 0]]);
      fs.mkdirSync(tmp);
      const mkdirs = async (parts: string[]) => {
        for (let i = 1; i <= parts.length; i++) {
          const inner = parts.slice(0, i).join('/');
          if (made.has(inner)) continue;
          await fs.promises.mkdir(path.join(tmp, inner), { recursive: true });
          made.set(inner, 0);
        }
      };
      for (const { entry, parts, dir } of items) {
        job.stop.signal.throwIfAborted();
        if (dir) {
          await mkdirs(parts);
          continue;
        }
        await mkdirs(parts.slice(0, -1));
        const parent = parts.slice(0, -1).join('/');
        const name = freeName(path.join(tmp, parent), parts[parts.length - 1]); // two names that became the same
        const inner = parent ? `${parent}/${name}` : name;
        // yauzl stops an entry that turns out longer than the zip said, so `check` can't be fooled.
        const src = await new Promise<NodeJS.ReadableStream>((ok, no) => z.openReadStream(entry, (err, s) => (err ? no(new PathError(400, '이 zip 의 압축 방식은 풀 수 없어요. 내려받아서 풀어 주세요.')) : ok(s))));
        const count = new Transform({
          transform(b: Buffer, _e, cb) {
            job.done += b.length;
            cb(null, b);
          },
        });
        try {
          await pipeline(src, count, fs.createWriteStream(path.join(tmp, inner), { flags: 'wx' }), { signal: job.stop.signal });
        } catch (err) {
          if (job.stop.signal.aborted || (err as NodeJS.ErrnoException).syscall) throw err;
          throw new PathError(400, `zip 이 깨졌어요. (${name})`);
        }
        const when = entry.getLastModDate();
        if (!Number.isNaN(when.getTime())) await fs.promises.utimes(path.join(tmp, inner), when, when).catch(() => {});
        made.set(inner, entry.uncompressedSize);
      }
      const parent = rel.split('/').slice(0, -1).join('/');
      const name = rel.split('/').pop()!.replace(/\.zip$/i, '') || 'zip';
      return place(tmp, parent, name, [...made].map(([inner, size]) => ({ inner, size })), userId);
    });
  } finally {
    z.close();
  }
}
