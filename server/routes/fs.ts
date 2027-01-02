import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentUser, requireAdmin, requireUser, users } from '../auth.ts';
import { appVersion, config } from '../config.ts';
import { db, type User } from '../db.ts';
import {
  absPath,
  allowedRoots,
  assertAccess,
  assertCan,
  canAccess,
  assertChange,
  assertReplace,
  ownedSet,
  permsAt,
  dirSize,
  dirSizeFull,
  forgetOwners,
  isHiddenName,
  UNDER,
  under,
  setOwner,
  cleanName,
  cleanRel,
  kindOf,
  listDir,
  PathError,
  search,
  statEntry,
  type Entry,
  type Kind,
  can,
  grantFor,
} from '../files.ts';
import { assertMovable, breather, listTrash, makeZip, moveFs, moveInto, newAt, purgeTrash, restoreTrash, together, trashItems, trashMany } from '../ops.ts';
import { headOnly, sendFile } from '../serve.ts';
import { mediaInfo, thumbnail, THUMB_SIZES } from '../thumbs.ts';
import { jobView, runJob, stopJob } from '../jobs.ts';
import { assertDiskRoom, copyInto, unzip } from '../transfer.ts';
import { contentDisposition, fail, fsErrorMessage, localDate, randomId, sha256 } from '../util.ts';
import { cdnLink } from './cdn.ts';
import { audit, auditBrowse, sameOpening } from '../audit.ts';
import { addFolderSize, fmtSize, assertContainerRoom, assertDownloadAllowed, assertFolderRoom, assertUploadAllowed, folderQuotaFor, filesChanged, filesVersionNow, forgetFolderSizes, moveFolderSize } from '../limits.ts';
import { effectiveGrants } from '../groups.ts';
import { getSettings, updateSettings } from '../settings.ts';
import { requireScreen } from '../screens.ts';
import { CONTAINER_DIR, containerNameOf, ensureContainer, isContainerRoot, retireContainer } from '../containers.ts';
import { bumpGrants } from '../groups.ts';
import { LIST_BODY } from '../body.ts';
import { limitViewing, memberThrottle, through } from '../throttle.ts';
import { readSubtitle, subtitlesFor } from '../subtitles.ts';
import { sendTranscoded } from '../transcode.ts';

/** Turns PathError / fs errors into a JSON reply; rethrows anything else. */
export function handleFsError(reply: FastifyReply, err: unknown): FastifyReply {
  if (err instanceof PathError) return fail(reply, err.code, err.message);
  if ((err as NodeJS.ErrnoException)?.code) {
    const { code, message } = fsErrorMessage(err);
    return fail(reply, code, message);
  }
  throw err;
}

function relsFrom(input: unknown, user: User): string[] {
  if (!Array.isArray(input) || input.length === 0) throw new PathError(400, '파일을 골라 주세요.');
  if (input.length > 5000) throw new PathError(400, '한 번에 너무 많이 골랐어요.');
  const rels = [...new Set(input.map((p) => cleanRel(p)))];
  for (const r of rels) assertAccess(user, r);
  // A folder and something inside it both picked (search results): the inner one goes along with its folder.
  const picked = new Set(rels);
  return rels.filter((r) => {
    for (let i = r.lastIndexOf('/'); i > 0; i = r.lastIndexOf('/', i - 1)) if (picked.has(r.slice(0, i))) return false;
    return true;
  });
}

const KIND_KO: Record<string, string> = { folder: '폴더', image: '사진', video: '영상', audio: '음악', doc: '문서', archive: '압축', other: '기타' };

/** One-time zip tokens: POST picks the files, the browser then GETs the zip like a normal download. */
const zipTokens = new Map<string, { userId: number; paths: string[]; name: string; expires: number; bytes: number }>();
const ZIP_TOKENS_PER_USER = 20;

// How busy the machine is: sampled every few seconds so a request never has to wait for a measurement.
const startedAt = Date.now();
const cpuNow = () => {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle;
  }
  return { idle, total };
};
let cpuLast = cpuNow();
let cpuPct = 0;
setInterval(() => {
  const now = cpuNow();
  const total = now.total - cpuLast.total;
  if (total > 0) cpuPct = Math.max(0, Math.min(100, 100 * (1 - (now.idle - cpuLast.idle) / total)));
  cpuLast = now;
}, 5000).unref();

/** Members only learn how long it has been up; CPU and memory are the admins'. */
function serverStats(admin: boolean) {
  return {
    /** ms since this site (re)started, and since the machine booted. */
    uptime: Date.now() - startedAt,
    osUptime: Math.round(os.uptime() * 1000),
    version: appVersion,
    ...(admin ? { cpu: Math.round(cpuPct), memTotal: os.totalmem(), memFree: os.freemem() } : {}),
  };
}

// Storage usage by kind is a full tree walk, so it's cached and refreshed in the background.
let usageCache: { at: number; data: unknown } | null = null;
let usageRunning = false;

async function computeUsage() {
  const byKind: Record<string, number> = {};
  let files = 0;
  const walk = async (abs: string, depth: number) => {
    if (depth > 30) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (/^(\.aurora|\.alpha|@eaDir|#recycle|#snapshot)$/i.test(e.name)) continue;
      const p = path.join(abs, e.name);
      if (e.isDirectory()) await walk(p, depth + 1);
      else if (e.isFile()) {
        try {
          const st = await fs.promises.stat(p);
          const k = kindOf(e.name, false);
          const bucket = k === 'image' ? 'image' : k === 'video' ? 'video' : k === 'audio' ? 'audio' : k === 'doc' || k === 'pdf' || k === 'text' ? 'doc' : k === 'archive' ? 'archive' : 'other';
          byKind[bucket] = (byKind[bucket] ?? 0) + st.size;
          files++;
        } catch {
          // vanished
        }
      }
    }
  };
  await walk(config.filesRoot, 0);
  const disk = fs.statfsSync(config.filesRoot);
  return { total: disk.blocks * disk.bsize, free: disk.bavail * disk.bsize, byKind, files };
}

function refreshUsage(): void {
  if (usageRunning) return;
  usageRunning = true;
  computeUsage()
    .then((data) => (usageCache = { at: Date.now(), data }))
    .catch(() => {})
    .finally(() => (usageRunning = false));
}

export function invalidateUsage(): void {
  if (usageCache) usageCache.at = 0;
}

/**
 * 최근 파일 looks at every file, so the answer is kept per person for a minute, and thrown away as soon as files or
 * that person's permissions change. On a big NAS one look takes a while: then the last answer is shown meanwhile
 * (the page asks again by itself every minute).
 */
interface Recent {
  key: string;
  at: number;
  list: Entry[];
}
const recentCache = new Map<number, Recent>();
const recentRunning = new Map<number, { key: string; p: Promise<Entry[]> }>();
const RECENT_TTL = 60_000;
const RECENT_WAIT = 4000;

async function recentFiles(user: User, limit: number): Promise<Entry[]> {
  const key = `${filesVersionNow()}|${user.role}|${JSON.stringify(user.role === 'admin' ? null : effectiveGrants(user.id))}`;
  const hit = recentCache.get(user.id);
  if (hit && hit.key === key && Date.now() - hit.at < RECENT_TTL) return hit.list.slice(0, limit);
  let run = recentRunning.get(user.id);
  if (!run) {
    const p = walkRecent(user, 200)
      .then((list) => {
        if (recentCache.size > 500) recentCache.clear();
        recentCache.set(user.id, { key, at: Date.now(), list });
        return list;
      })
      .finally(() => recentRunning.delete(user.id));
    run = { key, p };
    recentRunning.set(user.id, run);
  }
  // A look that began before the last change may have missed it: wait for it, then look once more.
  const wanted = run.key === key ? run.p : run.p.then(() => recentFiles(user, 200));
  const late = new Promise<null>((r) => setTimeout(() => r(null), RECENT_WAIT).unref());
  const list = await Promise.race([wanted, late]);
  // Too slow: what was known, as far as they may still see it.
  return (list ?? (hit?.list ?? []).filter((e) => canAccess(user, e.path))).slice(0, limit);
}

/** Most recently changed files the user can see. Reads folders without blocking the server. */
async function walkRecent(user: User, limit: number): Promise<Entry[]> {
  let found: { rel: string; name: string; mtime: number }[] = [];
  let oldest = 0;
  let budget = 3_000_000;
  const trim = () => {
    found.sort((a, b) => b.mtime - a.mtime);
    found = found.slice(0, limit);
    if (found.length === limit) oldest = found[limit - 1].mtime;
  };
  const queue: { rel: string; abs: string; depth: number }[] = [];
  for (const r of allowedRoots(user) ?? ['']) {
    try {
      queue.push({ rel: r, abs: absPath(r), depth: 0 });
    } catch {
      // not there
    }
  }
  const visit = async (dir: { rel: string; abs: string; depth: number }) => {
    const entries = await fs.promises.readdir(dir.abs, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (budget-- <= 0) return;
      if (isHiddenName(e.name)) continue;
      const rel = dir.rel ? `${dir.rel}/${e.name}` : e.name;
      if (!canAccess(user, rel)) continue;
      const abs = path.join(dir.abs, e.name);
      if (e.isDirectory()) {
        if (dir.depth < 30) queue.push({ rel, abs, depth: dir.depth + 1 });
      } else if (e.isFile()) {
        const st = await fs.promises.stat(abs).catch(() => null);
        if (!st || st.mtimeMs <= oldest) continue;
        found.push({ rel, name: e.name, mtime: st.mtimeMs });
        if (found.length >= limit * 4) trim();
      }
    }
  };
  while (queue.length && budget > 0) await Promise.all(queue.splice(-8).map(visit));
  trim();
  return found.map((f) => statEntry(f.rel, f.name)).filter((e): e is Entry => e !== null);
}

// ------------------------------------------------------------ changing things (the pages and /dav alike)

export function makeFolder(req: FastifyRequest, u: User, parent: string, name: string): string {
  const rel = parent ? `${parent}/${name}` : name;
  assertCan(u, parent, 'mkdir');
  fs.mkdirSync(absPath(rel));
  newAt(rel);
  setOwner(rel, u.id);
  audit(req, 'mkdir', { path: rel });
  return rel;
}

/** Gives it another name in the same folder; whether they may is checked by the caller. Returns the new path. */
export function doRename(req: FastifyRequest, rel: string, name: string): string {
  const parent = rel.split('/').slice(0, -1).join('/');
  const nextRel = parent ? `${parent}/${name}` : name;
  if (nextRel === rel) return rel;
  const from = absPath(rel);
  const to = absPath(nextRel);
  // Something with that name already there: only OK when it is this very item (a case-only rename,
  // "a.jpg" → "A.jpg", on a disk that ignores case). On the NAS both names can be different files.
  if (fs.existsSync(to)) {
    const a = fs.statSync(from);
    const b = fs.statSync(to);
    if (a.ino !== b.ino || a.dev !== b.dev) throw new PathError(409, '같은 이름이 이미 있어요.');
  }
  moveFs(from, to);
  try {
    together(() => {
      newAt(nextRel);
      rewriteRefs(rel, nextRel);
    });
  } finally {
    forgetFolderSizes();
  }
  bumpGrants();
  audit(req, 'rename', { path: nextRel, detail: `원래 이름: ${rel.split('/').pop()}` });
  return nextRel;
}

/** Into another folder, after every check; returns where each one is now. onlyCheck: throws if it isn't allowed, moves nothing. */
export function moveItems(req: FastifyRequest, u: User, rels: string[], dest: string, onlyCheck = false): string[] {
  for (const r of rels) assertChange(u, r, 'move');
  assertCan(u, dest, 'move');
  // Taking something out of a folder (into another one, or into their own 컨테이너) removes it for
  // everyone else there, the same as deleting it: that needs the delete permission where it was.
  if (u.role !== 'admin') {
    const area = (rel: string) => grantFor(u, rel)?.path ?? null;
    for (const r of rels) if (area(r) !== area(dest)) assertChange(u, r, 'delete');
  }
  const sizeOf = (list: string[]) =>
    list.reduce((n, r) => {
      const st = fs.statSync(absPath(r));
      return n + (st.isDirectory() ? dirSize(absPath(r)) : st.size);
    }, 0);
  // Moving things into a 컨테이너 from outside it counts against its size like an upload would.
  const into = containerNameOf(dest);
  if (into) {
    const bytes = sizeOf(rels.filter((r) => containerNameOf(r) !== into));
    if (bytes) assertContainerRoom(dest, bytes);
  }
  // The same for a folder with a size cap, for members. (Admins may go over it while tidying up.)
  const cap = u.role === 'admin' ? null : folderQuotaFor(dest);
  if (cap) {
    const bytes = sizeOf(rels.filter((r) => !(r === cap.path || r.startsWith(cap.path + '/'))));
    if (bytes) assertFolderRoom(dest, bytes);
  }
  if (onlyCheck) {
    assertMovable(rels, dest);
    return [];
  }
  try {
    const moved = moveInto(rels, dest, (from, to) => {
      // Into someone's 컨테이너 from outside: other people's permissions and links must not come along.
      const box = containerNameOf(to);
      if (box && containerNameOf(from) !== box) dropRefs(from, users.byUsername(box)?.id ?? -1);
      newAt(to);
      rewriteRefs(from, to);
      audit(req, 'move', { path: to, detail: `원래 위치: /${from}` });
      moveFolderSize(from, to);
    });
    return moved;
  } catch (err) {
    forgetFolderSizes();
    throw err;
  } finally {
    bumpGrants();
  }
}

export function trashFor(req: FastifyRequest, u: User, rels: string[]): number {
  for (const r of rels) assertChange(u, r, 'delete');
  try {
    return trashItems(rels, u.id, (r) => {
      forgetOwners(r);
      audit(req, 'delete', { path: r });
    });
  } finally {
    forgetFolderSizes();
    invalidateUsage();
  }
}

/** Both for a list picked on a page: everything is checked first, then done one by one, with room for others between. */
async function moveMany(req: FastifyRequest, u: User, rels: string[], dest: string): Promise<string[]> {
  moveItems(req, u, rels, dest, true);
  const pause = breather();
  const out: string[] = [];
  for (const r of rels) {
    await pause();
    if (rels.length > 1 && !existsSafe(r)) continue; // someone else took it meanwhile
    out.push(...moveItems(req, u, [r], dest));
  }
  return out;
}
async function trashList(req: FastifyRequest, u: User, rels: string[]): Promise<number> {
  for (const r of rels) assertChange(u, r, 'delete');
  try {
    return await trashMany(
      rels,
      u.id,
      (r) => {
        assertChange(u, r, 'delete');
        return true;
      },
      (r) => {
        forgetOwners(r);
        audit(req, 'delete', { path: r });
      },
    );
  } finally {
    forgetFolderSizes();
    invalidateUsage();
  }
}

export async function fsRoutes(app: FastifyInstance): Promise<void> {
  const user = (req: FastifyRequest) => currentUser(req)!;

  // ------------------------------------------------------------ reading

  app.get<{ Querystring: { path?: string; refresh?: string } }>('/api/fs/list', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.query.path);
      const u = user(req);
      const here = permsAt(u, rel);
      // The admin's 컨테이너 list has every approved member, whether or not they have logged in since.
      if (rel === CONTAINER_DIR && u.role === 'admin') for (const m of users.all()) ensureContainer(m);
      const list = listDir(u, rel);
      // Which entries are theirs, so the page only offers what will work ("own files only", editing).
      const mine = u.role !== 'admin' ? ownedSet(u.id, list.map((e) => e.path)) : null;
      const icons = folderIcons(list.filter((e) => e.kind === 'folder').map((e) => e.path));
      const entries = list.map((e) => ({
        ...e,
        ...(icons.has(e.path) ? { icon: icons.get(e.path) } : {}),
        cdn: e.kind === 'folder' ? null : cdnLink(e.path),
        ...(config.cdnFolder && e.path === config.cdnFolder ? { locked: true } : {}),
        ...(mine ? { mine: mine.has(e.path) } : {}),
        // A member's top level lists the granted folders, each with its own permissions.
        ...(rel === '' && u.role !== 'admin' ? { perms: permsAt(u, e.path).perms, ownOnly: permsAt(u, e.path).ownOnly } : {}),
      }));
      // The page loading again what it already shows isn't someone opening the folder.
      if (req.query.refresh !== '1') auditBrowse(req, rel);
      return { path: rel, entries, perms: here.perms, ownOnly: here.ownOnly, cdn: cdnLink(`${rel}/x`) !== null || rel === config.cdnFolder };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Querystring: { q?: string; refresh?: string; kind?: string; since?: string; min?: string; max?: string } }>('/api/fs/search', { preHandler: requireScreen('search') }, async (req) => {
    const q = (req.query.q ?? '').slice(0, 100);
    const num = (v: string | undefined) => (Number(v) > 0 ? Number(v) : undefined);
    const kind = /^(folder|image|video|audio|doc|archive|other)$/.test(req.query.kind ?? '') ? req.query.kind : undefined;
    const filter = { kind, since: num(req.query.since), minSize: num(req.query.min), maxSize: num(req.query.max) };
    const { entries, more } = await search(user(req), q, filter);
    const by = [kind && KIND_KO[kind], filter.since && `${localDate(new Date(filter.since))}부터`, filter.minSize && `${fmtSize(filter.minSize)} 이상`, filter.maxSize && `${fmtSize(filter.maxSize)} 이하`].filter(Boolean).join('·');
    // The page asking again for what it already shows isn't another search.
    if ((q.trim() || by) && req.query.refresh !== '1') audit(req, 'search', { detail: `"${q.trim()}"${by ? ` (${by})` : ''} · ${entries.length}개${more ? ' (일부)' : ''}` });
    return { entries, more };
  });

  app.get<{ Querystring: { limit?: string } }>('/api/fs/recent', { preHandler: requireScreen('recent') }, async (req) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 40, 1), 200);
    return { entries: await recentFiles(user(req), limit) };
  });

  app.get<{ Querystring: { path?: string; dl?: string } }>('/api/fs/file', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.query.path);
      const u = user(req);
      if (!rel) throw new PathError(400, '파일을 골라 주세요.');
      const download = req.query.dl === '1';
      assertCan(u, rel, download ? 'download' : 'open');
      // What goes toward the daily download amount: downloads, and opening / playing too when
      // 관리 → 설정 limits viewing as well. Counted by the bytes each response really sends,
      // so asking for "everything but the first byte" (or many small ranges) can't slip past it.
      const counts = download || limitViewing();
      return sendFile(req, reply, absPath(rel), {
        download,
        throttle: counts ? memberThrottle(u, 'down') : null,
        beforeSend: counts ? (bytes) => assertDownloadAllowed(u, bytes) : undefined,
        onSent: (bytes, start) => {
          // One log line per start (not per video seek); the later pieces only add to today's amount.
          if (start === 0 && (download || !sameOpening(req, rel))) audit(req, download ? 'download' : 'view', { path: rel, bytes: counts ? bytes : 0 });
          else if (counts) audit(req, download ? 'download-part' : 'view-part', { path: rel, bytes });
        },
        onCached: () => {
          if (download || !sameOpening(req, rel)) audit(req, download ? 'download' : 'view', { path: rel });
        },
      });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // 변환해서 재생: the same video as H.264/AAC from `t` seconds on (seeking starts a new stream).
  app.get<{ Querystring: { path?: string; t?: string } }>('/api/fs/play', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.query.path);
      const u = user(req);
      assertCan(u, rel, 'open');
      const counts = limitViewing();
      if (counts) assertDownloadAllowed(u, 1);
      return await sendTranscoded(req, reply, rel, req.query.t, {
        throttle: counts ? memberThrottle(u, 'down') : null,
        // Viewing counts toward the daily amount when 관리 → 설정 says so: by what was really sent.
        onEnd: (sent, t) => {
          if (t === 0 || counts) audit(req, 'view', { path: rel, bytes: counts ? sent : 0, detail: t === 0 ? '변환해서 재생' : `변환해서 재생 · ${Math.round(t)}초부터` });
        },
      });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Querystring: { path?: string; size?: string } }>('/api/fs/thumb', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.query.path);
      assertCan(user(req), rel, 'open');
      const want = Number(req.query.size) || 240;
      const size = THUMB_SIZES.find((s) => s >= want) ?? THUMB_SIZES[THUMB_SIZES.length - 1];
      const out = await thumbnail(absPath(rel), size);
      if (!out) return fail(reply, 404, '미리보기를 만들 수 없는 파일이에요.');
      reply.header('cache-control', 'private, max-age=86400');
      return reply.type('image/webp').send(fs.createReadStream(out));
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Querystring: { path?: string } }>('/api/fs/info', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.query.path);
      assertCan(user(req), rel, 'open');
      const entry = statEntry(rel, rel.split('/').pop() ?? '');
      if (!entry) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
      const media = entry.kind === 'folder' ? {} : await mediaInfo(absPath(rel));
      return { entry, media };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // Subtitles: files next to a video with the same name ("영화.srt", "영화.ko.vtt"), as WebVTT for the player.
  app.get<{ Querystring: { path?: string } }>('/api/fs/subtitles', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.query.path);
      const u = user(req);
      assertCan(u, rel, 'open');
      return { tracks: subtitlesFor(rel).filter((t) => can(u, t.path, 'open')) };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });
  app.get<{ Querystring: { path?: string; from?: string } }>('/api/fs/subtitle', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.query.path);
      assertCan(user(req), rel, 'open');
      const vtt = readSubtitle(rel, req.query.from);
      reply.header('cache-control', 'private, max-age=60');
      return reply.type('text/vtt; charset=utf-8').send(vtt);
    } catch (err) {
      return handleFsError(reply, err);
    }
  });
  app.get('/api/server/stats', { preHandler: requireUser }, async (req) => serverStats(user(req).role === 'admin'));

  // The whole disk: admins only (a member's own amounts are in /api/me/usage).
  app.get('/api/fs/usage', { preHandler: requireAdmin }, async () => {
    if (!usageCache || Date.now() - usageCache.at > 10 * 60_000) refreshUsage();
    if (!usageCache) {
      const disk = fs.statfsSync(config.filesRoot);
      return { total: disk.blocks * disk.bsize, free: disk.bavail * disk.bsize, byKind: null, files: null };
    }
    return usageCache.data;
  });

  // Zip download: POST the selection, then GET the returned URL (works like any other download).
  app.post<{ Body: { paths?: unknown; name?: unknown } }>('/api/fs/zip', { preHandler: requireUser, bodyLimit: LIST_BODY }, async (req, reply) => {
    try {
      const u = user(req);
      const rels = relsFrom(req.body?.paths, u);
      if (rels.includes('')) throw new PathError(400, '최상위 전체는 묶을 수 없어요.');
      for (const r of rels) assertCan(u, r, 'zip');
      let total = 0;
      for (const r of rels) {
        const st = fs.statSync(absPath(r)); // 404 now rather than a broken zip later
        if (!st.isDirectory()) total += st.size;
        else {
          // Counted in full (a quick count stops early on huge folders, which would let a big zip past the daily amount).
          const full = await dirSizeFull(absPath(r));
          if (!full.complete && u.role !== 'admin' && u.download_daily) throw new PathError(413, '파일이 너무 많아서 한 번에 묶을 수 없어요. 폴더를 나눠서 받아 주세요.');
          total += full.bytes;
        }
      }
      assertDownloadAllowed(u, total);
      const base = rels.length === 1 ? rels[0].split('/').pop()! : typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim().slice(0, 120) : `${config.siteName}-${localDate()}`;
      const token = randomId(24);
      const now = Date.now();
      for (const [k, v] of zipTokens) if (v.expires < now) zipTokens.delete(k);
      // A handful per person is plenty (each holds up to 5000 paths): the oldest go first.
      const mine = [...zipTokens].filter(([, v]) => v.userId === u.id);
      for (const [k] of mine.slice(0, Math.max(0, mine.length - ZIP_TOKENS_PER_USER + 1))) zipTokens.delete(k);
      zipTokens.set(token, { userId: u.id, paths: rels, name: `${base}.zip`, expires: now + 5 * 60_000, bytes: total });
      return { url: `/api/fs/zip/${token}` };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Params: { token: string } }>('/api/fs/zip/:token', { preHandler: requireUser }, async (req, reply) => {
    const t = zipTokens.get(req.params.token);
    const u = user(req);
    if (!t || t.expires < Date.now() || t.userId !== u.id) return fail(reply, 404, '다운로드 링크가 만료됐어요. 다시 눌러 주세요.');
    if (req.method === 'HEAD') return headOnly(reply, 'application/zip'); // only asking: the link stays good
    zipTokens.delete(req.params.token);
    try {
      const items = t.paths.map((rel) => ({ abs: absPath(rel), name: rel.split('/').pop()!, rel }));
      const zipped = makeZip(items, u.role === 'admin' ? undefined : (rel) => can(u, rel, 'list') && can(u, rel, 'zip'));
      const stream = through(zipped, memberThrottle(u, 'down'));
      audit(req, 'zip', { bytes: t.bytes, path: t.paths.length === 1 ? t.paths[0] : '', detail: `${t.name} · ${t.paths.length}개: ${t.paths.slice(0, 10).join(', ')}${t.paths.length > 10 ? ' …' : ''}` });
      reply.header('content-disposition', contentDisposition('attachment', t.name));
      reply.header('cache-control', 'no-store');
      return reply.type('application/zip').send(stream);
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // ------------------------------------------------------------ writing (admins)

  app.post<{ Body: { path?: unknown; name?: unknown } }>('/api/fs/mkdir', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = makeFolder(req, user(req), cleanRel(req.body?.path), cleanName(req.body?.name));
      return reply.code(201).send({ entry: statEntry(rel, rel.split('/').pop()!) });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // An empty file, the same as uploading one with nothing in it: needs "upload" on the folder.
  app.post<{ Body: { path?: unknown; name?: unknown } }>('/api/fs/newfile', { preHandler: requireUser }, async (req, reply) => {
    try {
      const parent = cleanRel(req.body?.path);
      const name = cleanName(req.body?.name);
      const rel = parent ? `${parent}/${name}` : name;
      assertCan(user(req), parent, 'upload');
      fs.writeFileSync(absPath(rel), '', { flag: 'wx' });
      newAt(rel);
      setOwner(rel, user(req).id, 0);
      audit(req, 'upload', { path: rel, bytes: 0, detail: '새 파일' });
      return reply.code(201).send({ entry: statEntry(rel, name) });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // A folder's icon: one of FOLDER_ICONS picked by hand, or null to go back to guessing from the name.
  // Whoever may rename the folder may change its icon; everyone who sees the folder sees the same icon.
  app.post<{ Body: { path?: unknown; icon?: unknown } }>('/api/fs/icon', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.body?.path);
      if (!rel) throw new PathError(400, '최상위에는 아이콘을 정할 수 없어요.');
      if (isContainerRoot(rel)) throw new PathError(400, '컨테이너 아이콘은 바꿀 수 없어요.');
      assertChange(user(req), rel, 'rename');
      if (!fs.statSync(absPath(rel), { throwIfNoEntry: false })?.isDirectory()) throw new PathError(404, '폴더를 찾을 수 없어요.');
      const icon = req.body?.icon;
      if (icon === null) db.prepare('DELETE FROM folder_icons WHERE path = ?').run(rel);
      else if (typeof icon === 'string' && FOLDER_ICONS.has(icon)) db.prepare('INSERT OR REPLACE INTO folder_icons (path, icon) VALUES (?, ?)').run(rel, icon);
      else throw new PathError(400, '고를 수 없는 아이콘이에요.');
      return { icon };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.post<{ Body: { path?: unknown; name?: unknown } }>('/api/fs/rename', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.body?.path);
      if (!rel) throw new PathError(400, '최상위는 이름을 바꿀 수 없어요.');
      assertChange(user(req), rel, 'rename');
      const next = doRename(req, rel, cleanName(req.body?.name));
      return { entry: statEntry(next, next.split('/').pop()!) };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.post<{ Body: { paths?: unknown; to?: unknown } }>('/api/fs/move', { preHandler: requireUser, bodyLimit: LIST_BODY }, async (req, reply) => {
    try {
      const u = user(req);
      return { paths: await moveMany(req, u, relsFrom(req.body?.paths, u), cleanRel(req.body?.to)) };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.post<{ Body: { paths?: unknown } }>('/api/fs/delete', { preHandler: requireUser, bodyLimit: LIST_BODY }, async (req, reply) => {
    try {
      const u = user(req);
      return { trashed: await trashList(req, u, relsFrom(req.body?.paths, u)) };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // ------------------------------------------------------------ copying, unpacking, editing

  app.post<{ Body: { paths?: unknown; to?: unknown } }>('/api/fs/copy', { preHandler: requireUser, bodyLimit: LIST_BODY }, async (req, reply) => {
    try {
      const u = user(req);
      const rels = relsFrom(req.body?.paths, u);
      const dest = cleanRel(req.body?.to);
      assertCan(u, dest, 'upload');
      if (!fs.statSync(absPath(dest)).isDirectory()) throw new PathError(400, '복사할 곳이 폴더가 아니에요.');
      for (const r of rels) {
        if (!r) throw new PathError(400, '최상위는 복사할 수 없어요.');
        if (dest === r || dest.startsWith(`${r}/`)) throw new PathError(400, '폴더를 자기 안으로 복사할 수 없어요.');
        // A copy is theirs to keep: the same right as taking it home.
        assertCan(u, r, fs.statSync(absPath(r)).isDirectory() ? 'zip' : 'download');
      }
      const allow = u.role === 'admin' ? undefined : (rel: string) => can(u, rel, 'list') && can(u, rel, 'download');
      return await runJob(u.id, async (job) => {
        for (const r of rels) {
          const st = await fs.promises.stat(absPath(r));
          job.total += st.isDirectory() ? (await dirSizeFull(absPath(r))).bytes : st.size;
        }
        assertUploadAllowed(u, dest, job.total);
        assertDiskRoom(job.total);
        const paths: string[] = [];
        for (const r of rels) {
          const to = await copyInto(r, dest, u.id, job, allow);
          paths.push(to);
          audit(req, 'copy', { path: to, detail: `원본: /${r}` });
        }
        invalidateUsage();
        return { paths };
      });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.post<{ Body: { path?: unknown } }>('/api/fs/unzip', { preHandler: requireUser }, async (req, reply) => {
    try {
      const u = user(req);
      const rel = cleanRel(req.body?.path);
      assertCan(u, rel, 'download');
      const parent = rel.split('/').slice(0, -1).join('/');
      assertCan(u, parent, 'upload');
      if (!/\.zip$/i.test(rel) || !fs.statSync(absPath(rel)).isFile()) throw new PathError(400, 'zip 파일만 풀 수 있어요.');
      return await runJob(u.id, async (job) => {
        const to = await unzip(rel, u.id, job, (bytes) => assertUploadAllowed(u, parent, bytes));
        audit(req, 'unzip', { path: to, bytes: job.total, detail: `zip: /${rel}` });
        invalidateUsage();
        return { paths: [to] };
      });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/api/jobs/:id', { preHandler: requireUser }, async (req, reply) => jobView(req.params.id, user(req).id) ?? fail(reply, 404, '끝났거나 없는 작업이에요.'));
  app.delete<{ Params: { id: string } }>('/api/jobs/:id', { preHandler: requireUser }, async (req, reply) =>
    stopJob(req.params.id, user(req).id) ? { ok: true } : fail(reply, 404, '끝났거나 없는 작업이에요.'),
  );

  // A text file as a whole, to edit it. `version` goes back with the change, so two people can't undo each other's.
  app.get<{ Querystring: { path?: string } }>('/api/fs/text', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.query.path);
      assertReplace(user(req), rel);
      const { text, encoding, version } = readText(rel);
      reply.header('cache-control', 'no-store');
      return { text: text.replace(/\r\n?/g, '\n'), encoding, version };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });
  app.put<{ Body: { path?: unknown; text?: unknown; version?: unknown } }>('/api/fs/text', { preHandler: requireUser, bodyLimit: 4 * TEXT_MAX }, async (req, reply) => {
    try {
      const u = user(req);
      const rel = cleanRel(req.body?.path);
      assertReplace(u, rel);
      if (typeof req.body?.text !== 'string') throw new PathError(400, '내용이 올바르지 않아요.');
      const was = readText(rel);
      if (req.body.version !== was.version) throw new PathError(409, '그사이 다른 곳에서 이 파일이 바뀌었어요. 고친 글을 복사해 두고 다시 열어 주세요.');
      // Kept as it was: Windows line ends, and the mark some programs want at the start. Always UTF-8 from now on.
      let text = req.body.text.replace(/\r\n?/g, '\n');
      if (/\r\n/.test(was.text)) text = text.replace(/\n/g, '\r\n');
      const buf = Buffer.from((was.bom ? '\uFEFF' : '') + text);
      if (buf.length > TEXT_MAX) throw new PathError(413, '2MB 까지만 고칠 수 있어요.');
      const grow = buf.length - was.size;
      if (grow > 0) assertUploadAllowed(u, rel.split('/').slice(0, -1).join('/'), grow);
      // Written beside it first: a power cut leaves the old text or the new one, never half.
      const abs = absPath(rel);
      const tmp = `${abs}.${randomId(8)}.tmp`;
      try {
        fs.writeFileSync(tmp, buf, { flag: 'wx', mode: was.mode });
        fs.renameSync(tmp, abs);
      } catch (err) {
        fs.rmSync(tmp, { force: true });
        throw err;
      }
      db.prepare('UPDATE file_owners SET size = ? WHERE path = ?').run(buf.length, rel);
      addFolderSize(rel, grow);
      audit(req, 'edit', { path: rel, bytes: buf.length });
      return { version: readText(rel).version };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // --------------------------------------------------------------- trash

  app.get('/api/trash', { preHandler: requireScreen('trash') }, async (req) => ({
    items: listTrash(user(req).role === 'admin' ? undefined : user(req).id).map((t) => ({
      id: t.id,
      name: t.name,
      originalPath: t.original_path,
      kind: kindOf(t.name, t.is_dir === 1) as Kind,
      size: t.size,
      deletedAt: t.deleted_at,
      expiresAt: t.deleted_at + config.trashDays * 86_400_000,
    })),
    days: config.trashDays,
  }));

  app.post<{ Body: { ids?: unknown } }>('/api/trash/restore', { preHandler: requireUser, bodyLimit: LIST_BODY }, async (req, reply) => {
    try {
      const u = user(req);
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x): x is string => typeof x === 'string') : [];
      const paths: string[] = [];
      // Several at once: one that can't be put back doesn't stop the others.
      let failed = 0;
      let why: unknown = null;
      const pause = breather();
      for (const item of trashOf(u, ids)) {
        await pause();
        try {
          const parent = item.original_path.split('/').slice(0, -1).join('/');
          // A member puts things back only where they may still put things, within their limits.
          if (u.role !== 'admin') {
            assertCan(u, parent, 'upload');
            assertUploadAllowed(u, parent, item.size);
          } else assertContainerRoom(parent, item.size);
          for (const p of restoreTrash([item.id])) {
            paths.push(p);
            addFolderSize(p, item.size); // the next one is checked with this one counted
            audit(req, 'restore', { path: p });
            // Its owners came back with it. Deleted by an older version: nobody noted them, so it goes to who deleted it.
            if (!item.owners_kept) claimTree(p, item.deleted_by);
          }
        } catch (err) {
          failed++;
          why ??= err;
        }
      }
      forgetFolderSizes();
      invalidateUsage();
      if (why && !paths.length) throw why;
      return { paths, failed };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.post<{ Body: { ids?: unknown; all?: unknown } }>('/api/trash/purge', { preHandler: requireScreen('trash'), bodyLimit: LIST_BODY }, async (req, reply) => {
    try {
      const u = user(req);
      const asked = req.body?.all === true ? 'all' : Array.isArray(req.body?.ids) ? req.body.ids.filter((x): x is string => typeof x === 'string') : [];
      // "비우기" for a member empties only what they deleted.
      const ids = asked === 'all' && u.role === 'admin' ? 'all' : trashOf(u, asked === 'all' ? listTrash(u.id).map((t) => t.id) : asked).map((t) => t.id);
      const chosen = new Set(ids);
      const names = ids === 'all' ? [] : listTrash().filter((t) => chosen.has(t.id)).map((t) => t.original_path);
      const purged = await purgeTrash(ids);
      // Gone for good: say what it was.
      audit(req, 'purge', { detail: asked === 'all' ? `휴지통 비우기 · ${purged}개` : `${purged}개: ${names.slice(0, 10).join(', ')}${names.length > 10 ? ' …' : ''}` });
      return { purged };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // ----------------------------------------------------------- favorites

  app.get('/api/favorites', { preHandler: requireUser }, async (req) => {
    const u = user(req);
    const rows = db.prepare('SELECT path, color FROM favorites WHERE user_id = ? ORDER BY path').all(u.id) as { path: string; color: string }[];
    return { favorites: rows.filter((r) => existsSafe(r.path) && (allowedRoots(u) === null || assertOk(u, r.path))) };
  });

  app.post<{ Body: { path?: unknown; color?: unknown } }>('/api/favorites', { preHandler: requireUser }, async (req, reply) => {
    try {
      const u = user(req);
      const rel = cleanRel(req.body?.path);
      if (!rel) throw new PathError(400, '폴더를 골라 주세요.');
      assertAccess(u, rel);
      const color = typeof req.body?.color === 'string' && /^[a-z]{3,10}$/.test(req.body.color) ? req.body.color : 'violet';
      db.prepare('INSERT OR REPLACE INTO favorites (user_id, path, color) VALUES (?, ?, ?)').run(u.id, rel, color);
      return { ok: true };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.delete<{ Querystring: { path?: string } }>('/api/favorites', { preHandler: requireUser }, async (req, reply) => {
    try {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND path = ?').run(user(req).id, cleanRel(req.query.path));
      return { ok: true };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });
}

const TEXT_MAX = 2 * 1024 * 1024;
/** A text file's contents, whichever of the two encodings it is in, and what is needed to write it back the same way. */
function readText(rel: string) {
  const abs = absPath(rel);
  const st = fs.statSync(abs);
  if (!st.isFile() || kindOf(rel, false) !== 'text') throw new PathError(400, '글 파일만 고칠 수 있어요.');
  if (st.size > TEXT_MAX) throw new PathError(413, '2MB 까지만 고칠 수 있어요.');
  const buf = fs.readFileSync(abs);
  if (buf.includes(0)) throw new PathError(400, '글 파일이 아니에요.');
  let text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(buf);
  let encoding = 'utf-8';
  if (text.includes('\uFFFD')) {
    text = new TextDecoder('euc-kr').decode(buf);
    encoding = 'euc-kr';
    // Neither: saving would destroy it.
    if (text.includes('\uFFFD')) throw new PathError(400, '글자 형식을 알 수 없어서 고칠 수 없어요.');
  }
  const bom = text.startsWith('\uFEFF');
  return { text: bom ? text.slice(1) : text, encoding, bom, size: st.size, mode: st.mode, version: sha256(`${st.size}|${st.mtimeMs}|${st.ino}`).slice(0, 16) };
}

/** Icons a folder can be given by hand (web/src/components/FileIcon.tsx draws them: keep the two lists the same). */
export const FOLDER_ICONS = new Set(['folder', 'image', 'video', 'music', 'doc', 'globe', 'download', 'game', 'palette', 'code', 'book', 'heart', 'star', 'work', 'school', 'lock',
  'camera', 'travel', 'car', 'home', 'family', 'baby', 'pet', 'food', 'sport', 'mic', 'tv', 'gift', 'money', 'shopping', 'calendar', 'nature', 'phone', 'computer', 'server', 'cloud', 'key', 'box', 'receipt', 'sparkles',
]);

/** Hand-picked icons of these folders. */
function folderIcons(paths: string[]): Map<string, string> {
  if (!paths.length) return new Map();
  const rows = db.prepare('SELECT path, icon FROM folder_icons WHERE path IN (SELECT value FROM json_each(?))').all(JSON.stringify(paths)) as { path: string; icon: string }[];
  return new Map(rows.map((r) => [r.path, r.icon]));
}

/** Keeps member permissions, favorites, share links and folder icons pointing at a renamed/moved item. */
export function rewriteRefs(from: string, to: string): void {
  const cut = [...from].length + 1; // SQLite counts letters, not halves of an emoji
  for (const table of ['user_folders', 'group_folders', 'favorites', 'shares', 'file_owners', 'folder_icons', 'media_index']) {
    db.prepare(`UPDATE OR IGNORE ${table} SET path = ? || substr(path, ?) WHERE ${UNDER}${table === 'shares' ? ' AND trash_id IS NULL' : ''}`).run(to, cut, ...under(from));
  }
  // Things deleted from inside it go back to where it is now.
  db.prepare('UPDATE trash SET original_path = ? || substr(original_path, ?) WHERE original_path > ? AND original_path < ?').run(to, cut, `${from}/`, `${from}0`);
  // The disk identities remembered for following moves made outside the app (follow.ts) move along too.
  db.prepare(`UPDATE OR REPLACE folder_ids SET path = ? || substr(path, ?) WHERE ${UNDER}`).run(to, cut, ...under(from));
  // Invites keep their folders as a list of paths.
  const movedPath = (p: string) => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p);
  for (const r of db.prepare('SELECT code, folders FROM invites').all() as { code: string; folders: string }[]) {
    let list: unknown[];
    try {
      list = JSON.parse(r.folders) as unknown[];
    } catch {
      continue;
    }
    const next = list.map((p) => (typeof p === 'string' ? movedPath(p) : p));
    if (JSON.stringify(next) !== JSON.stringify(list)) db.prepare('UPDATE invites SET folders = ? WHERE code = ?').run(JSON.stringify(next), r.code);
  }
  // Folder size caps are kept by name in the settings. (The CDN folder itself can't be renamed or moved.)
  const s = getSettings();
  const moved = (p: string) => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p);
  const quotas = Object.fromEntries(Object.entries(s.folderQuotas).map(([p, gb]) => [moved(p), gb]));
  const patch: Record<string, unknown> = {};
  if (JSON.stringify(quotas) !== JSON.stringify(s.folderQuotas)) patch.folderQuotas = quotas;
  if (Object.keys(patch).length) updateSettings(patch);
}

/** Trash items this person may act on: their own; an admin, any. */
function trashOf(u: User, ids: string[]) {
  const mine = new Map(listTrash(u.role === 'admin' ? undefined : u.id).map((t) => [t.id, t]));
  return ids.map((id) => mine.get(id)).filter((t): t is NonNullable<typeof t> => !!t);
}

/** Marks a restored file or folder (and what is inside) as belonging to who deleted it. */
function claimTree(rel: string, userId: number | null): void {
  if (!userId) return;
  let budget = 5000;
  const walk = (r: string) => {
    if (budget-- <= 0) return;
    let st: fs.Stats;
    try {
      st = fs.statSync(absPath(r));
    } catch {
      return;
    }
    setOwner(r, userId, st.isDirectory() ? 0 : st.size);
    if (st.isDirectory()) for (const name of fs.readdirSync(absPath(r))) walk(`${r}/${name}`);
  };
  walk(rel);
  filesChanged();
}

/** Forgets member permissions and share links on a path. Links made by `keepLinksOf` stay. */
function dropRefs(rel: string, keepLinksOf = -1): void {
  db.prepare(`DELETE FROM user_folders WHERE ${UNDER}`).run(...under(rel));
  db.prepare(`DELETE FROM shares WHERE ${UNDER} AND created_by IS NOT ?`).run(...under(rel), keepLinksOf);
}

/**
 * An account is gone: its 컨테이너 is put away and nothing keeps pointing at the old path,
 * so a later member with the same username starts with a folder nobody else can reach.
 */
export function retireAccountFiles(username: string): void {
  const r = retireContainer(username);
  if (!r) return;
  dropRefs(r.from); // their links stop working; nobody else had permissions here anyway
  if (r.kept) rewriteRefs(r.from, r.to);
  for (const table of ['user_folders', 'group_folders', 'favorites', 'shares', 'file_owners', 'folder_icons', 'media_index']) {
    db.prepare(`DELETE FROM ${table} WHERE ${UNDER}`).run(...under(r.from));
  }
  // Things of theirs still in the trash go back to the put-away folder, not to the live name.
  db.prepare('UPDATE trash SET original_path = ? || substr(original_path, ?) WHERE original_path > ? AND original_path < ?').run(r.to, r.from.length + 1, `${r.from}/`, `${r.from}0`);
  bumpGrants();
  forgetFolderSizes();
}

function assertOk(u: User, rel: string): boolean {
  try {
    assertAccess(u, rel);
    return true;
  } catch {
    return false;
  }
}

/** Exists and stays inside the files root (a broken entry must not break the whole list). */
function existsSafe(rel: string): boolean {
  try {
    return fs.existsSync(absPath(rel));
  } catch {
    return false;
  }
}
