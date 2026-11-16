// First-run wizard: creates the first admin and basic settings.
// Until it is done the whole site only answers the local network (see localOnlyUntilSetup),
// so nobody on the internet can claim a freshly started NAS before its owner.
import type { FastifyReply, FastifyRequest } from 'fastify';
import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { createSession, hashPassword, publicUser, users } from '../auth.ts';
import { config } from '../config.ts';
import { db, nextUserId, setTopAdmin } from '../db.ts';
import { absPath, cleanName } from '../files.ts';
import { updateSettings } from '../settings.ts';
import { fail } from '../util.ts';
import { USERNAME_RE, validPassword } from './auth.ts';
import { audit } from '../audit.ts';

export const needsSetup = () => !db.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").get();

/** Loopback, private LAN, link-local and Tailscale/CGNAT (100.64/10) addresses. */
export function isLocalIp(ip: string | undefined): boolean {
  if (!ip) return false;
  const v = ip.replace(/^::ffff:/i, '').trim();
  if (v === '::1' || /^(fc|fd|fe8|fe9|fea|feb)/i.test(v)) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/**
 * Before the first admin exists, only local visitors get in. The direct peer must be local, and so
 * must every client address a proxy (nginx, Cloudflare) put in the headers — even when TRUST_PROXY
 * isn't set, so a forgotten setting can't let the internet through.
 */
export function isLocalRequest(req: FastifyRequest): boolean {
  if (!isLocalIp(req.ip) || !isLocalIp(req.socket.remoteAddress)) return false;
  const h = req.headers;
  const forwarded = [
    ...String(h['x-forwarded-for'] ?? '').split(','),
    String(h['x-real-ip'] ?? ''),
    String(h['cf-connecting-ip'] ?? ''),
    ...[...String(h.forwarded ?? '').matchAll(/for="?\[?([^\]";,]+)/gi)].map((m) => m[1]),
  ]
    .map((x) => x.trim())
    .filter(Boolean);
  return forwarded.every(isLocalIp);
}

let setupDone = false;
/** onRequest hook: blocks non-local visitors while setup is pending. */
export async function localOnlyUntilSetup(req: FastifyRequest, reply: FastifyReply) {
  if (setupDone) return;
  if (!needsSetup()) {
    setupDone = true;
    return;
  }
  if (req.url === '/healthz' || isLocalRequest(req)) return;
  return reply
    .code(403)
    .type('text/plain; charset=utf-8')
    .send('설치 마법사가 아직 끝나지 않았어요.\n끝날 때까지는 LAN에서만 열 수 있어요.\n');
}

const SUGGESTED = ['사진', '영상', '문서'];

export async function setupRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/setup', async () => {
    if (!needsSetup()) return { needed: false };
    let existing: string[] = [];
    try {
      existing = fs.readdirSync(config.filesRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('@') && !d.name.startsWith('#')).map((d) => d.name);
    } catch {
      // empty
    }
    return { needed: true, filesRoot: config.filesRoot, existing, suggested: SUGGESTED, siteName: config.siteName };
  });

  app.post<{ Body: Record<string, unknown> }>('/api/setup', async (req, reply) => {
    if (!needsSetup()) return fail(reply, 409, '이미 설정이 끝났어요.');
    const b = req.body ?? {};
    const username = String(b.username ?? '');
    const name = String(b.name ?? '').trim().slice(0, 40) || username;
    if (!USERNAME_RE.test(username)) return fail(reply, 400, '아이디는 영문과 숫자 4~20자로 만들어 주세요.');
    if (!validPassword(b.password)) return fail(reply, 400, '비밀번호는 8자 이상이어야 해요.');

    let folders: string[];
    try {
      folders = Array.isArray(b.folders) ? b.folders.map((f) => cleanName(f)) : [];
    } catch {
      return fail(reply, 400, '폴더 이름에 쓸 수 없는 글자가 있어요.');
    }
    try {
      updateSettings({
        siteName: b.siteName ?? config.siteName,
        signupOpen: b.signupOpen === true,
        cdnEnabled: b.cdnEnabled === true,
        ...(typeof b.cdnFolder === 'string' && b.cdnFolder.trim() ? { cdnFolder: b.cdnFolder } : {}),
      });
    } catch (err) {
      return fail(reply, 400, (err as Error).message);
    }
    for (const f of folders) fs.mkdirSync(absPath(f), { recursive: true });
    if (b.cdnEnabled === true) fs.mkdirSync(absPath(config.cdnFolder), { recursive: true });

    const existing = users.byUsername(username);
    let id: number;
    if (existing) {
      // e.g. someone signed up with this name before setup: it becomes the admin.
      db.prepare("UPDATE users SET role = 'admin', status = 'active', name = ?, password_hash = ? WHERE id = ?").run(name, hashPassword(b.password), existing.id);
      id = existing.id;
    } else {
      id = Number(
        db
          .prepare("INSERT INTO users (id, username, name, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, 'admin', 'active', ?)")
          .run(nextUserId(), username, name, hashPassword(b.password), Date.now()).lastInsertRowid,
      );
    }
    setTopAdmin(id); // whoever sets the site up is its 최고관리자
    setupDone = true;
    req.log.info(`[aurora] 초기 설정 완료, 관리자: ${username}`);
    createSession(reply, id, true);
    audit(req, 'setup', { userId: id, detail: `관리자 @${username}` });
    return { user: publicUser(users.byId(id)!) };
  });
}
