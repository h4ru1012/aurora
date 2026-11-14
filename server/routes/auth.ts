import type { FastifyInstance } from 'fastify';
import {
  FailureLimiter,
  burnPasswordCheck,
  createSession,
  currentUser,
  destroySession,
  destroyUserSessions,
  hashPassword,
  publicUser,
  requireUser,
  users,
  verifyPassword,
} from '../auth.ts';
import { config } from '../config.ts';
import { getSettings } from '../settings.ts';
import { needsSetup } from './setup.ts';
import { db, type Invite } from '../db.ts';
import { fail } from '../util.ts';

export const USERNAME_RE = /^[A-Za-z0-9]{4,20}$/;
export const MIN_PASSWORD = 8;

const loginLimiter = new FailureLimiter(10, 15 * 60 * 1000);
const signupLimiter = new FailureLimiter(5, 60 * 60 * 1000);

export function validPassword(p: unknown): p is string {
  return typeof p === 'string' && p.length >= MIN_PASSWORD && p.length <= 200;
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/me', async (req) => {
    const u = currentUser(req);
    const s = getSettings();
    return {
      user: u ? publicUser(u) : null,
      setupRequired: needsSetup(),
      siteName: config.siteName,
      signupOpen: s.signupOpen,
      loginNotice: s.loginNotice,
      shareDefaultDays: s.shareDefaultDays,
    };
  });

  app.post<{ Body: { username?: unknown; password?: unknown; remember?: unknown } }>(
    '/api/auth/login',
    async (req, reply) => {
      if (loginLimiter.isBlocked(req.ip)) return fail(reply, 429, '로그인 시도가 너무 많아요. 잠시 후 다시 해 주세요.');
      const { username, password, remember } = req.body ?? {};
      if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
        return fail(reply, 400, '아이디와 비밀번호를 입력해 주세요.');
      }
      const u = users.byUsername(username.trim());
      const ok = u ? verifyPassword(password, u.password_hash) : (burnPasswordCheck(password), false);
      if (!u || !ok) {
        loginLimiter.recordFailure(req.ip);
        return fail(reply, 401, '아이디나 비밀번호가 맞지 않아요.');
      }
      // Status is only revealed after a correct password.
      if (u.status === 'pending') return fail(reply, 403, '아직 관리자 승인을 기다리고 있어요.');
      if (u.status === 'disabled') return fail(reply, 403, '정지된 계정이에요. 관리자에게 문의해 주세요.');
      createSession(reply, u.id, remember === true);
      db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(Date.now(), u.id);
      return { user: publicUser(u) };
    },
  );

  app.post('/api/auth/logout', async (req, reply) => {
    destroySession(req, reply);
    return { ok: true };
  });

  app.post<{ Body: { username?: unknown; name?: unknown; password?: unknown; inviteCode?: unknown } }>(
    '/api/auth/signup',
    async (req, reply) => {
      if (signupLimiter.isBlocked(req.ip)) return fail(reply, 429, '가입 시도가 너무 많아요. 나중에 다시 해 주세요.');
      const { username, name, password, inviteCode } = req.body ?? {};
      if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
        return fail(reply, 400, '아이디는 영문과 숫자 4~20자로 만들어 주세요.');
      }
      const displayName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
      if (!displayName) return fail(reply, 400, '이름을 입력해 주세요.');
      if (!validPassword(password)) return fail(reply, 400, `비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`);

      let invite: Invite | undefined;
      const code = typeof inviteCode === 'string' ? inviteCode.trim() : '';
      if (code) {
        invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(code) as Invite | undefined;
        const usable = invite && invite.uses < invite.max_uses && (!invite.expires_at || invite.expires_at > Date.now());
        if (!usable) {
          signupLimiter.recordFailure(req.ip);
          return fail(reply, 400, '초대 코드가 맞지 않거나 이미 쓰였어요.');
        }
      }
      if (!invite && !getSettings().signupOpen) return fail(reply, 403, '지금은 초대 코드가 있어야 가입할 수 있어요.');
      if (users.byUsername(username)) return fail(reply, 409, '이미 쓰고 있는 아이디예요.');

      const status = invite ? 'active' : 'pending';
      db.exec('BEGIN');
      try {
        const res = db
          .prepare("INSERT INTO users (username, name, password_hash, role, status, created_at) VALUES (?, ?, ?, 'user', ?, ?)")
          .run(username, displayName, hashPassword(password), status, Date.now());
        const id = Number(res.lastInsertRowid);
        if (invite) {
          db.prepare('UPDATE invites SET uses = uses + 1 WHERE code = ?').run(invite.code);
          users.setFolders(id, JSON.parse(invite.folders) as string[]);
        }
        db.exec('COMMIT');
        if (invite) {
          createSession(reply, id, false);
          return reply.code(201).send({ user: publicUser(users.byId(id)!), pending: false });
        }
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      // Counts towards the limit so nobody can flood the approval list.
      signupLimiter.recordFailure(req.ip);
      return reply.code(201).send({ user: null, pending: true });
    },
  );

  app.post<{ Body: { current?: unknown; next?: unknown } }>(
    '/api/me/password',
    { preHandler: requireUser },
    async (req, reply) => {
      const u = currentUser(req)!;
      const { current, next } = req.body ?? {};
      if (typeof current !== 'string' || !verifyPassword(current, u.password_hash)) {
        return fail(reply, 400, '지금 비밀번호가 맞지 않아요.');
      }
      if (!validPassword(next)) return fail(reply, 400, `새 비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), u.id);
      destroyUserSessions(u.id, req); // other devices are logged out
      return { ok: true };
    },
  );

  app.post<{ Body: { name?: unknown } }>('/api/me/profile', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
    if (!name) return fail(reply, 400, '이름을 입력해 주세요.');
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, u.id);
    return { user: publicUser(users.byId(u.id)!) };
  });
}
