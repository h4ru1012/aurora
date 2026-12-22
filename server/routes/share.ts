import fs from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { burnPasswordCheck, currentUser, FailureLimiter, hashPassword, requireUser, users, verifyPassword } from '../auth.ts';
import { config } from '../config.ts';
import { db, type Share } from '../db.ts';
import { absPath, assertCan, can, canAccess, cleanRel, kindOf, listPath, PathError, statEntry } from '../files.ts';
import { effectiveGrants } from '../groups.ts';
import { makeZip } from '../ops.ts';
import { sendFile } from '../serve.ts';
import { mediaInfo, thumbnail, THUMB_SIZES } from '../thumbs.ts';
import { contentDisposition, fail, randomId, sha256, localDate } from '../util.ts';
import { handleFsError } from './fs.ts';
import { audit, auditBrowse, clientInfo, sameOpening } from '../audit.ts';
import { BLOCKED_MESSAGE, isBlockedReq } from '../blocks.ts';
import { rememberFolders } from '../follow.ts';
import { limitViewing, through, visitorThrottle } from '../throttle.ts';

const unlockLimiter = new FailureLimiter(10, 15 * 60 * 1000);
const ID_RE = /^[A-Za-z0-9]{10}$/;
const cookieName = (id: string) => `aurora_s_${id}`;

function publicShare(s: Share) {
  const name = s.path.split('/').pop() ?? s.path;
  return {
    id: s.id,
    path: s.path,
    name,
    kind: kindOf(name, s.is_dir === 1),
    createdAt: s.created_at,
    expiresAt: s.expires_at,
    hasPassword: !!s.password_hash,
    downloads: s.downloads,
    maxDownloads: s.max_downloads ?? null,
    /** What it shares is in the trash (the link works again once that is put back). */
    trashed: !!s.trash_id,
    used: s.mode !== 'receive' && !!s.max_downloads && s.downloads >= s.max_downloads,
    /** 받기 링크: visitors send files into the folder; downloads = files received. */
    receive: s.mode === 'receive',
    url: `${config.publicUrl}/s/${s.id}`,
  };
}

const getShare = (id: string) =>
  ID_RE.test(id) ? (db.prepare('SELECT * FROM shares WHERE id = ?').get(id) as Share | undefined) : undefined;

/** Admins manage every link; members only the ones they made. */
const mayManage = (req: FastifyRequest, s: Share) => {
  const u = currentUser(req);
  return !!u && (u.role === 'admin' || s.created_by === u.id);
};

/**
 * A member-made link shows only what its maker may share right now: taking the folder (or 'share') away,
 * the grant's end date passing, or hiding a sub-folder from them later all reach the link too.
 */
function linkAllows(s: Share, rel: string): boolean {
  const maker = s.created_by ? users.byId(s.created_by) : undefined;
  if (!maker || maker.role === 'admin') return true;
  return canAccess(maker, rel) && can(maker, rel, 'share');
}

/** How many downloads a link may have: a whole number 1~10000, or null for no limit (anything else: undefined = bad). */
function maxDownloadsOf(v: unknown): number | null | undefined {
  if (v === null || v === undefined || v === 0) return null;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 10_000 ? v : undefined;
}

/** Not expired, not downloaded as many times as it allows, its maker is still let in (a suspended member's links stop until they are let back in), and still allowed. */
const alive = (s: Share | undefined, resuming = false): s is Share => {
  if (!s || s.trash_id || (s.expires_at && s.expires_at <= Date.now())) return false;
  if (!resuming && s.mode !== 'receive' && s.max_downloads && s.downloads >= s.max_downloads) return false;
  const maker = s.created_by ? users.byId(s.created_by) : undefined;
  if (maker && maker.status !== 'active') return false;
  // A 받기 링크 also needs its maker to still be allowed to upload there.
  if (s.mode === 'receive' && maker && maker.role !== 'admin' && !can(maker, s.path, 'upload')) return false;
  return linkAllows(s, s.path);
};

/** A 받기 링크 a visitor may send into right now (alive, the password typed if it has one), or null. */
export function receiveLink(req: FastifyRequest, id: string): Share | null {
  const s = getShare(id);
  return alive(s) && s.mode === 'receive' && s.is_dir === 1 && unlocked(req, s) ? s : null;
}

/** Links that open something right now, for the numbers on 관리. */
export const activeShares = () =>
  (db
    .prepare("SELECT COUNT(*) AS n FROM shares WHERE trash_id IS NULL AND (expires_at IS NULL OR expires_at > ?) AND (mode = 'receive' OR max_downloads IS NULL OR downloads < max_downloads)")
    .get(Date.now()) as { n: number }).n;

/**
 * Downloads under way: a browser that lost the connection (or fetches in pieces) asks for the rest with Range. That is
 * the same download: not counted again, and let through even when it was the last one the link allowed.
 */
const started = new Map<string, number>();
const RESUME_MS = 6 * 60 * 60_000;
const startKey = (req: FastifyRequest, s: Share, rel: string) => `${s.id}|${clientInfo(req).ip}|${rel}`;
const resuming = (req: FastifyRequest, s: Share, rel: string) => !!req.headers.range && (started.get(startKey(req, s, rel)) ?? 0) > Date.now() - RESUME_MS;
function noteStart(req: FastifyRequest, s: Share, rel: string): void {
  if (started.size > 5000) for (const [k, at] of started) if (at < Date.now() - RESUME_MS) started.delete(k);
  if (started.size > 20_000) started.clear();
  started.set(startKey(req, s, rel), Date.now());
}

/** One more file arrived through a 받기 링크. */
export const countReceived = (id: string) => db.prepare('UPDATE shares SET downloads = downloads + 1 WHERE id = ?').run(id);

/** The link as visitors get it right now (null: unknown, expired, its maker suspended, or no longer allowed). */
export function liveShare(id: string): Share | null {
  const s = getShare(id);
  return alive(s) ? s : null;
}

/** The cookie proves the visitor typed the password (bound to the current password hash). */
const unlockValue = (s: Share) => sha256(`${s.id}|${s.password_hash}`);
function unlocked(req: FastifyRequest, s: Share): boolean {
  if (!s.password_hash) return true;
  const u = currentUser(req);
  if (u?.role === 'admin') return true;
  // (alpha_s_… = before the rename)
  return (req.cookies[cookieName(s.id)] ?? req.cookies[`alpha_s_${s.id}`]) === unlockValue(s);
}

/** A path inside the shared folder (or the shared file itself). */
function innerRel(s: Share, sub: unknown): string {
  const rel = cleanRel(sub);
  if (s.is_dir !== 1) {
    if (rel) throw new PathError(404, '파일을 찾을 수 없어요.');
    return s.path;
  }
  const full = rel ? `${s.path}/${rel}` : s.path;
  if (!linkAllows(s, full)) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
  return full;
}

export async function shareRoutes(app: FastifyInstance): Promise<void> {
  // ------------------------------------------------------------- admins

  // Admins see every link; members see (and manage) the links they made.
  app.get('/api/shares', { preHandler: requireUser }, async (req) => {
    const me = currentUser(req)!;
    const rows = (
      me.role === 'admin'
        ? db.prepare('SELECT * FROM shares ORDER BY created_at DESC').all()
        : db.prepare('SELECT * FROM shares WHERE created_by = ? ORDER BY created_at DESC').all(me.id)
    ) as unknown as Share[];
    return { shares: rows.map(publicShare) };
  });

  app.post<{ Body: { path?: unknown; days?: unknown; password?: unknown; maxDownloads?: unknown; receive?: unknown } }>('/api/shares', { preHandler: requireUser }, async (req, reply) => {
    try {
      const rel = cleanRel(req.body?.path);
      if (!rel) throw new PathError(400, '최상위 전체는 공유할 수 없어요.');
      const me = currentUser(req)!;
      assertCan(me, rel, 'share');
      const st = fs.statSync(absPath(rel));
      const receive = req.body?.receive === true;
      if (receive) {
        if (!st.isDirectory()) throw new PathError(400, '받기 링크는 폴더에만 만들 수 있어요.');
        assertCan(me, rel, 'upload');
      }
      // A folder link shows everything inside, so it can't hold a folder this member may not share.
      if (!receive && me.role !== 'admin' && st.isDirectory() && effectiveGrants(me.id).some((g) => g.path.startsWith(rel + '/') && !g.perms.includes('share'))) {
        throw new PathError(403, '안에 공유할 수 없는 폴더가 있어서 링크를 만들 수 없어요.');
      }
      const days = req.body?.days;
      const d = typeof days === 'number' && days > 0 ? Math.min(days, 3650) : null;
      const pw = typeof req.body?.password === 'string' && req.body.password ? req.body.password : null;
      if (pw && pw.length < 4) throw new PathError(400, '링크 비밀번호는 4자 이상으로 해 주세요.');
      const max = receive ? null : maxDownloadsOf(req.body?.maxDownloads);
      if (max === undefined) throw new PathError(400, '내려받기 횟수는 1~10000번으로 정해 주세요.');
      const id = randomId(10);
      const now = Date.now();
      db.prepare('INSERT INTO shares (id, path, is_dir, created_by, created_at, expires_at, password_hash, max_downloads, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        id, rel, st.isDirectory() ? 1 : 0, currentUser(req)!.id, now, d ? now + d * 86_400_000 : null, pw ? hashPassword(pw) : null, max, receive ? 'receive' : null,
      );
      rememberFolders();
      audit(req, 'share', { path: rel, detail: `/s/${id}${receive ? ' · 받기' : ''} · ${d ? `${d}일` : '무기한'}${pw ? ' · 비밀번호' : ''}${max ? ` · ${max}번까지` : ''}` });
      return reply.code(201).send({ share: publicShare(getShare(id)!) });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.patch<{ Params: { id: string }; Body: { days?: unknown; password?: unknown; maxDownloads?: unknown } }>('/api/shares/:id', { preHandler: requireUser }, async (req, reply) => {
    const s = getShare(req.params.id);
    if (!s || !mayManage(req, s)) return fail(reply, 404, '공유 링크를 찾을 수 없어요.');
    const { days, password, maxDownloads } = req.body ?? {};
    // Everything is checked first: one wrong value, and nothing of it is saved.
    const max = maxDownloads === undefined ? null : maxDownloadsOf(maxDownloads);
    if (max === undefined) return fail(reply, 400, '내려받기 횟수는 1~10000번으로 정해 주세요.');
    const noPassword = password === null || password === '';
    if (password !== undefined && !noPassword && !(typeof password === 'string' && password.length >= 4)) return fail(reply, 400, '링크 비밀번호는 4자 이상으로 해 주세요.');
    if (maxDownloads !== undefined) {
      db.prepare('UPDATE shares SET max_downloads = ? WHERE id = ?').run(max, s.id);
    }
    if (days !== undefined) {
      const d = typeof days === 'number' && days > 0 ? Math.min(days, 3650) : null;
      db.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').run(d ? Date.now() + d * 86_400_000 : null, s.id);
    }
    if (password !== undefined) {
      if (noPassword) db.prepare('UPDATE shares SET password_hash = NULL WHERE id = ?').run(s.id);
      else db.prepare('UPDATE shares SET password_hash = ? WHERE id = ?').run(hashPassword(password as string), s.id);
    }
    const now = getShare(s.id)!;
    const changed = [
      days !== undefined ? `기한: ${now.expires_at ? `${localDate(new Date(now.expires_at))}까지` : '없음'}` : '',
      password !== undefined ? (noPassword ? '비밀번호 없앰' : '비밀번호 정함') : '',
      maxDownloads !== undefined ? `횟수: ${now.max_downloads ? `${now.max_downloads}번까지` : '제한 없음'}` : '',
    ];
    audit(req, 'share-edit', { path: s.path, detail: [`/s/${s.id}`, ...changed].filter(Boolean).join(' · ') });
    return { share: publicShare(now) };
  });

  app.delete<{ Params: { id: string } }>('/api/shares/:id', { preHandler: requireUser }, async (req, reply) => {
    const gone = getShare(req.params.id);
    if (gone && !mayManage(req, gone)) return fail(reply, 404, '공유 링크를 찾을 수 없어요.');
    db.prepare('DELETE FROM shares WHERE id = ?').run(req.params.id);
    if (gone) audit(req, 'share-delete', { path: gone.path, detail: `/s/${gone.id}` });
    return { ok: true };
  });

  // ------------------------------------------------------------- visitors

  const open = (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, more = false): Share | null => {
    const s = getShare(req.params.id);
    // A 받기 링크 never shows what is in its folder.
    if (!alive(s, more) || s.mode === 'receive') {
      fail(reply, 404, '없거나 만료된 링크예요.');
      return null;
    }
    if (!unlocked(req, s)) {
      reply.code(401).send({ error: '비밀번호가 필요해요.', locked: true });
      return null;
    }
    return s;
  };

  app.get<{ Params: { id: string }; Querystring: { refresh?: string } }>('/api/s/:id', async (req, reply) => {
    const s = getShare(req.params.id);
    if (!alive(s)) return fail(reply, 404, '없거나 만료된 링크예요.');
    const base = { id: s.id, name: s.path.split('/').pop(), isDir: s.is_dir === 1, expiresAt: s.expires_at, siteName: config.siteName };
    if (!currentUser(req) && req.query.refresh !== '1') auditBrowse(req, `s/${s.id}`);
    // Behind a password nothing about what is shared shows: not its name, not whether it is a folder.
    if (!unlocked(req, s)) return { id: s.id, name: null, isDir: false, expiresAt: s.expires_at, siteName: config.siteName, locked: true };
    if (s.mode === 'receive') return { ...base, locked: false, receive: true };
    try {
      const entry = statEntry(s.path, base.name!);
      if (!entry) throw new PathError(404, '공유된 파일이 지금은 없어요.');
      return { ...base, locked: false, entry };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { password?: unknown } }>('/api/s/:id/unlock', async (req, reply) => {
    if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
    if (unlockLimiter.isBlocked(clientInfo(req).ip)) return fail(reply, 429, '시도가 너무 많아요. 잠시 후 다시 해 주세요.');
    const s = getShare(req.params.id);
    if (!alive(s)) return fail(reply, 404, '없거나 만료된 링크예요.');
    const pw = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!s.password_hash) return { ok: true };
    if (!pw || !verifyPassword(pw, s.password_hash)) {
      if (!pw) burnPasswordCheck('x');
      unlockLimiter.recordFailure(clientInfo(req).ip);
      audit(req, 'share-unlock-fail', { path: s.path, detail: `/s/${s.id}` });
      return fail(reply, 401, '비밀번호가 맞지 않아요.');
    }
    audit(req, 'share-unlock', { path: s.path, detail: `/s/${s.id}` });
    reply.setCookie(cookieName(s.id), unlockValue(s), {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: reply.request.protocol === 'https',
      maxAge: 7 * 86_400,
    });
    return { ok: true };
  });

  app.get<{ Params: { id: string }; Querystring: { path?: string } }>('/api/s/:id/list', async (req, reply) => {
    const s = open(req, reply);
    if (!s) return reply;
    try {
      if (s.is_dir !== 1) throw new PathError(400, '폴더 링크가 아니에요.');
      const rel = innerRel(s, req.query.path);
      // The link is the permission for this subtree, minus what its maker may no longer share.
      const entries = listPath(rel)
        .filter((e) => linkAllows(s, e.path))
        .map((e) => ({ ...e, path: e.path.slice(s.path.length + 1) }));
      return { path: rel.slice(s.path.length + 1), entries };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Params: { id: string }; Querystring: { path?: string; dl?: string } }>('/api/s/:id/file', async (req, reply) => {
    const download = req.query.dl === '1';
    let more = false;
    try {
      const known = getShare(req.params.id);
      more = download && !!known && resuming(req, known, innerRel(known, req.query.path));
    } catch {
      // a wrong path: said below
    }
    const s = open(req, reply, more);
    if (!s) return reply;
    try {
      const rel = innerRel(s, req.query.path);
      return sendFile(req, reply, absPath(rel), {
        download,
        throttle: download || limitViewing() ? visitorThrottle(req) : null,
        onDownload: (bytes) => {
          if (more) return;
          if (download) {
            db.prepare('UPDATE shares SET downloads = downloads + 1 WHERE id = ?').run(s.id);
            noteStart(req, s, rel);
          }
          if (download || !sameOpening(req, rel)) audit(req, download ? 'share-download' : 'share-view', { path: rel, bytes: download ? bytes : 0, detail: `/s/${s.id}` });
        },
        onCached: () => {
          if (download || !sameOpening(req, rel)) audit(req, download ? 'share-download' : 'share-view', { path: rel, detail: `/s/${s.id}` });
        },
      });
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Params: { id: string }; Querystring: { path?: string; size?: string } }>('/api/s/:id/thumb', async (req, reply) => {
    const s = open(req, reply);
    if (!s) return reply;
    try {
      const rel = innerRel(s, req.query.path);
      const want = Number(req.query.size) || 240;
      const size = THUMB_SIZES.find((x) => x >= want) ?? THUMB_SIZES[THUMB_SIZES.length - 1];
      const out = await thumbnail(absPath(rel), size);
      if (!out) return fail(reply, 404, '미리보기를 만들 수 없는 파일이에요.');
      reply.header('cache-control', 'private, max-age=86400');
      return reply.type('image/webp').send(fs.createReadStream(out));
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Params: { id: string }; Querystring: { path?: string } }>('/api/s/:id/info', async (req, reply) => {
    const s = open(req, reply);
    if (!s) return reply;
    try {
      const rel = innerRel(s, req.query.path);
      // Where a photo was taken stays with the owner; link visitors don't get it.
      const { gps: _gps, ...media } = await mediaInfo(absPath(rel));
      return { media };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/api/s/:id/zip', async (req, reply) => {
    const s = open(req, reply);
    if (!s) return reply;
    try {
      const name = s.path.split('/').pop()!;
      const zipped = makeZip([{ abs: absPath(s.path), name, rel: s.path }], (rel) => linkAllows(s, rel));
      const stream = through(zipped, visitorThrottle(req));
      db.prepare('UPDATE shares SET downloads = downloads + 1 WHERE id = ?').run(s.id);
      audit(req, 'share-zip', { path: s.path, detail: `/s/${s.id}` });
      reply.header('content-disposition', contentDisposition('attachment', `${name}.zip`));
      reply.header('cache-control', 'no-store');
      return reply.type('application/zip').send(stream);
    } catch (err) {
      return handleFsError(reply, err);
    }
  });
}
