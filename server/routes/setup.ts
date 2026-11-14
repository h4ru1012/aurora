// First-run wizard: creates the first admin and basic settings.
// Only works while there is no admin, and only with the one-time code printed in the server log
// (so nobody on the internet can claim a freshly started NAS before its owner).
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { createSession, FailureLimiter, hashPassword, publicUser, users } from '../auth.ts';
import { config } from '../config.ts';
import { db } from '../db.ts';
import { absPath, cleanName } from '../files.ts';
import { updateSettings } from '../settings.ts';
import { fail } from '../util.ts';
import { USERNAME_RE, validPassword } from './auth.ts';

export const needsSetup = () => !db.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").get();

let code: string | null = null;
/** The code to show in the log (made once per server start, only while setup is needed). */
export function setupCode(): string | null {
  if (!needsSetup()) return (code = null);
  code ??= Array.from(crypto.randomBytes(6), (b) => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[b % 31]).join('').replace(/^(...)(...)$/, '$1-$2');
  return code;
}

const limiter = new FailureLimiter(10, 15 * 60 * 1000);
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

  app.post<{ Body: Record<string, unknown> }>('/api/setup/check', async (req, reply) => {
    if (!needsSetup()) return fail(reply, 409, '이미 설정이 끝났어요.');
    if (limiter.isBlocked(req.ip)) return fail(reply, 429, '시도가 너무 많아요. 잠시 후 다시 해 주세요.');
    const given = String(req.body?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (given !== setupCode()!.replace('-', '')) {
      limiter.recordFailure(req.ip);
      return fail(reply, 403, '설치 코드가 맞지 않아요. 서버 기록(로그)을 다시 확인해 주세요.');
    }
    return { ok: true };
  });

  app.post<{ Body: Record<string, unknown> }>('/api/setup', async (req, reply) => {
    if (!needsSetup()) return fail(reply, 409, '이미 설정이 끝났어요.');
    if (limiter.isBlocked(req.ip)) return fail(reply, 429, '시도가 너무 많아요. 잠시 후 다시 해 주세요.');
    const b = req.body ?? {};
    const given = String(b.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (given !== setupCode()!.replace('-', '')) {
      limiter.recordFailure(req.ip);
      return fail(reply, 403, '설치 코드가 맞지 않아요.');
    }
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
          .prepare("INSERT INTO users (username, name, password_hash, role, status, created_at) VALUES (?, ?, ?, 'admin', 'active', ?)")
          .run(username, name, hashPassword(b.password), Date.now()).lastInsertRowid,
      );
    }
    code = null;
    req.log.info(`[alpha] 초기 설정 완료, 관리자: ${username}`);
    createSession(reply, id, true);
    return { user: publicUser(users.byId(id)!) };
  });
}
