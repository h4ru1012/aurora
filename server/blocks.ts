// Login failure tracking and IP blocks, kept in the database so they survive restarts.
// Rule (settings): `loginMaxFailures` wrong passwords from one IP within `loginFailWindowMinutes`
// → that IP is blocked until an admin lifts it. LAN addresses are exempt unless `blockLan` is on.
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

  CREATE TABLE IF NOT EXISTS ip_blocks (
    ip         TEXT PRIMARY KEY,
    blocked_at INTEGER NOT NULL,
    failures   INTEGER NOT NULL,
    country    TEXT,
    usernames  TEXT
  );
`);

const exempt = (ip: string) => !getSettings().blockLan && isLocalIp(ip);

export function isBlocked(ip: string): boolean {
  if (exempt(ip)) return false;
  return !!db.prepare('SELECT 1 FROM ip_blocks WHERE ip = ?').get(ip);
}

/** Records a wrong password; returns true when this failure just got the IP blocked. */
export function recordLoginFailure(req: FastifyRequest, username: string): { blocked: boolean; failures: number } {
  const { ip, country } = clientInfo(req);
  const s = getSettings();
  const now = Date.now();
  db.prepare('INSERT INTO login_failures (ip, username, at) VALUES (?, ?, ?)').run(ip, username.slice(0, 40), now);
  if (exempt(ip)) return { blocked: false, failures: 0 };
  const since = now - s.loginFailWindowMinutes * 60_000;
  const rows = db.prepare('SELECT username FROM login_failures WHERE ip = ? AND at > ?').all(ip, since) as { username: string | null }[];
  if (rows.length < s.loginMaxFailures || isBlocked(ip)) return { blocked: false, failures: rows.length };
  const names = [...new Set(rows.map((r) => r.username).filter(Boolean))].slice(0, 10).join(', ');
  db.prepare('INSERT OR REPLACE INTO ip_blocks (ip, blocked_at, failures, country, usernames) VALUES (?, ?, ?, ?, ?)').run(ip, now, rows.length, country, names);
  return { blocked: true, failures: rows.length };
}

export function listBlocks() {
  return (
    db.prepare('SELECT ip, blocked_at AS blockedAt, failures, country, usernames FROM ip_blocks ORDER BY blocked_at DESC').all() as {
      ip: string;
      blockedAt: number;
      failures: number;
      country: string | null;
      usernames: string | null;
    }[]
  ).map((b) => ({ ...b, usernames: b.usernames ? b.usernames.split(', ') : [] }));
}

/** Lifts a block and forgets that IP's past failures (a fresh start). */
export function unblock(ip: string): boolean {
  const r = db.prepare('DELETE FROM ip_blocks WHERE ip = ?').run(ip);
  db.prepare('DELETE FROM login_failures WHERE ip = ?').run(ip);
  return r.changes > 0;
}

export function purgeOldFailures(): void {
  const s = getSettings();
  db.prepare('DELETE FROM login_failures WHERE at < ?').run(Date.now() - s.loginFailWindowMinutes * 60_000);
}

export const BLOCKED_MESSAGE = '로그인을 너무 많이 틀려서 이 IP는 막혔어요. 관리자에게 문의해 주세요.';

/** onRequest hook when "사이트 전체 차단" is on: a blocked IP gets nothing but this message. */
export async function blockWholeSite(req: FastifyRequest, reply: FastifyReply) {
  if (!getSettings().blockWholeSite || req.url === '/healthz') return;
  if (isBlocked(clientInfo(req).ip)) {
    return reply.code(403).type('text/plain; charset=utf-8').send(`${BLOCKED_MESSAGE}\n`);
  }
}
