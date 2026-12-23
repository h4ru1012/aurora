import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, DEFAULT_PERMS, topAdminId, type Grant, type Perm, type User, normalizePerms } from './db.ts';
import { sha256 } from './util.ts';
import { clientInfo, userAgent } from './audit.ts';
import { bumpGrants, effectiveGrants, groups } from './groups.ts';
import { containerQuota, ensureContainer } from './containers.ts';
import { hasScreen, hiddenScreens, parseScreens } from './screens.ts';
import { getSettings } from './settings.ts';
import { needsEmail, pendingEmail } from './email.ts';
import { discordConfigured, needsDiscord, signupNeedsDiscord } from './discord.ts';

const SESSION_COOKIE = 'aurora_session';
/** Name from before the rename: still read so nobody gets logged out (it simply expires). */
const LEGACY_COOKIE = 'alpha_session';

/** This browser's login token (new cookie, or the old one). */
export const sessionToken = (req: FastifyRequest): string | undefined => req.cookies[SESSION_COOKIE] ?? req.cookies[LEGACY_COOKIE];
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000; // "로그인 상태 유지"
const SHORT_MS = 12 * 60 * 60 * 1000;

// ------------------------------------------------------------- passwords

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltB64, keyB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64url');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64url'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

/** Same cost as a real check, so response time doesn't reveal whether a username exists. */
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));
export function burnPasswordCheck(password: string): void {
  verifyPassword(password, DUMMY_HASH);
}

// ----------------------------------------------------------------- users

export const users = {
  byId(id: number): User | undefined {
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
  },
  byUsername(username: string): User | undefined {
    return db.prepare('SELECT * FROM users WHERE username = ?').get(username) as User | undefined;
  },
  /** Taken in any letter case ("Alice" when "alice" exists): new accounts may not look like an existing one. */
  nameTaken(username: string): boolean {
    return !!db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get(username);
  },
  all(): User[] {
    return db.prepare("SELECT * FROM users ORDER BY role = 'admin' DESC, created_at").all() as unknown as User[];
  },
  /** The folders a member was given, with permissions. */
  folders(id: number): Grant[] {
    const rows = db.prepare('SELECT path, perms, own_only, until FROM user_folders WHERE user_id = ? ORDER BY path').all(id) as {
      path: string;
      perms: string;
      own_only: number;
      until: number | null;
    }[];
    return rows.map((r) => {
      let perms: Perm[];
      try {
        perms = normalizePerms(JSON.parse(r.perms));
      } catch {
        perms = [...DEFAULT_PERMS];
      }
      return { path: r.path, perms, ownOnly: r.own_only === 1, ...(r.until ? { until: r.until } : {}) };
    });
  },
  setFolders(id: number, grants: Grant[]): void {
    db.prepare('DELETE FROM user_folders WHERE user_id = ?').run(id);
    const ins = db.prepare('INSERT OR REPLACE INTO user_folders (user_id, path, perms, own_only, until) VALUES (?, ?, ?, ?, ?)');
    for (const g of grants) ins.run(id, g.path, JSON.stringify(g.perms), g.ownOnly ? 1 : 0, g.until ?? null);
    bumpGrants();
  },
};

// --------------------------------------------------------------- sessions

export function createSession(reply: FastifyReply, userId: number, remember: boolean): void {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const ttl = remember ? REMEMBER_MS : SHORT_MS;
  const where = clientInfo(reply.request);
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip, country, ua, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    sha256(token), userId, now, now + ttl, where.ip, where.country, userAgent(reply.request), now,
  );
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    // https through the proxy → Secure; plain http on the LAN (setup wizard) still works.
    secure: reply.request.protocol === 'https',
    // Without "remember", a browser-session cookie (gone when the browser closes).
    ...(remember ? { maxAge: ttl / 1000 } : {}),
  });
}

export function destroySession(req: FastifyRequest, reply: FastifyReply): void {
  const token = sessionToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  reply.clearCookie(LEGACY_COOKIE, { path: '/' });
}

/** Ends every session of a user (password change, disable, delete). */
export function destroyUserSessions(userId: number, exceptReq?: FastifyRequest): void {
  const keep = exceptReq ? sessionToken(exceptReq) : undefined;
  if (keep) db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, sha256(keep));
  else db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

const cache = new WeakMap<FastifyRequest, User | null>();

/** This request came with another proof of who it is (an 앱 비밀번호), not a login cookie. */
export const actAs = (req: FastifyRequest, u: User) => void cache.set(req, u);

/** The logged-in, active user for this request (or null). */
export function currentUser(req: FastifyRequest): User | null {
  if (cache.has(req)) return cache.get(req)!;
  let user: User | null = null;
  const token = sessionToken(req);
  if (token) {
    const row = db
      .prepare('SELECT u.*, s.last_seen_at AS session_seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
      .get(sha256(token), Date.now()) as (User & { session_seen: number | null }) | undefined;
    if (row && row.status === 'active') {
      const { session_seen, ...rest } = row;
      user = rest;
      // Throttled "last seen" for the member and this device (once a minute is plenty).
      const now = Date.now();
      if (!row.last_seen_at || now - row.last_seen_at > 60_000) db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, row.id);
      if (!session_seen || now - session_seen > 60_000) {
        const where = clientInfo(req);
        db.prepare('UPDATE sessions SET last_seen_at = ?, ip = ?, country = COALESCE(?, country) WHERE token_hash = ?').run(now, where.ip, where.country, sha256(token));
      }
    }
  }
  cache.set(req, user);
  return user;
}

/** A member who hasn't agreed to the current terms yet (admins run the site, so they're exempt). */
export function needsConsent(u: User): boolean {
  const s = getSettings();
  return u.role !== 'admin' && s.legalRequired && (u.terms_version ?? 0) < s.legalVersion;
}

export async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
  const u = currentUser(req);
  if (!u) return reply.code(401).send({ error: '로그인이 필요해요.' });
  // Until they agree, a member can only read the terms, agree, withdraw or log out.
  if (needsConsent(u) && !/^\/api\/me\/(consent|withdraw)\b/.test(req.url)) {
    return reply.code(403).send({ error: '이용약관과 개인정보 처리방침에 동의해야 이용할 수 있어요.', consent: true });
  }
  // Members without a confirmed e-mail may only add one (or withdraw / agree).
  if (needsEmail(u) && !/^\/api\/me\/(email|consent|withdraw)\b/.test(req.url)) {
    return reply.code(403).send({ error: '이메일을 등록하고 확인해야 이용할 수 있어요.', emailRequired: true });
  }
  // Then their Discord account (so the admin can reach them).
  if (needsDiscord(u) && !/^\/api\/me\/(discord|consent|withdraw)\b/.test(req.url)) {
    return reply.code(403).send({ error: '디스코드 계정을 연결해야 이용할 수 있어요.', discordRequired: true });
  }
  return undefined;
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
  const u = currentUser(req);
  if (!u) return reply.code(401).send({ error: '로그인이 필요해요.' });
  if (u.role !== 'admin') return reply.code(403).send({ error: '관리자만 할 수 있어요.' });
  // Admins other than the 최고관리자 link Discord too before managing anything.
  if (needsDiscord(u)) return reply.code(403).send({ error: '디스코드 계정을 연결해야 이용할 수 있어요.', discordRequired: true });
  return undefined;
}

export function purgeExpiredSessions(): void {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
}

// ------------------------------------------------------------ rate limits

/** Counts failed attempts per key (usually the client IP) in a sliding window. */
export class FailureLimiter {
  private failures = new Map<string, number[]>();
  private max: number;
  private windowMs: number;

  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  private recent(key: string): number[] {
    const now = Date.now();
    const list = (this.failures.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length === 0) this.failures.delete(key);
    else this.failures.set(key, list);
    return list;
  }

  isBlocked(key: string): boolean {
    return this.recent(key).length >= this.max;
  }

  /** Forget everything (tests). */
  reset(): void {
    this.failures.clear();
  }

  recordFailure(key: string): void {
    if (this.failures.size > 10_000) this.failures.clear();
    const list = this.recent(key);
    list.push(Date.now());
    this.failures.set(key, list);
  }
}

/**
 * An account that left or was deleted can't come back under the same username.
 * Its e-mail is kept only as a fingerprint: that address may sign up again under another id,
 * and the admin is told it belonged to an account that is gone.
 */
const mailPrint = (email: string) => sha256(email.trim().toLowerCase());
// Older rows still hold the plain address: turn them into fingerprints once.
for (const r of db.prepare("SELECT username, email FROM gone_accounts WHERE email IS NOT NULL AND length(email) <> 64").all() as { username: string; email: string }[]) {
  db.prepare('UPDATE gone_accounts SET email = ? WHERE username = ?').run(mailPrint(r.email), r.username);
}

export function markGone(u: Pick<User, 'id' | 'username' | 'email'>, how: 'withdraw' | 'deleted'): void {
  db.prepare('INSERT OR REPLACE INTO gone_accounts (username, email, how, at) VALUES (?, ?, ?, ?)').run(u.username, u.email ? mailPrint(u.email) : null, how, Date.now());
  // Links this person made go with them.
  db.prepare('DELETE FROM shares WHERE created_by = ?').run(u.id);
}

export function isGone(username: string): boolean {
  return !!db.prepare('SELECT 1 FROM gone_accounts WHERE username = ? COLLATE NOCASE').get(username);
}

/** Accounts that left or were deleted and used this e-mail. */
export function goneWithEmail(email: string | null | undefined): { username: string; how: 'withdraw' | 'deleted'; at: number }[] {
  if (!email) return [];
  return db.prepare('SELECT username, how, at FROM gone_accounts WHERE email = ? ORDER BY at DESC').all(mailPrint(email)) as {
    username: string;
    how: 'withdraw' | 'deleted';
    at: number;
  }[];
}

/** What the browser is told about the logged-in user. */
export function publicUser(u: User) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    /** 최고관리자: the one admin who owns the site. */
    top: u.id === topAdminId(),
    status: u.status,
    createdAt: u.created_at,
    lastSeenAt: u.last_seen_at,
    inviteCode: u.invite_code ?? null,
    /** The member's own folder permissions (what the admin set for this person). */
    folders: u.role === 'admin' ? null : users.folders(u.id),
    groups: groups.of(u.id),
    /** What they may actually do: groups + own permissions combined. */
    grants: u.role === 'admin' ? null : effectiveGrants(u.id),
    downloadDaily: u.download_daily ?? null,
    uploadQuota: u.upload_quota ?? null,
    /** Their own folder (made on first use) and its size cap in bytes (null = no limit). */
    container: hasScreen(u, 'container') ? ensureContainer(u) : null,
    containerQuota: containerQuota(u),
    /** What the admin chose: null = default, 0 = no limit. */
    containerQuotaSet: u.container_quota ?? null,
    /** 화면 권한: pages they don't get, and what was chosen for this person alone (null = nothing). */
    hiddenScreens: hiddenScreens(u),
    hiddenScreensSet: parseScreens(u.hidden_screens),
    speedDown: u.speed_down ?? null,
    speedUp: u.speed_up ?? null,
    needsConsent: needsConsent(u),
    email: u.email ?? pendingEmail(u.id),
    emailVerified: !!u.email_verified_at,
    needsEmail: needsEmail(u),
    termsAgreedAt: u.terms_agreed_at ?? null,
    /** 2단계 인증 is on (when), and how many recovery codes are left. */
    twoFactorAt: u.totp_on_at ?? null,
    recoveryLeft: u.totp_on_at ? (JSON.parse(u.totp_recovery ?? '[]') as string[]).length : 0,
    termsVersion: u.terms_version ?? null,
    loginMail: u.login_mail !== 0,
    /** Linked Discord account (null = not linked), and whether linking is on at all / still required. */
    discord: u.discord_id ? { id: u.discord_id, username: u.discord_name ?? '', displayName: u.discord_display ?? null, linkedAt: u.discord_linked_at } : null,
    discordOn: discordConfigured(),
    /** Must still link Discord: before using the site, or (applicants) before the admin can approve them. */
    needsDiscord: needsDiscord(u) || signupNeedsDiscord(u),
  };
}
