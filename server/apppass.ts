// 앱 비밀번호: long random passwords for programs that can only send an id and a password with every request (WebDAV).
// The account's own password is never taken there, so 2단계 인증 can't be got around and a leaked one opens files only.
import crypto from 'node:crypto';
import { db } from './db.ts';
import { sha256 } from './util.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS app_passwords (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hash         TEXT NOT NULL UNIQUE,
    name         TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    last_used_at INTEGER,
    last_ip      TEXT
  );
  CREATE INDEX IF NOT EXISTS app_passwords_user ON app_passwords(user_id);
`);

const MAX_PER_USER = 20;
// No letters that look alike; 20 of these are about 98 bits, so a plain hash is enough (nothing to guess).
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

export interface AppPassword {
  id: number;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
  lastIp: string | null;
}
export const appPasswordsOf = (userId: number) =>
  db.prepare('SELECT id, name, created_at AS createdAt, last_used_at AS lastUsedAt, last_ip AS lastIp FROM app_passwords WHERE user_id = ? ORDER BY id').all(userId) as unknown as AppPassword[];

/** The new password, shown this once ("abcde-fghjk-…"); null when there are too many. */
export function addAppPassword(userId: number, name: string): string | null {
  if (appPasswordsOf(userId).length >= MAX_PER_USER) return null;
  const raw = Array.from({ length: 20 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
  db.prepare('INSERT INTO app_passwords (user_id, hash, name, created_at) VALUES (?, ?, ?, ?)').run(userId, sha256(raw), name, Date.now());
  return raw.match(/.{5}/g)!.join('-');
}
export function removeAppPassword(userId: number, id: number): string | null {
  const r = db.prepare('SELECT name FROM app_passwords WHERE id = ? AND user_id = ?').get(id, userId) as { name: string } | undefined;
  if (r) db.prepare('DELETE FROM app_passwords WHERE id = ?').run(id);
  return r?.name ?? null;
}
/** A new account password ends these too: whoever had the old one could have made some. */
export const removeAppPasswords = (userId: number) => void db.prepare('DELETE FROM app_passwords WHERE user_id = ?').run(userId);

/** Is this one of theirs? Typed with or without the dashes. */
export function checkAppPassword(userId: number, password: string): AppPassword | null {
  const hash = sha256(password.trim().toLowerCase().replaceAll('-', ''));
  return (db.prepare('SELECT id, name, created_at AS createdAt, last_used_at AS lastUsedAt, last_ip AS lastIp FROM app_passwords WHERE user_id = ? AND hash = ?').get(userId, hash) as unknown as AppPassword | undefined) ?? null;
}
export const noteAppPasswordUse = (id: number, ip: string) => void db.prepare('UPDATE app_passwords SET last_used_at = ?, last_ip = ? WHERE id = ?').run(Date.now(), ip, id);
