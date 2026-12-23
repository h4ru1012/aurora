// 사진: every photo and video the person can open, by the day it was taken. What a file says about itself (EXIF, the
// video's own date) is read once and kept in the database; walking the folders for new and changed ones happens in the
// background, so the page answers at once from what is known.
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { currentUser } from './auth.ts';
import { requireScreen } from './screens.ts';
import { config } from './config.ts';
import { CONTAINER_DIR, containerPath } from './containers.ts';
import { db, type User } from './db.ts';
import { can, isHiddenName, kindOf, UNDER, under } from './files.ts';
import { filesVersionNow } from './limits.ts';
import { takenAt } from './thumbs.ts';

/** "IMG_20260102_131500.jpg", "KakaoTalk_20260102_…", "Screenshot 2026-01-02 …": the day is in the name. */
export function dateInName(name: string): number | null {
  const m = /(?<!\d)(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_. T]+([01]\d|2[0-3])[-_.:]?([0-5]\d)[-_.:]?([0-5]\d)?)?(?!\d)/.exec(name);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 12), +(m[5] ?? 0), +(m[6] ?? 0));
  // "20260231" is not a day; and nothing was taken tomorrow.
  return d.getDate() === +m[3] && d.getTime() < Date.now() + 86_400_000 ? d.getTime() : null;
}

let running: Promise<void> | null = null;
let last = { at: 0, version: -1 };
const MAX_AGE = 30 * 60_000;
const MIN_GAP = 15_000;

async function scan(): Promise<void> {
  const version = filesVersionNow();
  const round = Date.now();
  const known = db.prepare('SELECT mtime, size, read FROM media_index WHERE path = ?');
  const touch = db.prepare('UPDATE media_index SET seen = ? WHERE path = ?');
  const put = db.prepare('INSERT OR REPLACE INTO media_index (path, mtime, size, kind, taken, seen, read) VALUES (?, ?, ?, ?, ?, ?, 0)');
  const fresh: { rel: string; abs: string; mtime: number }[] = [];
  const queue = [''];
  /** Folders that couldn't be looked into: what was known in there stays. */
  const closed: string[] = [];
  while (queue.length) {
    await Promise.all(
      queue.splice(-8).map(async (dir) => {
        const entries = await fs.promises.readdir(path.join(config.filesRoot, dir), { withFileTypes: true }).catch((err: NodeJS.ErrnoException) => {
          // (A folder that went away meanwhile is not closed, it is gone. All of the files gone at once: not plugged in.)
          if (!dir || err.code !== 'ENOENT') closed.push(dir);
          return [];
        });
        for (const e of entries) {
          if (isHiddenName(e.name)) continue;
          const rel = dir ? `${dir}/${e.name}` : e.name;
          if (e.isDirectory()) queue.push(rel);
          if (!e.isFile()) continue;
          const kind = kindOf(e.name, false);
          if (kind !== 'image' && kind !== 'video') continue;
          const abs = path.join(config.filesRoot, rel);
          const st = await fs.promises.stat(abs).catch(() => null);
          if (!st) continue;
          const was = known.get(rel) as { mtime: number; size: number; read: number } | undefined;
          if (was && was.mtime === st.mtimeMs && was.size === st.size) {
            touch.run(round, rel);
            // Stopped before its turn came the last time.
            if (!was.read) fresh.push({ rel, abs, mtime: st.mtimeMs });
          } else {
            // Shown right away by what is quick to know; the file itself is asked below.
            put.run(rel, st.mtimeMs, st.size, kind, Math.round(dateInName(e.name) ?? st.mtimeMs), round);
            fresh.push({ rel, abs, mtime: st.mtimeMs });
          }
        }
      }),
    );
  }
  if (!closed.includes('')) {
    const keep = db.prepare(`UPDATE media_index SET seen = ? WHERE ${UNDER}`);
    for (const dir of closed) keep.run(round, ...under(dir));
    db.prepare('DELETE FROM media_index WHERE seen < ?').run(round);
  }
  last = { at: Date.now(), version };
  // A few at a time, so the disk stays free for people.
  const set = db.prepare('UPDATE media_index SET taken = COALESCE(?, taken), read = 1 WHERE path = ? AND mtime = ?');
  while (fresh.length)
    await Promise.all(
      fresh.splice(0, 4).map(async (f) => {
        const t = await takenAt(f.abs).catch(() => null);
        // Cameras whose clock was never set say 1970 or 2000; those dates help nobody.
        set.run(t && t > Date.UTC(1990, 0, 2) && t < Date.now() + 86_400_000 ? t : null, f.rel, f.mtime);
      }),
    );
}

export function refreshPhotos(): Promise<void> {
  running ??= scan()
    .catch((err: Error) => console.warn(`[Aurora] 사진 목록 만들기 실패: ${err.message}`))
    .finally(() => (running = null));
  return running;
}

interface Row {
  path: string;
  mtime: number;
  size: number;
  kind: string;
  taken: number;
}

/** What belongs on this person's page: what they may open; for an admin not the private 컨테이너 of others. */
function mine(u: User): (p: string) => boolean {
  if (u.role !== 'admin') return (p) => can(u, p, 'list') && can(u, p, 'open');
  const home = containerPath(u);
  return (p) => !p.startsWith(`${CONTAINER_DIR}/`) || (!!home && p.startsWith(`${home}/`));
}

export async function photoRoutes(app: FastifyInstance): Promise<void> {
  // Newest first; `before` = "<taken>|<path>" of the last one shown, `until` = start at this time (jumping to a month).
  app.get<{ Querystring: { before?: string; until?: string; limit?: string; kind?: string } }>('/api/photos', { preHandler: requireScreen('photos') }, async (req) => {
    const age = Date.now() - last.at;
    if (!running && (age > MAX_AGE || (last.version !== filesVersionNow() && age > MIN_GAP))) void refreshPhotos();
    // The very first look: a small NAS is done in a moment.
    if (!last.at && running) await Promise.race([running, new Promise((r) => setTimeout(r, 2500))]);
    const ok = mine(currentUser(req)!);
    const limit = Math.min(Math.max(Number(req.query.limit) || 120, 1), 500);
    const cut = /^(-?\d+)\|(.*)$/s.exec(req.query.before ?? '');
    let taken = cut ? Number(cut[1]) : Number(req.query.until) || Number.MAX_SAFE_INTEGER;
    let from = cut ? cut[2] : '\u{10FFFF}';
    const kind = req.query.kind === 'image' || req.query.kind === 'video' ? req.query.kind : null;
    const q = db.prepare(
      `SELECT path, mtime, size, kind, taken FROM media_index WHERE (taken < ? OR (taken = ? AND path < ?))${kind ? ' AND kind = ?' : ''} ORDER BY taken DESC, path DESC LIMIT 1000`,
    );
    const out: Row[] = [];
    let more = true;
    while (out.length <= limit) {
      const rows = q.all(taken, taken, from, ...(kind ? [kind] : [])) as unknown as Row[];
      for (const r of rows) if (ok(r.path)) out.push(r);
      if (rows.length < 1000) {
        more = false;
        break;
      }
      ({ taken, path: from } = rows[rows.length - 1]);
    }
    const photos = out.slice(0, limit).map((r) => ({ name: r.path.split('/').pop()!, ...r }));
    return { photos, more: more || out.length > limit, indexing: running !== null };
  });

  /** How many in each month, for the jump list. */
  app.get('/api/photos/months', { preHandler: requireScreen('photos') }, async (req) => {
    const ok = mine(currentUser(req)!);
    const n = new Map<string, number>();
    for (const r of db.prepare("SELECT path, strftime('%Y-%m', taken / 1000, 'unixepoch', 'localtime') AS month FROM media_index ORDER BY taken DESC").iterate() as Iterable<{ path: string; month: string }>) {
      if (ok(r.path)) n.set(r.month, (n.get(r.month) ?? 0) + 1);
    }
    return { months: [...n].map(([month, count]) => ({ month, count })) };
  });
}
