// Login failure tracking and blocks, kept in the database so they survive restarts.
// Rule (settings): `loginMaxFailures` wrong passwords within `loginFailWindowMinutes`
//   - from one IP → that IP is blocked until an admin lifts it;
//   - from one device (browser) → that device is blocked the same way, whatever address it comes from next.
// LAN addresses are exempt unless `blockLan` is on.
// Separately, one id tried wrongly many times from anywhere is locked for a while (see accountLocked).
//
// A "device" is a random id this site keeps in a cookie of the browser (aurora_device). Browsers give a web page
// no real hardware serial number, and guessing one from screen size, fonts and the like (fingerprinting) is
// unreliable and tracks people: the cookie is the honest version. Someone can clear it, so it adds to the IP
// block and the account lock rather than replacing them.
import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { clientInfo } from './audit.ts';
import { db } from './db.ts';
import { isLocalIp } from './routes/setup.ts';
import { getSettings } from './settings.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS login_failures (
    ip       TEXT NOT NULL,
    username TEXT,
    at       INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS login_failures_ip ON login_failures(ip, at);

  CREATE TABLE IF NOT EXISTS device_blocks (
    device     TEXT PRIMARY KEY,
    blocked_at INTEGER NOT NULL,
    failures   INTEGER NOT NULL,
    ip         TEXT,
    country    TEXT,
    usernames  TEXT
  );

  CREATE TABLE IF NOT EXISTS ip_blocks (
    ip         TEXT PRIMARY KEY,
    blocked_at INTEGER NOT NULL,
    failures   INTEGER NOT NULL,
    country    TEXT,
    usernames  TEXT
  );
`);

// Older databases: which device each failure came from.
try {
  db.exec('ALTER TABLE login_failures ADD COLUMN device TEXT');
} catch {
  /* already there */
}
db.exec('CREATE INDEX IF NOT EXISTS login_failures_device ON login_failures(device, at)');

const exempt = (ip: string) => !getSettings().blockLan && isLocalIp(ip);

export const DEVICE_COOKIE = 'aurora_device';
const DEVICE_RE = /^[A-Za-z0-9_-]{32}$/;
/** This browser's device id, if it has one. */
export const deviceOf = (req: FastifyRequest): string | null => {
  const v = req.cookies?.[DEVICE_COOKIE];
  return typeof v === 'string' && DEVICE_RE.test(v) ? v : null;
};

/** onRequest hook (after the cookie plugin): gives a browser its device id the first time it comes. */
export async function deviceCookie(req: FastifyRequest, reply: FastifyReply) {
  if (deviceOf(req) || req.url.startsWith('/cdn/') || req.url === '/dav' || req.url.startsWith('/dav/') || req.url === '/healthz') return;
  reply.setCookie(DEVICE_COOKIE, crypto.randomBytes(24).toString('base64url'), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    maxAge: 400 * 86_400, // the longest browsers keep a cookie
  });
}

/** Only the address (for callers that have no request). */
export function isBlocked(ip: string): boolean {
  if (exempt(ip)) return false;
  return !!db.prepare('SELECT 1 FROM ip_blocks WHERE ip = ?').get(ip);
}

/** This request's address or its device is blocked. */
export function isBlockedReq(req: FastifyRequest): boolean {
  const { ip } = clientInfo(req);
  if (exempt(ip)) return false;
  if (db.prepare('SELECT 1 FROM ip_blocks WHERE ip = ?').get(ip)) return true;
  const device = deviceOf(req);
  return !!device && !!db.prepare('SELECT 1 FROM device_blocks WHERE device = ?').get(device);
}

/** One id, wrong password this many times within ACCOUNT_WINDOW from addresses outside the LAN: locked for a while. */
const ACCOUNT_FAILURES = 10;
const ACCOUNT_WINDOW = 15 * 60_000;
/**
 * Spreading guesses over many addresses (and clearing cookies) gets past the IP and device blocks, so the id
 * itself is locked for a while too. Only for a while, and never from the LAN (unless 'LAN 도 차단'): a stranger
 * trying someone's id on purpose can make them wait, not lock them out for good. Any id counts, existing or not,
 * so the lock tells nobody whether an account exists.
 */
export function accountLocked(req: FastifyRequest, username: string): boolean {
  if (exempt(clientInfo(req).ip)) return false;
  const rows = db
    .prepare('SELECT ip FROM login_failures WHERE username = ? COLLATE NOCASE AND at > ?')
    .all(username.slice(0, 40), Date.now() - ACCOUNT_WINDOW) as { ip: string }[];
  return rows.filter((r) => !exempt(r.ip)).length >= ACCOUNT_FAILURES;
}
export const ACCOUNT_LOCKED_MESSAGE = '이 아이디로 틀린 로그인이 너무 많아서 잠시 잠갔어요. 15분쯤 뒤에 다시 해 주세요.';

/** Records a wrong password; returns true when this failure just got the IP blocked. */
export function recordLoginFailure(req: FastifyRequest, username: string): { blocked: boolean; failures: number; device?: boolean } {
  const { ip, country } = clientInfo(req);
  const device = deviceOf(req);
  const s = getSettings();
  const now = Date.now();
  db.prepare('INSERT INTO login_failures (ip, username, at, device) VALUES (?, ?, ?, ?)').run(ip, username.slice(0, 40), now, device);
  if (exempt(ip)) return { blocked: false, failures: 0 };
  const since = now - s.loginFailWindowMinutes * 60_000;
  const names = (rows: { username: string | null }[]) => [...new Set(rows.map((r) => r.username).filter(Boolean))].slice(0, 10).join(', ');
  // The address.
  const byIp = db.prepare('SELECT username FROM login_failures WHERE ip = ? AND at > ?').all(ip, since) as { username: string | null }[];
  const ipBlocked = !!db.prepare('SELECT 1 FROM ip_blocks WHERE ip = ?').get(ip);
  let blocked = false;
  if (byIp.length >= s.loginMaxFailures && !ipBlocked) {
    db.prepare('INSERT OR REPLACE INTO ip_blocks (ip, blocked_at, failures, country, usernames) VALUES (?, ?, ?, ?, ?)').run(ip, now, byIp.length, country, names(byIp));
    blocked = true;
  }
  // The device, wherever its failures came from (outside the LAN).
  let deviceBlocked = false;
  if (device && !db.prepare('SELECT 1 FROM device_blocks WHERE device = ?').get(device)) {
    const byDevice = (db.prepare('SELECT ip, username FROM login_failures WHERE device = ? AND at > ?').all(device, since) as { ip: string; username: string | null }[]).filter(
      (r) => !exempt(r.ip),
    );
    if (byDevice.length >= s.loginMaxFailures) {
      db.prepare('INSERT OR REPLACE INTO device_blocks (device, blocked_at, failures, ip, country, usernames) VALUES (?, ?, ?, ?, ?, ?)').run(
        device, now, byDevice.length, ip, country, names(byDevice),
      );
      deviceBlocked = true;
    }
  }
  return { blocked: blocked || deviceBlocked, failures: byIp.length, device: deviceBlocked };
}

type BlockRow = { key: string; ip: string | null; blockedAt: number; failures: number; country: string | null; usernames: string | null };

/**
 * Blocked addresses and devices, newest first. `id` is what unblock() takes: the IP, or "d:" and the start of the
 * device id (the whole id never leaves the server: it is as good as that browser's key to get past a block).
 */
export function listBlocks() {
  const ips = db.prepare('SELECT ip AS key, ip, blocked_at AS blockedAt, failures, country, usernames FROM ip_blocks').all() as BlockRow[];
  const devices = db.prepare('SELECT device AS key, ip, blocked_at AS blockedAt, failures, country, usernames FROM device_blocks').all() as BlockRow[];
  return [
    ...ips.map((b) => ({ kind: 'ip' as const, id: b.key, label: b.key, ip: b.ip, blockedAt: b.blockedAt, failures: b.failures, country: b.country, usernames: b.usernames })),
    ...devices.map((b) => ({ kind: 'device' as const, id: `d:${b.key.slice(0, 12)}`, label: b.key.slice(0, 8), ip: b.ip, blockedAt: b.blockedAt, failures: b.failures, country: b.country, usernames: b.usernames })),
  ]
    .sort((a, b) => b.blockedAt - a.blockedAt)
    .map((b) => ({ ...b, usernames: b.usernames ? b.usernames.split(', ') : [] }));
}

/** Lifts a block (an IP, or "d:<start of a device id>") and forgets its past failures (a fresh start). */
export function unblock(id: string): boolean {
  const d = /^d:([A-Za-z0-9_-]{12})$/.exec(id);
  if (d) {
    const row = db.prepare("SELECT device FROM device_blocks WHERE substr(device, 1, 12) = ?").get(d[1]) as { device: string } | undefined;
    if (!row) return false;
    db.prepare('DELETE FROM device_blocks WHERE device = ?').run(row.device);
    db.prepare('DELETE FROM login_failures WHERE device = ?').run(row.device);
    return true;
  }
  const r = db.prepare('DELETE FROM ip_blocks WHERE ip = ?').run(id);
  db.prepare('DELETE FROM login_failures WHERE ip = ?').run(id);
  return r.changes > 0;
}

export function purgeOldFailures(): void {
  // (Also what the lock on one id still counts, when the chosen time is shorter than that.)
  const keep = Math.max(getSettings().loginFailWindowMinutes * 60_000, ACCOUNT_WINDOW);
  db.prepare('DELETE FROM login_failures WHERE at < ?').run(Date.now() - keep);
}

export const BLOCKED_MESSAGE = '로그인을 너무 많이 틀려서 이 IP(또는 이 기기)는 막혔어요. 관리자에게 문의해 주세요.';

/** onRequest hook when "사이트 전체 차단" is on: a blocked IP gets nothing but this message. */
export async function blockWholeSite(req: FastifyRequest, reply: FastifyReply) {
  if (!getSettings().blockWholeSite || req.url === '/healthz') return;
  if (isBlockedReq(req)) {
    return reply.code(403).type('text/plain; charset=utf-8').send(`${BLOCKED_MESSAGE}\n`);
  }
}
