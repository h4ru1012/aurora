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
import { db, DEFAULT_PERMS, nextUserId, type Invite } from '../db.ts';
import { fail } from '../util.ts';
import { audit } from '../audit.ts';
import { BLOCKED_MESSAGE, isBlocked, recordLoginFailure } from '../blocks.ts';
import { clientInfo } from '../audit.ts';
import { groups } from '../groups.ts';
import { usageOf } from '../limits.ts';
import { legalDocs } from '../legal.ts';

export const USERNAME_RE = /^[A-Za-z0-9]{4,20}$/;
export const MIN_PASSWORD = 8;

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
      loginTitle: s.loginTitle,
      shareDefaultDays: s.shareDefaultDays,
    };
  });

  app.post<{ Body: { username?: unknown; password?: unknown; remember?: unknown } }>(
    '/api/auth/login',
    async (req, reply) => {
      if (isBlocked(clientInfo(req).ip)) return fail(reply, 403, BLOCKED_MESSAGE);
      const { username, password, remember } = req.body ?? {};
      if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
        return fail(reply, 400, '아이디와 비밀번호를 입력해 주세요.');
      }
      const u = users.byUsername(username.trim());
      const ok = u ? verifyPassword(password, u.password_hash) : (burnPasswordCheck(password), false);
      if (!u || !ok) {
        audit(req, 'login-fail', { userId: u?.id ?? null, detail: `아이디: ${username.trim().slice(0, 40)}` });
        const r = recordLoginFailure(req, username.trim());
        if (r.blocked) {
          audit(req, 'ip-blocked', { userId: null, detail: `${clientInfo(req).ip} · ${r.failures}번 틀림` });
          return fail(reply, 403, BLOCKED_MESSAGE);
        }
        return fail(reply, 401, '아이디나 비밀번호가 맞지 않아요.');
      }
      // Status is only revealed after a correct password.
      if (u.status !== 'active') {
        audit(req, 'login-fail', { userId: u.id, detail: u.status === 'pending' ? '승인 대기 중' : '정지된 계정' });
        return fail(reply, 403, u.status === 'pending' ? '아직 관리자 승인을 기다리고 있어요.' : '정지된 계정이에요. 관리자에게 문의해 주세요.');
      }
      createSession(reply, u.id, remember === true);
      audit(req, 'login', { userId: u.id, detail: remember === true ? '로그인 상태 유지' : undefined });
      db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(Date.now(), u.id);
      return { user: publicUser(u) };
    },
  );

  app.post('/api/auth/logout', async (req, reply) => {
    if (currentUser(req)) audit(req, 'logout');
    destroySession(req, reply);
    return { ok: true };
  });

  // Public: anyone can read the terms and privacy policy (login page links here).
  app.get('/api/legal', async () => legalDocs());

  app.post<{ Body: { version?: unknown } }>('/api/me/consent', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    const v = getSettings().legalVersion;
    if (req.body?.version !== v) return fail(reply, 409, '약관이 방금 바뀌었어요. 새로 고쳐서 다시 읽어 주세요.');
    db.prepare('UPDATE users SET terms_version = ?, terms_agreed_at = ? WHERE id = ?').run(v, Date.now(), u.id);
    audit(req, 'consent', { detail: `이용약관·개인정보 처리방침 버전 ${v}` });
    return { user: publicUser(users.byId(u.id)!) };
  });

  // A member deletes their own account (their uploaded files stay).
  app.post<{ Body: { password?: unknown } }>('/api/me/withdraw', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    if (u.role === 'admin') return fail(reply, 400, '관리자는 스스로 탈퇴할 수 없어요. 다른 관리자에게 부탁하거나 관리자 권한을 먼저 넘겨 주세요.');
    if (typeof req.body?.password !== 'string' || !verifyPassword(req.body.password, u.password_hash)) {
      return fail(reply, 400, '비밀번호가 맞지 않아요.');
    }
    audit(req, 'withdraw', { detail: `${u.name} (@${u.username})` });
    db.prepare('UPDATE invite_uses SET outcome = ? WHERE user_id = ?').run('deleted', u.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id); // sessions, folders, groups cascade
    destroySession(req, reply);
    return { ok: true };
  });

  app.post<{ Body: { username?: unknown; name?: unknown; password?: unknown; inviteCode?: unknown; agree?: unknown } }>(
    '/api/auth/signup',
    async (req, reply) => {
      if (isBlocked(clientInfo(req).ip)) return fail(reply, 403, BLOCKED_MESSAGE);
      if (signupLimiter.isBlocked(req.ip)) return fail(reply, 429, '가입 시도가 너무 많아요. 나중에 다시 해 주세요.');
      const { username, name, password, inviteCode, agree } = req.body ?? {};
      if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
        return fail(reply, 400, '아이디는 영문과 숫자 4~20자로 만들어 주세요.');
      }
      const displayName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
      if (!displayName) return fail(reply, 400, '이름을 입력해 주세요.');
      if (!validPassword(password)) return fail(reply, 400, `비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`);
      if (getSettings().legalRequired && agree !== true) return fail(reply, 400, '이용약관과 개인정보 처리방침에 동의해 주세요.');

      // An invite code lets someone apply while open signup is off and pre-selects their folders.
      // Either way the admin approves every new member.
      let invite: Invite | undefined;
      const code = typeof inviteCode === 'string' ? inviteCode.trim().toUpperCase() : '';
      if (code) {
        invite = db.prepare('SELECT * FROM invites WHERE upper(code) = ?').get(code) as Invite | undefined;
        const usable = invite && invite.uses < invite.max_uses && (!invite.expires_at || invite.expires_at > Date.now());
        if (!usable) {
          signupLimiter.recordFailure(req.ip);
          return fail(reply, 400, '초대 코드가 맞지 않거나 이미 쓰였어요.');
        }
      }
      if (!invite && !getSettings().signupOpen) return fail(reply, 403, '지금은 초대 코드가 있어야 가입할 수 있어요.');
      if (users.byUsername(username)) return fail(reply, 409, '이미 쓰고 있는 아이디예요.');

      db.exec('BEGIN');
      let id: number;
      try {
        const res = db
          .prepare("INSERT INTO users (id, username, name, password_hash, role, status, created_at, invite_code, terms_version, terms_agreed_at) VALUES (?, ?, ?, ?, 'user', 'pending', ?, ?, ?, ?)")
          .run(nextUserId(), username, displayName, hashPassword(password), Date.now(), invite?.code ?? null, agree === true ? getSettings().legalVersion : null, agree === true ? Date.now() : null);
        id = Number(res.lastInsertRowid);
        if (invite) {
          db.prepare('UPDATE invites SET uses = uses + 1 WHERE code = ?').run(invite.code);
          db.prepare('INSERT INTO invite_uses (code, user_id, username, name, used_at) VALUES (?, ?, ?, ?, ?)').run(
            invite.code, id, username, displayName, Date.now(),
          );
          users.setFolders(id, (JSON.parse(invite.folders) as string[]).map((path) => ({ path, perms: [...DEFAULT_PERMS], ownOnly: false })));
          groups.setUserGroups(id, JSON.parse(invite.groups || '[]') as number[]);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      audit(req, 'signup', { userId: id, detail: invite ? `초대 코드 ${invite.code}` : undefined });
      // Counts towards the limit so nobody can flood the approval list.
      if (!invite) signupLimiter.recordFailure(req.ip);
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
      audit(req, 'password');
      return { ok: true };
    },
  );

  app.get('/api/me/usage', { preHandler: requireUser }, async (req) => usageOf(currentUser(req)!));

  /** A member's own activity log (newest first, "더 보기" with before=<id>). */
  app.get<{ Querystring: { before?: string; limit?: string } }>('/api/me/activity', { preHandler: requireUser }, async (req) => {
    const u = currentUser(req)!;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const rows = db
      .prepare(
        `SELECT id, action, path, bytes, at, ip, country, ua, detail, user_id AS userId, ? AS username, ? AS name
         FROM activity WHERE user_id = ? AND id < ? AND action NOT IN ('browse') ORDER BY id DESC LIMIT ?`,
      )
      .all(u.username, u.name, u.id, before, limit + 1) as { id: number }[];
    return { activity: rows.slice(0, limit), more: rows.length > limit };
  });

  app.post<{ Body: { name?: unknown } }>('/api/me/profile', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
    if (!name) return fail(reply, 400, '이름을 입력해 주세요.');
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, u.id);
    audit(req, 'profile', { detail: `이름: ${name}` });
    return { user: publicUser(users.byId(u.id)!) };
  });
}
