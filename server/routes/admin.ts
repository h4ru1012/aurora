import crypto from 'node:crypto';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { signupNeedsDiscord } from '../discord.ts';
import { currentUser, destroyUserSessions, goneWithEmail, hashPassword, markGone, publicUser, requireAdmin, users } from '../auth.ts';
import { config } from '../config.ts';
import { db, DEFAULT_PERMS, normalizePerms, setTopAdmin, topAdminId, type Grant, type Perm, type Invite, type Role, type UserStatus } from '../db.ts';
import { cleanRel, forgetOwners, isHiddenName, PathError } from '../files.ts';
import { contentDisposition, fail, localDate } from '../util.ts';
import { validPassword } from './auth.ts';
import { audit } from '../audit.ts';
import { bumpGrants, groups } from '../groups.ts';
import { cleanScreens, parseScreens, screensText } from '../screens.ts';
import { emailRequired } from '../email.ts';
import { approvedMail, mailInfo, sendMail } from '../mail.ts';
import { CONTAINER_DIR } from '../containers.ts';
import { removeAppPasswords } from '../apppass.ts';
import { LIST_BODY } from '../body.ts';
import { countPasskeys, removePasskeys } from '../passkeys.ts';
import { findDuplicates, forgetDuplicates, lastDuplicates, safeToTrash, unchanged } from '../duplicates.ts';
import { runJob } from '../jobs.ts';
import { DOWNLOAD_BYTES, DOWNLOADS, forgetFolderSizes } from '../limits.ts';
import { ACTION_NAMES } from '../notify.ts';
import { trashMany } from '../ops.ts';
import { shortUA } from '../ua.ts';
import { handleFsError, invalidateUsage, retireAccountFiles } from './fs.ts';
import { activeShares } from './share.ts';
import { followMovedFolders, rememberFolders } from '../follow.ts';

const ROLES: Role[] = ['admin', 'user'];
const untilText = (g: Grant) => (g.until ? `·${localDate(new Date(g.until))}까지` : '');
const PERM_KO: Record<Perm, string> = { list: '목록', open: '열기', download: '받기', zip: 'zip', upload: '올리기', mkdir: '새폴더', rename: '이름', move: '옮기기', delete: '삭제', share: '공유' };
/** "사진(목록·열기·받기·본인것만·2026-11-30까지)" for the activity log. */
const grantText = (g: Grant) => `${g.path}(${g.perms.map((p) => PERM_KO[p]).join('·') || '숨김'}${g.ownOnly ? '·본인것만' : ''}${untilText(g)})`;

/** A value that can't be used; the whole change is undone. */
class Refused extends Error {}
const STATUSES: UserStatus[] = ['pending', 'active', 'disabled'];

/**
 * Folders + permissions for a member, from the client: [{ path, perms: [...], ownOnly }].
 * A plain folder name gets the default "look and download" permissions.
 */
function cleanGrants(input: unknown): Grant[] {
  if (!Array.isArray(input)) throw new PathError(400, '폴더 목록이 올바르지 않아요.');
  const out = new Map<string, Grant>();
  for (const g of input) {
    const raw = typeof g === 'string' ? { path: g, perms: DEFAULT_PERMS, ownOnly: false } : (g as { path?: unknown; perms?: unknown; ownOnly?: unknown; until?: unknown });
    const path = cleanRel(raw?.path);
    if (!path) continue;
    const perms = Array.isArray(raw.perms) ? normalizePerms(raw.perms) : [...DEFAULT_PERMS];
    // 언제까지: a time in ms (the end of the chosen day); empty = no end.
    const until = 'until' in raw && raw.until != null ? raw.until : null;
    if (until !== null && (typeof until !== 'number' || !Number.isFinite(until) || until < 0)) throw new PathError(400, '권한 기한이 올바르지 않아요.');
    // Anything beyond looking needs the list; opening needs nothing else.
    // Empty = "숨기기": hides a sub-folder of a granted folder.
    if (perms.length && !perms.includes('list')) perms.unshift('list');
    out.set(path, { path, perms: [...new Set(perms)], ownOnly: raw.ownOnly === true, until: until === null ? null : Math.round(until) });
  }
  return [...out.values()];
}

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

/** XXXX-XXXX-XXXX-XXXX from random capital letters and digits. */
function inviteCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const part = () => Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('');
  return [part(), part(), part(), part()].join('-');
}

function publicInvite(i: Invite) {
  const usedBy = db
    .prepare(
      `SELECT iu.user_id AS id, iu.username, iu.name, iu.used_at AS usedAt, u.status, iu.outcome
       FROM invite_uses iu LEFT JOIN users u ON u.id = iu.user_id WHERE iu.code = ? ORDER BY iu.used_at`,
    )
    .all(i.code) as { id: number | null; username: string; name: string; usedAt: number; status: string | null; outcome: string | null }[];
  return {
    usedBy: usedBy.map(({ outcome, ...x }) => ({ ...x, status: x.status ?? outcome ?? 'rejected' })),
    code: i.code,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
    maxUses: i.max_uses,
    uses: i.uses,
    folders: JSON.parse(i.folders) as string[],
    groups: (JSON.parse(i.groups || '[]') as number[]).map((id) => groups.byId(id)).filter((g): g is { id: number; name: string } => !!g),
  };
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAdmin);

  app.get('/api/admin/users', async () => ({
    users: users.all().map((u) => {
      const p = publicUser(u);
      // Signed up with the e-mail of an account that left or was deleted.
      return { ...p, pastAccounts: goneWithEmail(p.email), passkeys: countPasskeys(u.id) };
    }),
  }));

  app.patch<{ Params: { id: string }; Body: { role?: unknown; status?: unknown; name?: unknown; folders?: unknown; password?: unknown; groups?: unknown; downloadDailyGB?: unknown; uploadQuotaGB?: unknown; containerQuotaGB?: unknown; speedDownMBps?: unknown; speedUpMBps?: unknown; hiddenScreens?: unknown; top?: unknown; removePasskeys?: unknown } }>(
    '/api/admin/users/:id',
    async (req, reply) => {
      const me = currentUser(req)!;
      const target = users.byId(Number(req.params.id));
      if (!target) return fail(reply, 404, '회원을 찾을 수 없어요.');
      const { role, status, name, folders, password, groups: groupIds, downloadDailyGB, uploadQuotaGB, containerQuotaGB, speedDownMBps, speedUpMBps } = req.body ?? {};
      const isSelf = target.id === me.id;
      // 최고관리자: nobody else touches that account, and only they hand out the admin role.
      const top = topAdminId();
      const iAmTop = me.id === top;
      if (target.id === top && !iAmTop) return fail(reply, 403, '최고관리자 계정은 최고관리자만 바꿀 수 있어요.');
      if (target.role === 'admin' && !isSelf && !iAmTop) return fail(reply, 403, '다른 관리자 계정은 최고관리자만 바꿀 수 있어요.');
      if (role !== undefined && role !== target.role && !iAmTop) return fail(reply, 403, '관리자 권한을 주거나 빼는 것은 최고관리자만 할 수 있어요.');
      if (req.body?.top !== undefined) {
        if (!iAmTop) return fail(reply, 403, '최고관리자 자리는 최고관리자만 넘길 수 있어요.');
        if (req.body.top !== true || isSelf) return fail(reply, 400, '최고관리자 자리는 다른 관리자에게 넘기는 것만 돼요.');
        if (target.role !== 'admin' || target.status !== 'active') return fail(reply, 400, '먼저 그 사람을 관리자로 만들어 주세요.');
      }
      const who = `${target.name} (@${target.username})`;
      // Written only once everything is saved: a change undone by a wrong value further down must not show up
      // in the log, in a Discord alert or on open pages.
      const lines: [string, string][] = [];
      const log = (action: string, detail: string) => lines.push([action, `${who} · ${detail}`]);

      // All of it or none of it: a wrong value further down must not leave the earlier ones changed.
      db.exec('BEGIN');
      try {
        if (role !== undefined) {
          if (!ROLES.includes(role as Role)) throw new Refused('권한이 올바르지 않아요.');
          if (isSelf && role !== 'admin') throw new Refused('내 관리자 권한은 내려놓을 수 없어요.');
          db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role as string, target.id);
          if (role !== target.role) log('member-role', role === 'admin' ? '관리자로' : '회원으로');
        }
        if (status !== undefined) {
          if (!STATUSES.includes(status as UserStatus)) throw new Refused('상태가 올바르지 않아요.');
          if (isSelf && status !== 'active') throw new Refused('내 계정은 정지할 수 없어요.');
          if (status === 'active' && target.status === 'pending' && emailRequired() && !target.email_verified_at) {
            throw new Refused('이 사람은 아직 메일 인증을 안 했어요. 인증하면 승인할 수 있어요.');
          }
          if (status === 'active' && signupNeedsDiscord(target)) {
            throw new Refused('이 사람은 아직 디스코드 계정을 연결하지 않았어요. 연결하면 승인할 수 있어요.');
          }
          db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status as string, target.id);
          if (status !== 'active') destroyUserSessions(target.id);
          if (status !== target.status)
            log(target.status === 'pending' && status === 'active' ? 'member-approve' : 'member-status', status === 'active' ? (target.status === 'pending' ? '승인' : '정지 풀기') : '정지');
        }
        if (name !== undefined) {
          const n = typeof name === 'string' ? name.trim().slice(0, 40) : '';
          if (!n) throw new Refused('이름을 입력해 주세요.');
          db.prepare('UPDATE users SET name = ? WHERE id = ?').run(n, target.id);
          if (n !== target.name) log('member-edit', `이름 → ${n}`);
        }
        // Limits in GB; null / 0 = no limit.
        const gb = (v: unknown) => (v === null || v === 0 || v === '' ? null : typeof v === 'number' && v > 0 && v <= 1_000_000 ? Math.round(v * 1024 ** 3) : undefined);
        if (downloadDailyGB !== undefined) {
          const b = gb(downloadDailyGB);
          if (b === undefined) throw new Refused('하루 다운로드 제한은 GB 숫자로 적어 주세요.');
          db.prepare('UPDATE users SET download_daily = ? WHERE id = ?').run(b, target.id);
          if (b !== target.download_daily) log('member-limits', `하루 다운로드 ${b ? `${downloadDailyGB} GB` : '제한 없음'}`);
        }
        // 컨테이너 size: null = default (16GB), 0 = no limit, else GB.
        if (containerQuotaGB !== undefined) {
          const v = containerQuotaGB;
          const b = v === null || v === '' ? null : v === 0 ? 0 : typeof v === 'number' && v > 0 && v <= 1_000_000 ? Math.round(v * 1024 ** 3) : undefined;
          if (b === undefined) throw new Refused('컨테이너 용량은 GB 숫자로 적어 주세요.');
          db.prepare('UPDATE users SET container_quota = ? WHERE id = ?').run(b, target.id);
          if (b !== target.container_quota) log('member-limits', `컨테이너 용량 ${b === null ? '기본값(16 GB)' : b === 0 ? '제한 없음' : `${v} GB`}`);
        }
        if (uploadQuotaGB !== undefined) {
          const b = gb(uploadQuotaGB);
          if (b === undefined) throw new Refused('업로드 할당량은 GB 숫자로 적어 주세요.');
          db.prepare('UPDATE users SET upload_quota = ? WHERE id = ?').run(b, target.id);
          if (b !== target.upload_quota) log('member-limits', `업로드 할당량 ${b ? `${uploadQuotaGB} GB` : '제한 없음'}`);
        }
        // Speeds: null = site default, 0 = no limit, else MB/s.
        const speed = (v: unknown) => (v === null ? null : v === 0 ? 0 : typeof v === 'number' && v > 0 && v <= 100_000 ? Math.round(v * 1024 * 1024) : undefined);
        for (const [val, col, label] of [
          [speedDownMBps, 'speed_down', '다운로드 속도'],
          [speedUpMBps, 'speed_up', '업로드 속도'],
        ] as const) {
          if (val === undefined) continue;
          const b = speed(val);
          if (b === undefined) throw new Refused('속도는 MB/s 숫자로 적어 주세요.');
          db.prepare(`UPDATE users SET ${col} = ? WHERE id = ?`).run(b, target.id);
          if (b !== target[col]) log('member-limits', `${label} ${b === null ? '기본값' : b === 0 ? '제한 없음' : `${val} MB/s`}`);
        }
        // 화면 권한: null = as their groups or everyone have it.
        if (req.body?.hiddenScreens !== undefined) {
          const v = req.body.hiddenScreens;
          const list = v === null ? null : cleanScreens(v);
          if (list === undefined) throw new Refused('화면 목록이 올바르지 않아요.');
          const raw = list && JSON.stringify(list);
          db.prepare('UPDATE users SET hidden_screens = ? WHERE id = ?').run(raw, target.id);
          bumpGrants(); // (their 컨테이너 comes and goes with its page)
          if (raw !== target.hidden_screens) log('member-screens', screensText(list));
        }
        if (groupIds !== undefined) {
          const ids = Array.isArray(groupIds) ? groupIds.filter((x): x is number => Number.isInteger(x)) : [];
          const before = groups.of(target.id).map((g) => g.id).join(',');
          groups.setUserGroups(target.id, ids);
          if (groups.of(target.id).map((g) => g.id).join(',') !== before) log('member-groups', groups.of(target.id).map((g) => g.name).join(', ') || '없음');
        }
        if (folders !== undefined) {
          const list = cleanGrants(folders);
          const before = JSON.stringify(users.folders(target.id));
          users.setFolders(target.id, list);
          if (JSON.stringify(users.folders(target.id)) !== before) log('member-folders', list.length ? list.map(grantText).join(', ') : '없음');
        }
        if (password !== undefined) {
          // One's own needs the present one first (내 정보), or whoever finds this PC unlocked could take the account.
          if (isSelf) throw new Refused('내 비밀번호는 내 정보에서 바꿔 주세요.');
          if (!validPassword(password)) throw new Refused('비밀번호는 8자 이상이어야 해요.');
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), target.id);
          removeAppPasswords(target.id);
          destroyUserSessions(target.id);
          const gone = req.body?.removePasskeys === true ? removePasskeys(target.id) : 0;
          log('member-password', `비밀번호 새로 정함${gone ? ` · 패스키 ${gone}개 지움` : ''}`);
        }
        if (req.body?.top === true) {
          setTopAdmin(target.id);
          log('member-role', '최고관리자로 (넘겨줌)');
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        if (err instanceof Refused) return fail(reply, 400, err.message);
        if (err instanceof PathError) return fail(reply, err.code, err.message);
        throw err;
      }
      for (const [action, detail] of lines) audit(req, action, { detail });
      // Let in: they hear it by mail (only at an address that was confirmed). Nobody waits for the mail server.
      if (target.status === 'pending' && status === 'active' && target.email && target.email_verified_at && mailInfo().configured) {
        sendMail(target.email, '가입이 승인됐어요', approvedMail(target.username)).catch((err) => req.log.warn({ err }, 'approved mail'));
      }
      rememberFolders(); // newly given folders: followed if renamed or moved on the NAS later
      bumpGrants(); // approval or suspension changes whether their 컨테이너 counts
      return { user: publicUser(users.byId(target.id)!) };
    },
  );

  app.delete<{ Params: { id: string } }>('/api/admin/users/:id', async (req, reply) => {
    const me = currentUser(req)!;
    const target = users.byId(Number(req.params.id));
    if (!target) return fail(reply, 404, '회원을 찾을 수 없어요.');
    if (target.id === me.id) return fail(reply, 400, '내 계정은 지울 수 없어요.');
    if (target.id === topAdminId()) return fail(reply, 403, '최고관리자 계정은 지울 수 없어요.');
    if (target.role === 'admin' && me.id !== topAdminId()) return fail(reply, 403, '다른 관리자 계정은 최고관리자만 지울 수 있어요.');
    db.prepare('UPDATE invite_uses SET outcome = ? WHERE user_id = ?').run(target.status === 'pending' ? 'rejected' : 'deleted', target.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(target.id); // sessions + folders cascade
    retireAccountFiles(target.username);
    // A member who was let in can't sign up again; a signup that was only turned down can.
    if (target.status !== 'pending') markGone(target, 'deleted');
    audit(req, target.status === 'pending' ? 'member-reject' : 'member-delete', { detail: `${target.name} (@${target.username})` });
    return { ok: true };
  });

  // The member lost that Discord account (or linked a wrong one): they link again at their next visit.
  app.delete<{ Params: { id: string } }>('/api/admin/users/:id/discord', async (req, reply) => {
    const target = users.byId(Number(req.params.id));
    if (!target) return fail(reply, 404, '회원을 찾을 수 없어요.');
    const me = currentUser(req)!;
    if (target.role === 'admin' && target.id !== me.id && me.id !== topAdminId()) return fail(reply, 403, '다른 관리자 계정은 최고관리자만 바꿀 수 있어요.');
    if (!target.discord_id) return { user: publicUser(target) };
    db.prepare('UPDATE users SET discord_id = NULL, discord_name = NULL, discord_display = NULL, discord_linked_at = NULL WHERE id = ?').run(target.id);
    audit(req, 'member-discord', { detail: `${target.name} (@${target.username}) · 디스코드 @${target.discord_name ?? ''}` });
    return { user: publicUser(users.byId(target.id)!) };
  });

  // Lost phone and recovery codes: an admin turns 2단계 인증 off (another admin's only by the 최고관리자).
  app.delete<{ Params: { id: string } }>('/api/admin/users/:id/2fa', async (req, reply) => {
    const target = users.byId(Number(req.params.id));
    if (!target) return fail(reply, 404, '회원을 찾을 수 없어요.');
    const me = currentUser(req)!;
    if (target.role === 'admin' && target.id !== me.id && me.id !== topAdminId()) return fail(reply, 403, '다른 관리자 계정은 최고관리자만 바꿀 수 있어요.');
    if (target.id === me.id) return fail(reply, 400, '내 2단계 인증은 내 정보에서 꺼 주세요.');
    if (!target.totp_on_at) return { user: publicUser(target) };
    db.prepare('UPDATE users SET totp_secret = NULL, totp_on_at = NULL, totp_last_step = NULL, totp_recovery = NULL WHERE id = ?').run(target.id);
    audit(req, '2fa-reset', { detail: `${target.name} (@${target.username})` });
    return { user: publicUser(users.byId(target.id)!) };
  });

  // -------------------------------------------------------------- groups

  const publicGroup = (g: { id: number; name: string }) => ({
    ...g,
    members: groups.members(g.id),
    folders: groups.folders(g.id),
    hiddenScreens: parseScreens((db.prepare('SELECT hidden_screens AS h FROM groups WHERE id = ?').get(g.id) as { h: string | null }).h),
  });

  app.get('/api/admin/groups', async () => ({ groups: groups.all().map(publicGroup) }));

  app.post<{ Body: { name?: unknown } }>('/api/admin/groups', async (req, reply) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 30) : '';
    if (!name) return fail(reply, 400, '그룹 이름을 입력해 주세요.');
    if (db.prepare('SELECT 1 FROM groups WHERE name = ?').get(name)) return fail(reply, 409, '같은 이름의 그룹이 있어요.');
    const id = Number(db.prepare('INSERT INTO groups (name, created_at) VALUES (?, ?)').run(name, Date.now()).lastInsertRowid);
    audit(req, 'group-create', { detail: name });
    return reply.code(201).send({ group: publicGroup({ id, name }) });
  });

  app.patch<{ Params: { id: string }; Body: { name?: unknown; members?: unknown; folders?: unknown; hiddenScreens?: unknown } }>('/api/admin/groups/:id', async (req, reply) => {
    const g = groups.byId(Number(req.params.id));
    if (!g) return fail(reply, 404, '그룹을 찾을 수 없어요.');
    const { name, members, folders, hiddenScreens } = req.body ?? {};
    // Everything is checked first: one wrong value, and nothing of it is saved.
    const n = name === undefined ? g.name : typeof name === 'string' ? name.trim().slice(0, 30) : '';
    if (!n) return fail(reply, 400, '그룹 이름을 입력해 주세요.');
    const clash = db.prepare('SELECT id FROM groups WHERE name = ?').get(n) as { id: number } | undefined;
    if (clash && clash.id !== g.id) return fail(reply, 409, '같은 이름의 그룹이 있어요.');
    if (members !== undefined && !Array.isArray(members)) return fail(reply, 400, '회원 목록이 올바르지 않아요.');
    const screens = hiddenScreens === null || hiddenScreens === undefined ? null : cleanScreens(hiddenScreens);
    if (screens === undefined) return fail(reply, 400, '화면 목록이 올바르지 않아요.');
    let list: Grant[] | null = null;
    try {
      if (folders !== undefined) list = cleanGrants(folders);
    } catch (err) {
      if (err instanceof PathError) return fail(reply, err.code, err.message);
      throw err;
    }
    if (n !== g.name) {
      db.prepare('UPDATE groups SET name = ? WHERE id = ?').run(n, g.id);
      audit(req, 'group-edit', { detail: `${g.name} → ${n}` });
    }
    if (members !== undefined) {
      const ids = [...new Set((members as unknown[]).filter((x): x is number => Number.isInteger(x) && !!users.byId(x as number)))];
      const before = new Set(groups.members(g.id));
      groups.setMembers(g.id, ids);
      // A line only when someone actually joined or left.
      if (ids.length !== before.size || ids.some((i) => !before.has(i))) {
        audit(req, 'group-edit', { detail: `${n} · 회원: ${ids.map((i) => users.byId(i)!.name).join(', ') || '없음'}` });
      }
    }
    if (list) {
      groups.setFolders(g.id, list);
      audit(req, 'group-edit', { detail: `${n} · 폴더: ${list.map(grantText).join(', ') || '없음'}` });
    }
    if (hiddenScreens !== undefined) {
      db.prepare('UPDATE groups SET hidden_screens = ? WHERE id = ?').run(screens && JSON.stringify(screens), g.id);
      bumpGrants();
      audit(req, 'group-edit', { detail: `${n} · 화면: ${screensText(screens)}` });
    }
    rememberFolders();
    return { group: publicGroup(groups.byId(g.id)!) };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/groups/:id', async (req, reply) => {
    const g = groups.byId(Number(req.params.id));
    if (!g) return fail(reply, 404, '그룹을 찾을 수 없어요.');
    db.prepare('DELETE FROM groups WHERE id = ?').run(g.id); // members + folders cascade
    bumpGrants();
    audit(req, 'group-delete', { detail: g.name });
    return { ok: true };
  });

  // ------------------------------------------------------------- invites

  app.get('/api/admin/invites', async () => {
    const rows = db.prepare('SELECT * FROM invites ORDER BY created_at DESC').all() as unknown as Invite[];
    return { invites: rows.map(publicInvite) };
  });

  app.post<{ Body: { days?: unknown; maxUses?: unknown; folders?: unknown; groups?: unknown } }>('/api/admin/invites', async (req, reply) => {
    const me = currentUser(req)!;
    const { days, maxUses, folders, groups: groupIds } = req.body ?? {};
    const d = typeof days === 'number' && days > 0 ? Math.min(days, 365) : null;
    const uses = typeof maxUses === 'number' && Number.isInteger(maxUses) ? Math.min(Math.max(maxUses, 1), 100) : 1;
    const list = folders === undefined ? [] : cleanFolders(folders);
    const inviteGroups = Array.isArray(groupIds) ? groupIds.filter((x): x is number => Number.isInteger(x) && !!groups.byId(x)) : [];
    // Readable code: SITENAME-XXXX-XXXX (letters of the site name, or INVITE)
    const code = inviteCode();
    const now = Date.now();
    db.prepare('INSERT INTO invites (code, created_by, created_at, expires_at, max_uses, uses, folders, groups) VALUES (?, ?, ?, ?, ?, 0, ?, ?)').run(
      code, me.id, now, d ? now + d * 86_400_000 : null, uses, JSON.stringify(list), JSON.stringify(inviteGroups),
    );
    const row = db.prepare('SELECT * FROM invites WHERE code = ?').get(code) as unknown as Invite;
    rememberFolders();
    audit(req, 'invite-create', { detail: `${code} · ${uses}명 · ${d ? `${d}일` : '무기한'}${list.length ? ` · ${list.join(', ')}` : ''}` });
    return reply.code(201).send({ invite: publicInvite(row) });
  });

  app.delete<{ Params: { code: string } }>('/api/admin/invites/:code', async (req) => {
    const r = db.prepare('DELETE FROM invites WHERE code = ?').run(req.params.code);
    if (r.changes) audit(req, 'invite-delete', { detail: req.params.code });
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
      downloadsToday: one(`SELECT COUNT(*) AS n FROM activity WHERE action IN ${DOWNLOADS} AND at >= ?`, dayStart.getTime()),
      bytesToday: one(`SELECT COALESCE(SUM(bytes), 0) AS n FROM activity WHERE action IN ${DOWNLOAD_BYTES} AND at >= ?`, dayStart.getTime()),
      activeShares: activeShares(),
    };
  });

  /**
   * Activity log, newest first. Filters: user (id, or "guest" for visitors), kind (a group of actions),
   * q (path / detail / IP / name), before (id, for "더 보기").
   */
  type LogFilter = { before?: string; user?: string; kind?: string; action?: string; q?: string; from?: string; to?: string };
  const logWhere = (query: LogFilter): { where: string; args: (string | number)[] } => {
    const req = { query };
    const where: string[] = [];
    const args: (string | number)[] = [];
    const before = Number(req.query.before);
    if (before > 0) {
      where.push('a.id < ?');
      args.push(before);
    }
    if (Number(query.from) > 0) {
      where.push('a.at >= ?');
      args.push(Number(query.from));
    }
    if (Number(query.to) > 0) {
      where.push('a.at < ?');
      args.push(Number(query.to));
    }
    if (req.query.user === 'guest') where.push('a.user_id IS NULL');
    else if (Number(req.query.user) > 0) {
      where.push('a.user_id = ?');
      args.push(Number(req.query.user));
    }
    const kinds: Record<string, string[]> = {
      auth: ['visit', 'preview', 'login', 'login-fail', 'logout', 'signup', 'password', 'profile', 'consent', 'withdraw', 'email-verified', 'email-change', 'discord-link', '2fa-on', '2fa-off', '2fa-recovery', 'passkey-add', 'passkey-delete', 'app-password-add', 'app-password-delete', 'find-id', 'password-reset-request', 'password-reset'],
      read: ['browse', 'page', 'view', 'download', 'zip', 'search'],
      write: ['upload', 'upload-cancel', 'mkdir', 'rename', 'move', 'copy', 'unzip', 'edit', 'delete', 'restore', 'purge'],
      share: ['share', 'share-edit', 'share-delete', 'share-view', 'share-download', 'share-zip', 'share-unlock', 'share-unlock-fail', 'share-upload'],
      cdn: ['cdn'],
      admin: ['member-approve', 'member-reject', 'member-role', 'member-status', 'member-edit', 'member-folders', 'member-password', 'member-discord', 'member-delete', 'member-groups', 'member-limits', 'member-screens', 'group-create', 'group-edit', 'group-delete', 'invite-create', 'invite-delete', 'settings', 'session-end', 'session-end-all', 'maintenance', 'backup', 'export-log', 'disk-ok', '2fa-reset', 'setup', 'ip-unblock', 'clear-log'],
      fail: ['login-fail', 'share-unlock-fail', 'ip-blocked', 'disk-low'],
    };
    // One exact action ("올리기") narrows further than a kind.
    if (/^[a-z-]{1,40}$/.test(req.query.action ?? '')) {
      where.push('a.action = ?');
      args.push(req.query.action!);
    }
    const k = kinds[req.query.kind ?? ''];
    if (k) {
      // A visitor opening a 공유 링크 is a "browse" of s/<id>.
      const visitor = "(a.action = 'browse' AND a.user_id IS NULL AND a.path LIKE 's/%')";
      const inKind = `a.action IN (${k.map(() => '?').join(',')})`;
      where.push(req.query.kind === 'share' ? `(${inKind} OR ${visitor})` : req.query.kind === 'read' ? `(${inKind} AND NOT ${visitor})` : inKind);
      args.push(...k);
    }
    // Later pieces of one download only count toward the daily amount; they aren't lines of their own.
    if (req.query.action !== 'download-part') where.push("a.action NOT IN ('download-part', 'view-part', 'share-part')");
    const q = (req.query.q ?? '').trim().slice(0, 100);
    if (q) {
      where.push("(a.path LIKE ? ESCAPE '\\' OR a.detail LIKE ? ESCAPE '\\' OR a.ip LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')");
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      args.push(like, like, like, like, like);
    }
    return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', args };
  };
  const LOG = `SELECT a.id, a.action, a.path, a.bytes, a.at, a.ip, a.country, a.ua, a.detail, a.user_id AS userId, u.username, u.role,
                CASE WHEN u.id IS NULL AND a.user_id IS NOT NULL THEN '(삭제된 회원)' ELSE u.name END AS name
         FROM activity a LEFT JOIN users u ON u.id = a.user_id`;

  // The same lines as a file for Excel, as many as there are.
  app.get<{ Querystring: LogFilter }>('/api/admin/activity.csv', async (req, reply) => {
    const { where, args } = logWhere(req.query);
    const cell = (v: unknown) => {
      let t = v === null || v === undefined ? '' : String(v);
      // Typed by strangers (ids, file names): a cell must not become a formula.
      if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
      return /[",\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
    };
    const when = (at: number) => `${localDate(new Date(at))} ${new Date(at).toTimeString().slice(0, 8)}`;
    const rows = db.prepare(`${LOG} ${where} ORDER BY a.id DESC`).iterate(...args) as Iterable<{ action: string; path: string; bytes: number; at: number; ip: string | null; country: string | null; ua: string | null; detail: string | null; username: string | null; name: string | null }>;
    audit(req, 'export-log');
    function* lines() {
      yield '\uFEFF시각,이름,아이디,한 일,위치,내용,크기(바이트),IP,나라,기기\r\n'; // the mark tells Excel it is UTF-8
      let some = '';
      for (const r of rows) {
        some += `${[when(r.at), r.name ?? '방문자', r.username, ACTION_NAMES[r.action] ?? r.action, r.path && `/${r.path}`, r.detail, r.bytes || '', r.ip, r.country, shortUA(r.ua)].map(cell).join(',')}\r\n`;
        if (some.length > 64_000) {
          yield some;
          some = '';
        }
      }
      yield some;
    }
    reply.header('content-disposition', contentDisposition('attachment', `aurora-활동기록-${localDate()}.csv`));
    reply.header('cache-control', 'no-store');
    return reply.type('text/csv; charset=utf-8').send(Readable.from(lines()));
  });

  app.get<{ Querystring: LogFilter & { limit?: string } }>('/api/admin/activity', async (req) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
    const { where, args } = logWhere(req.query);
    const rows = db.prepare(`${LOG} ${where} ORDER BY a.id DESC LIMIT ?`).all(...args, limit + 1) as { id: number }[];
    return { activity: rows.slice(0, limit), more: rows.length > limit };
  });

  // 저장 공간 → 같은 파일 찾기.
  app.get('/api/admin/duplicates', async () => ({ report: lastDuplicates() }));
  app.post('/api/admin/duplicates/scan', async (req, reply) => {
    try {
      return await runJob(currentUser(req)!.id, findDuplicates);
    } catch (err) {
      return handleFsError(reply, err);
    }
  });
  app.post<{ Body: { paths?: unknown } }>('/api/admin/duplicates/trash', { bodyLimit: LIST_BODY }, async (req, reply) => {
    try {
      const u = currentUser(req)!;
      const paths = Array.isArray(req.body?.paths) ? [...new Set(req.body.paths.map((p) => cleanRel(p)))].slice(0, 5000) : [];
      if (!paths.length) throw new PathError(400, '파일을 골라 주세요.');
      // One of each must be left, as it is on the disk now.
      if (!safeToTrash(paths)) throw new PathError(409, '그사이 바뀐 파일이 있어요. 다시 찾아 주세요.');
      const n = await trashMany(paths, u.id, unchanged(), (r) => {
        forgetOwners(r);
        audit(req, 'delete', { path: r, detail: '같은 파일 정리' });
      });
      forgetDuplicates(paths);
      forgetFolderSizes();
      invalidateUsage();
      return { trashed: n };
    } catch (err) {
      return handleFsError(reply, err);
    }
  });

  /** Top-level folders, for the permission picker. */
  app.get('/api/admin/folders', async () => {
    // Opening a permission window: first catch up with folders renamed or moved on the NAS meanwhile.
    await followMovedFolders();
    const names = fs
      .readdirSync(config.filesRoot, { withFileTypes: true })
      // 컨테이너 is never handed out: each member gets their own by themselves.
      .filter((d) => d.isDirectory() && !isHiddenName(d.name) && d.name !== CONTAINER_DIR)
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, 'ko'));
    return { folders: names };
  });
}
