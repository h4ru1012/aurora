import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { currentUser, destroyUserSessions, hashPassword, publicUser, requireAdmin, users } from '../auth.ts';
import { config } from '../config.ts';
import { db, type Invite, type Role, type UserStatus } from '../db.ts';
import { cleanRel, isHiddenName, PathError } from '../files.ts';
import { fail, randomId } from '../util.ts';
import { validPassword } from './auth.ts';

const ROLES: Role[] = ['admin', 'user'];
const STATUSES: UserStatus[] = ['pending', 'active', 'disabled'];

/** Folder list from the client: clean, top-level, existing folders only. */
function cleanFolders(input: unknown): string[] {
  if (!Array.isArray(input)) throw new PathError(400, '폴더 목록이 올바르지 않아요.');
  const out = new Set<string>();
  for (const f of input) {
    const rel = cleanRel(f);
    if (!rel) continue;
    out.add(rel);
  }
  return [...out];
}

function publicInvite(i: Invite) {
  return {
    code: i.code,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
    maxUses: i.max_uses,
    uses: i.uses,
    folders: JSON.parse(i.folders) as string[],
  };
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAdmin);

  app.get('/api/admin/users', async () => ({ users: users.all().map(publicUser) }));

  app.patch<{ Params: { id: string }; Body: { role?: unknown; status?: unknown; name?: unknown; folders?: unknown; password?: unknown } }>(
    '/api/admin/users/:id',
    async (req, reply) => {
      const me = currentUser(req)!;
      const target = users.byId(Number(req.params.id));
      if (!target) return fail(reply, 404, '회원을 찾을 수 없어요.');
      const { role, status, name, folders, password } = req.body ?? {};
      const isSelf = target.id === me.id;

      if (role !== undefined) {
        if (!ROLES.includes(role as Role)) return fail(reply, 400, '권한이 올바르지 않아요.');
        if (isSelf && role !== 'admin') return fail(reply, 400, '내 관리자 권한은 내려놓을 수 없어요.');
        db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role as string, target.id);
      }
      if (status !== undefined) {
        if (!STATUSES.includes(status as UserStatus)) return fail(reply, 400, '상태가 올바르지 않아요.');
        if (isSelf && status !== 'active') return fail(reply, 400, '내 계정은 정지할 수 없어요.');
        db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status as string, target.id);
        if (status !== 'active') destroyUserSessions(target.id);
      }
      if (name !== undefined) {
        const n = typeof name === 'string' ? name.trim().slice(0, 40) : '';
        if (!n) return fail(reply, 400, '이름을 입력해 주세요.');
        db.prepare('UPDATE users SET name = ? WHERE id = ?').run(n, target.id);
      }
      if (folders !== undefined) users.setFolders(target.id, cleanFolders(folders));
      if (password !== undefined) {
        if (!validPassword(password)) return fail(reply, 400, '비밀번호는 8자 이상이어야 해요.');
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), target.id);
        if (!isSelf) destroyUserSessions(target.id);
      }
      return { user: publicUser(users.byId(target.id)!) };
    },
  );

  app.delete<{ Params: { id: string } }>('/api/admin/users/:id', async (req, reply) => {
    const me = currentUser(req)!;
    const target = users.byId(Number(req.params.id));
    if (!target) return fail(reply, 404, '회원을 찾을 수 없어요.');
    if (target.id === me.id) return fail(reply, 400, '내 계정은 지울 수 없어요.');
    db.prepare('DELETE FROM users WHERE id = ?').run(target.id); // sessions + folders cascade
    return { ok: true };
  });

  // ------------------------------------------------------------- invites

  app.get('/api/admin/invites', async () => {
    const rows = db.prepare('SELECT * FROM invites ORDER BY created_at DESC').all() as unknown as Invite[];
    return { invites: rows.map(publicInvite) };
  });

  app.post<{ Body: { days?: unknown; maxUses?: unknown; folders?: unknown } }>('/api/admin/invites', async (req, reply) => {
    const me = currentUser(req)!;
    const { days, maxUses, folders } = req.body ?? {};
    const d = typeof days === 'number' && days > 0 ? Math.min(days, 365) : null;
    const uses = typeof maxUses === 'number' && Number.isInteger(maxUses) ? Math.min(Math.max(maxUses, 1), 100) : 1;
    const list = folders === undefined ? [] : cleanFolders(folders);
    // Readable code: ALPHA-XXXX-XXXX
    const code = `${config.siteName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'INVITE'}-${randomId(4).toUpperCase()}-${randomId(4).toUpperCase()}`;
    const now = Date.now();
    db.prepare('INSERT INTO invites (code, created_by, created_at, expires_at, max_uses, uses, folders) VALUES (?, ?, ?, ?, ?, 0, ?)').run(
      code, me.id, now, d ? now + d * 86_400_000 : null, uses, JSON.stringify(list),
    );
    const row = db.prepare('SELECT * FROM invites WHERE code = ?').get(code) as unknown as Invite;
    return reply.code(201).send({ invite: publicInvite(row) });
  });

  app.delete<{ Params: { code: string } }>('/api/admin/invites/:code', async (req) => {
    db.prepare('DELETE FROM invites WHERE code = ?').run(req.params.code);
    return { ok: true };
  });

  // --------------------------------------------------------------- stats

  app.get('/api/admin/stats', async () => {
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const one = (sql: string, ...args: (number | string)[]) => (db.prepare(sql).get(...args) as { n: number }).n;
    return {
      members: one("SELECT COUNT(*) AS n FROM users WHERE status != 'pending'"),
      pending: one("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'"),
      downloadsToday: one("SELECT COUNT(*) AS n FROM activity WHERE action = 'download' AND at >= ?", dayStart.getTime()),
      bytesToday: one("SELECT COALESCE(SUM(bytes), 0) AS n FROM activity WHERE action = 'download' AND at >= ?", dayStart.getTime()),
      activeShares: one('SELECT COUNT(*) AS n FROM shares WHERE expires_at IS NULL OR expires_at > ?', Date.now()),
    };
  });

  app.get<{ Querystring: { limit?: string } }>('/api/admin/activity', async (req) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
    const rows = db
      .prepare(
        `SELECT a.id, a.action, a.path, a.bytes, a.at, u.username, u.name
         FROM activity a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.at DESC LIMIT ?`,
      )
      .all(limit);
    return { activity: rows };
  });

  /** Top-level folders, for the permission picker. */
  app.get('/api/admin/folders', async () => {
    const names = fs
      .readdirSync(config.filesRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !isHiddenName(d.name))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, 'ko'));
    return { folders: names };
  });
}
