import fs from 'node:fs';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { currentUser, requireUser, users } from '../auth.ts';
import { config } from '../config.ts';
import { absPath, assertCan, cleanName, cleanRel, freeName, internalPath, PathError, setOwner, statEntry } from '../files.ts';
import { moveFs } from '../ops.ts';
import { fail, randomId } from '../util.ts';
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
}

const ID_RE = /^[A-Za-z0-9]{16}$/;
const dataPath = (id: string) => path.join(UPLOADS, `${id}.part`);
const statePath = (id: string) => path.join(UPLOADS, `${id}.json`);
const states = new Map<string, UploadState & { doneSet: Set<number> }>();

/** The upload, if this user started it (admins may touch any). */
function loadFor(req: FastifyRequest, id: string) {
  const s = load(id);
  const u = currentUser(req);
  return s && u && (u.role === 'admin' || s.userId === u.id) ? s : null;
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
  const finished = new Map<string, { userId: number; size: number; entry: unknown; at: number }>();
  const finishedFor = (req: FastifyRequest, id: string) => {
    const now = Date.now();
    for (const [k, v] of finished) if (now - v.at > 10 * 60_000) finished.delete(k);
    const f = finished.get(id);
    const u = currentUser(req);
    return f && u && (u.role === 'admin' || f.userId === u.id) ? f : null;
  };

  function finalize(s: UploadState & { doneSet: Set<number> }, req: FastifyRequest) {
    // Checked again now that every byte is here: uploads started side by side each passed the first check
    // alone, so together they could go over a limit; and the permission may have changed on the way.
    try {
      const owner = users.byId(s.userId);
      if (!owner) throw new PathError(404, '업로드를 찾을 수 없어요. 처음부터 다시 올려 주세요.');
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
    const name = freeName(dirAbs, s.name);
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
    setOwner(rel, s.userId, s.size);
    addFolderSize(rel, s.size);
    audit(req, 'upload', { userId: s.userId, path: rel, bytes: s.size });
    invalidateUsage();
    return statEntry(rel, name);
  }

  function finishOnce(s: UploadState & { doneSet: Set<number> }, req: FastifyRequest) {
    const running = finishing.get(s.id);
    if (running) return running;
    const p = Promise.resolve()
      .then(() => finalize(s, req))
      .then((entry) => {
        finished.set(s.id, { userId: s.userId, size: s.size, entry, at: Date.now() });
        return entry;
      })
      .finally(() => finishing.delete(s.id));
    finishing.set(s.id, p);
    return p;
  }

  app.addHook('preHandler', requireUser);
  app.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));

  app.get('/api/uploads/config', async () => ({ chunkSize: config.chunkSize, parallel: config.uploadParallel, maxSize: config.maxUploadSize }));

  app.post<{ Body: { dir?: unknown; name?: unknown; size?: unknown; sub?: unknown; mtime?: unknown } }>('/api/uploads', async (req, reply) => {
    try {
      const { dir, name, size, sub, mtime } = req.body ?? {};
      const dirRel = cleanRel(dir);
      const fileName = cleanName(name);
      const subParts = Array.isArray(sub) ? sub.map((p) => cleanName(p)) : [];
      if (subParts.length > 20) throw new PathError(400, '폴더가 너무 깊어요.');
      if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) throw new PathError(400, '파일 크기가 올바르지 않아요.');
      if (size > config.maxUploadSize) throw new PathError(413, '파일이 너무 커요.');
      assertCan(currentUser(req)!, dirRel, 'upload');
      // A dropped folder lands in sub-folders: permissions and size limits are those of where the file really ends up.
      const finalDir = [dirRel, ...subParts].filter(Boolean).join('/');
      if (finalDir !== dirRel) assertCan(currentUser(req)!, finalDir, 'upload');
      assertUploadAllowed(currentUser(req)!, finalDir, size as number);
      const dirAbs = absPath(dirRel);
      if (!fs.statSync(dirAbs).isDirectory()) throw new PathError(400, '올릴 곳이 폴더가 아니에요.');
      const disk = fs.statfsSync(config.filesRoot);
      if (disk.bavail * disk.bsize < size + 512 * 1024 ** 2) throw new PathError(507, 'NAS 저장 공간이 부족해요.');

      // Unfinished uploads per person are capped (each is a file on the NAS): the oldest left-behind ones go first.
      const userId = currentUser(req)!.id;
      const open = [...states.values()].filter((x) => x.userId === userId).sort((a, b) => a.createdAt - b.createdAt);
      for (const old of open.slice(0, Math.max(0, open.length - OPEN_UPLOADS_PER_USER + 1))) if (!finishing.has(old.id)) forget(old.id);

      const id = randomId(16);
      fs.closeSync(fs.openSync(dataPath(id), 'w'));
      fs.truncateSync(dataPath(id), size); // chunks can land in any order
      const s = {
        id,
        userId: currentUser(req)!.id,
        dir: dirRel,
        sub: subParts,
        name: fileName,
        size,
        chunkSize: config.chunkSize,
        done: [],
        createdAt: Date.now(),
        mtime: typeof mtime === 'number' && mtime > 0 ? mtime : undefined,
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
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/api/uploads/:id', async (req, reply) => {
    const s = loadFor(req, req.params.id);
    const f = s ? null : finishedFor(req, req.params.id);
    if (f) return { id: req.params.id, size: f.size, received: f.size, complete: true, entry: f.entry };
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
  });

  app.put<{ Params: { id: string }; Querystring: { offset?: string } }>('/api/uploads/:id', async (req, reply) => {
    const s = loadFor(req, req.params.id);
    const f = s ? null : finishedFor(req, req.params.id);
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
    try {
      const sink = fs.createWriteStream(dataPath(s.id), { flags: 'r+', start: offset, highWaterMark: WRITE_BUFFER });
      // Reading slower makes the browser send slower (TCP backpressure); all chunks share one limit.
      const limit = memberThrottle(currentUser(req)!, 'up');
      await (limit ? pipeline(req.body as Readable, limit, guard, sink) : pipeline(req.body as Readable, guard, sink));
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, `업로드 조각 중단: ${s.id} #${index}`);
    } finally {
      writing.delete(key);
    }
    if (!states.has(s.id)) return fail(reply, 404, '업로드가 취소됐어요.');
    // Not all of it arrived: say so, so the browser sends this piece again (instead of taking it as done).
    if (seen !== expected) return reply.code(503).send({ error: '조각이 다 오지 않았어요. 다시 보낼게요.', received: received(s) });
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
  });

  app.delete<{ Params: { id: string } }>('/api/uploads/:id', async (req, reply) => {
    if (!loadFor(req, req.params.id)) return fail(reply, 404, '업로드를 찾을 수 없어요.');
    forget(req.params.id);
    audit(req, 'upload-cancel');
    return { ok: true };
  });
}
