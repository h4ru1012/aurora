import fs from 'node:fs';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentUser, requireUser, users } from '../auth.ts';
import type { User } from '../db.ts';
import { config } from '../config.ts';
import { absPath, assertCan, assertReplace, canAccess, cleanRel, freeName, incomingName, internalPath, PathError, setOwner, statEntry } from '../files.ts';
import { moveFs, newAt, trashItems } from '../ops.ts';
import { fail, randomId } from '../util.ts';
import { countReceived, receiveFull, receiveLink } from './share.ts';
import { BLOCKED_MESSAGE, isBlockedReq } from '../blocks.ts';
import { handleFsError, invalidateUsage } from './fs.ts';
import { audit } from '../audit.ts';
import { addFolderSize, assertUploadAllowed } from '../limits.ts';
import { memberThrottle } from '../throttle.ts';

const WRITE_BUFFER = 1024 * 1024;
const UPLOADS = internalPath('uploads');
const STALE_MS = 3 * 24 * 60 * 60 * 1000;
/** Unfinished uploads one person may have at once (the page sends at most 16 files side by side). */
const OPEN_UPLOADS_PER_USER = 64;

/** Kept on disk next to the data so an upload can resume after a server restart. */
interface UploadState {
  id: string;
  userId: number;
  /** Folder the file lands in (relative). */
  dir: string;
  /** Sub folders inside `dir` when a whole folder is dropped ("여행/day1"). */
  sub: string[];
  name: string;
  size: number;
  chunkSize: number;
  done: number[];
  createdAt: number;
  mtime?: number;
  /** Sent by a visitor through this 받기 링크 (userId is then the link's maker), and the name they gave. */
  via?: string;
  from?: string;
  /** A file of that name is there already: this one takes its place (the old one goes to the trash). */
  replace?: boolean;
}

const FULL = '이 링크로 받을 수 있는 양이 다 찼어요. 링크를 보낸 사람에게 알려 주세요.';
const ID_RE = /^[A-Za-z0-9]{16}$/;
const dataPath = (id: string) => path.join(UPLOADS, `${id}.part`);
const statePath = (id: string) => path.join(UPLOADS, `${id}.json`);
const states = new Map<string, UploadState & { doneSet: Set<number> }>();

/** The upload, if this user started it (admins may touch any); through a 받기 링크, if it came through that link. */
function loadFor(req: FastifyRequest, id: string, via?: string) {
  const s = load(id);
  if (via) return s && s.via === via ? s : null;
  const u = currentUser(req);
  return s && u && !s.via && (u.role === 'admin' || s.userId === u.id) ? s : null;
}

function load(id: string) {
  if (!ID_RE.test(id)) return null;
  const cached = states.get(id);
  if (cached) return cached;
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(id), 'utf8')) as UploadState;
    const s = { ...raw, doneSet: new Set(raw.done) };
    states.set(id, s);
    return s;
  } catch {
    return null;
  }
}

function save(s: UploadState & { doneSet: Set<number> }): void {
  const { doneSet, ...rest } = s;
  rest.done = [...doneSet];
  fs.writeFileSync(statePath(s.id), JSON.stringify(rest));
}

const chunkCount = (s: UploadState) => Math.max(1, Math.ceil(s.size / s.chunkSize));
const chunkLength = (s: UploadState, i: number) => Math.min(s.chunkSize, s.size - i * s.chunkSize);
function received(s: UploadState & { doneSet: Set<number> }): number {
  let n = 0;
  for (const i of s.doneSet) n += chunkLength(s, i);
  return n;
}

function forget(id: string): void {
  states.delete(id);
  fs.rmSync(dataPath(id), { force: true });
  fs.rmSync(statePath(id), { force: true });
}

/** Unfinished uploads nobody touched for a few days. */
export function purgeStaleUploads(): number {
  let n = 0;
  let names: string[];
  try {
    names = fs.readdirSync(UPLOADS);
  } catch {
    return 0;
  }
  for (const f of names) {
    const p = path.join(UPLOADS, f);
    try {
      if (Date.now() - fs.statSync(p).mtimeMs > STALE_MS) {
        fs.rmSync(p, { force: true });
        if (f.endsWith('.json')) {
          states.delete(f.slice(0, -5));
          n++;
        }
      }
    } catch {
      // ignore
    }
  }
  return n;
}

/**
 * Resumable, parallel chunked upload (each request stays under Cloudflare's 100 MB limit):
 *   POST   /api/uploads            { dir, name, size, sub?, mtime? } → { id, chunkSize, done: [] }
 *   GET    /api/uploads/:id        → { id, size, chunkSize, done, received, complete }
 *   PUT    /api/uploads/:id?offset=N  one chunk (application/octet-stream) → { received, complete, entry? }
 *   DELETE /api/uploads/:id
 */
export async function uploadRoutes(app: FastifyInstance): Promise<void> {
  fs.mkdirSync(UPLOADS, { recursive: true });
  const writing = new Set<string>();
  const finishing = new Map<string, Promise<unknown>>();
  // Uploads finished in the last 10 minutes: if the browser missed the answer and asks (or sends the last piece) again,
  // it is told "done" instead of "not found", so it doesn't sit at 100% or show an error for a file that arrived.
  const finished = new Map<string, { userId: number; via?: string; size: number; entry: unknown; at: number }>();
  const finishedFor = (req: FastifyRequest, id: string, via?: string) => {
    const now = Date.now();
    for (const [k, v] of finished) if (now - v.at > 10 * 60_000) finished.delete(k);
    const f = finished.get(id);
    if (via) return f && f.via === via ? f : null;
    const u = currentUser(req);
    return f && u && !f.via && (u.role === 'admin' || f.userId === u.id) ? f : null;
  };

  function finalize(s: UploadState & { doneSet: Set<number> }, req: FastifyRequest) {
    // Checked again now that every byte is here: uploads started side by side each passed the first check
    // alone, so together they could go over a limit; and the permission may have changed on the way.
    try {
      const owner = users.byId(s.userId);
      if (!owner) throw new PathError(404, '업로드를 찾을 수 없어요. 처음부터 다시 올려 주세요.');
      // Through a 받기 링크: the link must still be open (not switched off or expired on the way).
      const link = s.via ? receiveLink(req, s.via) : null;
      if (s.via && !link) throw new PathError(404, '받기 링크가 꺼졌거나 만료됐어요.');
      if (link && receiveFull(link, s.size)) throw new PathError(507, FULL);
      const finalDir = [s.dir, ...s.sub].filter(Boolean).join('/');
      assertCan(owner, finalDir, 'upload');
      assertUploadAllowed(owner, finalDir, s.size);
    } catch (err) {
      forget(s.id);
      throw err;
    }
    let dirRel = s.dir;
    for (const part of s.sub) {
      dirRel = dirRel ? `${dirRel}/${part}` : part;
      if (!fs.existsSync(absPath(dirRel))) {
        fs.mkdirSync(absPath(dirRel), { recursive: true });
        setOwner(dirRel, s.userId);
      }
    }
    const dirAbs = absPath(dirRel);
    if (!fs.existsSync(dirAbs)) fs.mkdirSync(dirAbs, { recursive: true });
    const sameRel = dirRel ? `${dirRel}/${s.name}` : s.name;
    const over = s.replace === true && fs.statSync(path.join(dirAbs, s.name), { throwIfNoEntry: false })?.isFile() === true;
    if (over) {
      const owner = users.byId(s.userId)!;
      try {
        assertReplace(owner, sameRel);
      } catch (err) {
        forget(s.id);
        throw err;
      }
      trashItems([sameRel], owner.id, undefined, true);
    }
    const name = over ? s.name : freeName(dirAbs, s.name);
    const target = path.join(dirAbs, name);
    moveFs(dataPath(s.id), target);
    if (s.mtime) {
      const t = new Date(s.mtime);
      try {
        fs.utimesSync(target, t, t); // keep the original "modified" date
      } catch {
        // ignore
      }
    }
    fs.rmSync(statePath(s.id), { force: true });
    states.delete(s.id);
    const rel = dirRel ? `${dirRel}/${name}` : name;
    if (!over) newAt(rel);
    setOwner(rel, s.userId, s.size);
    addFolderSize(rel, s.size);
    if (s.via) {
      countReceived(s.via, s.size);
      audit(req, 'share-upload', { userId: null, path: rel, bytes: s.size, detail: `/s/${s.via}${s.from ? ` · 보낸 사람: ${s.from}` : ''}` });
    } else audit(req, 'upload', { userId: s.userId, path: rel, bytes: s.size, detail: over ? '덮어쓰기 (전의 것은 휴지통에)' : undefined });
    invalidateUsage();
    return statEntry(rel, name);
  }

  function finishOnce(s: UploadState & { doneSet: Set<number> }, req: FastifyRequest) {
    const running = finishing.get(s.id);
    if (running) return running;
    const p = Promise.resolve()
      .then(() => finalize(s, req))
      .then((entry) => {
        finished.set(s.id, { userId: s.userId, via: s.via, size: s.size, entry, at: Date.now() });
        return entry;
      })
      .finally(() => finishing.delete(s.id));
    finishing.set(s.id, p);
    return p;
  }

  // Visitors of a 받기 링크 (/api/r/…) have no account: the link is their permission.
  app.addHook('preHandler', async (req, reply) => (req.url.startsWith('/api/r/') ? undefined : requireUser(req, reply)));
  app.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));

  app.get('/api/uploads/config', async () => ({ chunkSize: config.chunkSize, parallel: config.uploadParallel, maxSize: config.maxUploadSize }));

  /** Starts one upload into dirRel/sub… for `owner` (who must be allowed to upload there). */
  async function start(
    req: FastifyRequest,
    reply: FastifyReply,
    o: { owner: User; dirRel: string; sub: string[]; name: string; size: unknown; mtime: unknown; via?: string; from?: string; replace?: boolean },
  ) {
    const { owner, dirRel, sub: subParts, size, mtime } = o;
    if (subParts.length > 20) throw new PathError(400, '폴더가 너무 깊어요.');
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) throw new PathError(400, '파일 크기가 올바르지 않아요.');
    if (size > config.maxUploadSize) throw new PathError(413, '파일이 너무 커요.');
    assertCan(owner, dirRel, 'upload');
    // A dropped folder lands in sub-folders: permissions and size limits are those of where the file really ends up.
    const finalDir = [dirRel, ...subParts].filter(Boolean).join('/');
    if (finalDir !== dirRel) assertCan(owner, finalDir, 'upload');
    assertUploadAllowed(owner, finalDir, size);
    const dirAbs = absPath(dirRel);
    if (!fs.statSync(dirAbs).isDirectory()) throw new PathError(400, '올릴 곳이 폴더가 아니에요.');
    const disk = fs.statfsSync(config.filesRoot);
    if (disk.bavail * disk.bsize < size + 512 * 1024 ** 2) throw new PathError(507, 'NAS 저장 공간이 부족해요.');

    // Unfinished uploads per person (or per 받기 링크) are capped (each is a file on the NAS): the oldest left-behind ones go first.
    const mine = (x: UploadState) => (o.via ? x.via === o.via : !x.via && x.userId === owner.id);
    const open = [...states.values()].filter(mine).sort((a, b) => a.createdAt - b.createdAt);
    for (const old of open.slice(0, Math.max(0, open.length - OPEN_UPLOADS_PER_USER + 1))) if (!finishing.has(old.id)) forget(old.id);

    const id = randomId(16);
    fs.closeSync(fs.openSync(dataPath(id), 'w'));
    fs.truncateSync(dataPath(id), size); // chunks can land in any order
    const s = {
      id,
      userId: owner.id,
      dir: dirRel,
      sub: subParts,
      name: o.name,
      size,
      chunkSize: config.chunkSize,
      done: [],
      createdAt: Date.now(),
      mtime: typeof mtime === 'number' && mtime > 0 ? mtime : undefined,
      ...(o.replace ? { replace: true } : {}),
      ...(o.via ? { via: o.via, from: o.from } : {}),
      doneSet: new Set<number>(),
    };
    states.set(id, s);
    save(s);
    // Empty file: nothing to send.
    if (size === 0) {
      const entry = await finishOnce(s, req);
      return reply.code(201).send({ id, chunkSize: s.chunkSize, done: [0], received: 0, complete: true, entry });
    }
    return reply.code(201).send({ id, chunkSize: s.chunkSize, done: [], received: 0, complete: false });
  }

  app.post<{ Body: { dir?: unknown; name?: unknown; size?: unknown; sub?: unknown; mtime?: unknown; replace?: unknown } }>('/api/uploads', async (req, reply) => {
    try {
      const { dir, name, size, sub, mtime } = req.body ?? {};
      return await start(req, reply, {
        owner: currentUser(req)!,
        dirRel: cleanRel(dir),
        name: incomingName(name),
        sub: Array.isArray(sub) ? sub.map((p) => incomingName(p)) : [],
        size,
        mtime,
        replace: req.body?.replace === true,
      });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  // Which of these files are there already (so the page can ask what to do), and which of those may be replaced.
  app.post<{ Body: { dir?: unknown; files?: unknown } }>('/api/uploads/check', { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    try {
      const u = currentUser(req)!;
      const dir = cleanRel(req.body?.dir);
      assertCan(u, dir, 'upload');
      const list = Array.isArray(req.body?.files) ? (req.body.files as { sub?: unknown; name?: unknown }[]).slice(0, 50_000) : [];
      const folders = new Map<string, Set<string>>();
      const same: { index: number; replace: boolean }[] = [];
      for (const [index, f] of list.entries()) {
        let parent: string;
        let name: string;
        try {
          parent = [dir, ...(Array.isArray(f?.sub) ? f.sub.map((p) => incomingName(p)) : [])].filter(Boolean).join('/');
          name = incomingName(f?.name);
        } catch {
          continue; // refused anyway once it is sent
        }
        let names = folders.get(parent);
        if (!names) {
          const found = canAccess(u, parent) ? await fs.promises.readdir(absPath(parent), { withFileTypes: true }).catch(() => []) : [];
          folders.set(parent, (names = new Set(found.filter((e) => e.isFile()).map((e) => e.name))));
        }
        if (!names.has(name)) continue;
        let replace = true;
        try {
          assertReplace(u, parent ? `${parent}/${name}` : name);
        } catch {
          replace = false;
        }
        same.push({ index, replace });
      }
      return { same };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  async function status(req: FastifyRequest, reply: FastifyReply, uploadId: string, via?: string) {
    const s = loadFor(req, uploadId, via);
    const f = s ? null : finishedFor(req, uploadId, via);
    if (f) return { id: uploadId, size: f.size, received: f.size, complete: true, entry: f.entry };
    if (!s) return fail(reply, 404, '업로드를 찾을 수 없어요. 처음부터 다시 올려 주세요.');
    const complete = s.doneSet.size === chunkCount(s);
    const body = { id: s.id, size: s.size, chunkSize: s.chunkSize, done: [...s.doneSet], received: received(s), complete };
    if (complete) {
      try {
        return { ...body, entry: await finishOnce(s, req) };
      } catch (err) {
        return handleFsError(reply, err);
      }
    }
    return body;
  }
  app.get<{ Params: { id: string } }>('/api/uploads/:id', async (req, reply) => status(req, reply, req.params.id));

  async function chunk(req: FastifyRequest<{ Querystring: { offset?: string } }>, reply: FastifyReply, uploadId: string, via?: string) {
    const s = loadFor(req, uploadId, via);
    const f = s ? null : finishedFor(req, uploadId, via);
    if (f) return { received: f.size, complete: true, entry: f.entry };
    if (!s) return fail(reply, 404, '업로드를 찾을 수 없어요. 처음부터 다시 올려 주세요.');
    const offset = Number(req.query.offset);
    const index = offset / s.chunkSize;
    if (!Number.isInteger(index) || index < 0 || index >= chunkCount(s)) {
      return reply.code(400).send({ error: '조각 위치가 올바르지 않아요.', received: received(s) });
    }
    if (s.doneSet.has(index)) {
      // A piece sent again because its answer got lost: if it was the last one, the browser still needs to hear "done".
      if (s.doneSet.size !== chunkCount(s)) return { received: received(s), complete: false };
      try {
        return { received: s.size, complete: true, entry: await finishOnce(s, req) };
      } catch (err) {
        return handleFsError(reply, err);
      }
    }
    const key = `${s.id}:${index}`;
    if (writing.has(key)) return reply.code(409).send({ error: '이 조각을 이미 받고 있어요.', received: received(s) });

    const expected = chunkLength(s, index);
    let seen = 0;
    const guard = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        seen += chunk.length;
        if (seen > expected) cb(new Error('chunk too large'));
        else cb(null, chunk);
      },
    });
    writing.add(key);
    let failed: NodeJS.ErrnoException | null = null;
    try {
      const sink = fs.createWriteStream(dataPath(s.id), { flags: 'r+', start: offset, highWaterMark: WRITE_BUFFER });
      // Reading slower makes the browser send slower (TCP backpressure); all chunks share one limit.
      const owner = users.byId(s.userId);
      const limit = owner ? memberThrottle(owner, 'up') : null;
      await (limit ? pipeline(req.body as Readable, limit, guard, sink) : pipeline(req.body as Readable, guard, sink));
    } catch (err) {
      failed = err as NodeJS.ErrnoException;
      // The rest of this piece is still on its way and nobody reads it: the next request must not wait behind it.
      reply.header('connection', 'close');
      req.log.warn({ err: failed.message }, `업로드 조각 중단: ${s.id} #${index}`);
    } finally {
      writing.delete(key);
    }
    if (!states.has(s.id)) return fail(reply, 404, '업로드가 취소됐어요.');
    if (failed?.code === 'ENOENT') {
      // What arrived so far is gone from the disk: this upload can only start over.
      forget(s.id);
      return fail(reply, 404, '업로드를 찾을 수 없어요. 처음부터 다시 올려 주세요.');
    }
    if (failed?.code === 'ENOSPC') return fail(reply, 507, 'NAS 저장 공간이 부족해요.');
    // Not all of it arrived, or it couldn't be written (every byte may have come in even so): say so, so the
    // browser sends this piece again (instead of taking it as done).
    if (failed || seen !== expected) return reply.code(503).send({ error: '조각이 다 오지 않았어요. 다시 보낼게요.', received: received(s) });
    s.doneSet.add(index);
    save(s);
    const complete = s.doneSet.size === chunkCount(s);
    if (!complete) return { received: received(s), complete };
    try {
      const entry = await finishOnce(s, req);
      return { received: s.size, complete, entry };
    } catch (err) {
      return handleFsError(reply, err);
    }
  }
  app.put<{ Params: { id: string }; Querystring: { offset?: string } }>('/api/uploads/:id', async (req, reply) => chunk(req, reply, req.params.id));

  app.delete<{ Params: { id: string } }>('/api/uploads/:id', async (req, reply) => {
    const s = loadFor(req, req.params.id);
    if (!s) return fail(reply, 404, '업로드를 찾을 수 없어요.');
    forget(req.params.id);
    audit(req, 'upload-cancel', { path: [s.dir, ...s.sub, s.name].filter(Boolean).join('/') });
    return { ok: true };
  });

  // ------------------------------------------------------------ 받기 링크
  // A visitor sends files into the link's folder (or a sub-folder with their name). They never see what is there.
  const viaLink = (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    if (isBlockedReq(req)) {
      fail(reply, 403, BLOCKED_MESSAGE);
      return null;
    }
    const link = receiveLink(req, req.params.id);
    if (!link) fail(reply, 404, '없거나 만료된 링크예요.');
    return link;
  };
  app.post<{ Params: { id: string }; Body: { name?: unknown; size?: unknown; mtime?: unknown; from?: unknown; sub?: unknown } }>('/api/r/:id/uploads', async (req, reply) => {
    const link = viaLink(req, reply);
    if (!link) return reply;
    try {
      const owner = link.created_by ? users.byId(link.created_by) : undefined;
      if (!owner) throw new PathError(404, '없거나 만료된 링크예요.');
      if (receiveFull(link, typeof req.body?.size === 'number' ? req.body.size : 0)) throw new PathError(507, FULL);
      const from = typeof req.body?.from === 'string' ? req.body.from.trim().slice(0, 40) : '';
      return await start(req, reply, {
        owner,
        dirRel: link.path,
        // Their name, then the folders of a folder they dropped.
        sub: [...(from ? [from.replaceAll('/', '_').replaceAll('\\', '_')] : []), ...(Array.isArray(req.body?.sub) ? req.body.sub : [])].map((p) => incomingName(p)),
        name: incomingName(req.body?.name),
        size: req.body?.size,
        mtime: req.body?.mtime,
        via: link.id,
        from: from || undefined,
      });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });
  app.get<{ Params: { id: string; upload: string } }>('/api/r/:id/uploads/:upload', async (req, reply) => {
    const link = viaLink(req, reply);
    return link ? status(req, reply, req.params.upload, link.id) : reply;
  });
  app.put<{ Params: { id: string; upload: string }; Querystring: { offset?: string } }>('/api/r/:id/uploads/:upload', async (req, reply) => {
    const link = viaLink(req, reply);
    return link ? chunk(req, reply, req.params.upload, link.id) : reply;
  });
  app.delete<{ Params: { id: string; upload: string } }>('/api/r/:id/uploads/:upload', async (req, reply) => {
    const link = viaLink(req, reply);
    if (!link) return reply;
    if (!loadFor(req, req.params.upload, link.id)) return fail(reply, 404, '업로드를 찾을 수 없어요.');
    forget(req.params.upload);
    return { ok: true };
  });
}
