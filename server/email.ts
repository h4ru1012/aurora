// E-mail verification with an 8-digit code typed on the signup screen (or on 내 정보 when changing it).
// A code works for 10 minutes and for 5 tries; then a new one has to be sent.
import crypto from 'node:crypto';
import { db, type User } from './db.ts';
import { codeMail, mailInfo, sendMail } from './mail.ts';
import { getSettings } from './settings.ts';
import { sha256 } from './util.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS email_codes (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email      TEXT NOT NULL,
    purpose    TEXT NOT NULL,
    code_hash  TEXT NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  -- How many codes were sent to whom recently (limits resending).
  CREATE TABLE IF NOT EXISTS email_sends (user_id INTEGER NOT NULL, at INTEGER NOT NULL);
`);

const CODE_MINUTES = 10;
const MAX_TRIES = 5;

export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
export const cleanEmail = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/**
 * Verification is on whenever a mail server is connected: there is no switch to forget.
 * Only capture mode (tests, local trials) can turn it off with the `emailVerification` setting.
 */
export const emailRequired = () => {
  const mail = mailInfo();
  return mail.configured && (!mail.capture || getSettings().emailVerification);
};

/** A member who must still add / confirm an e-mail before using the site (admins exempt). */
export const needsEmail = (u: User) => emailRequired() && u.role !== 'admin' && u.status === 'active' && !u.email_verified_at;

export function emailTaken(email: string, exceptUserId?: number): boolean {
  // Any address on an account. (With a mail server only confirmed ones are stored; without one, typed ones are too.)
  const row = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email) as { id: number } | undefined;
  return !!row && row.id !== exceptUserId;
}

export class MailRateError extends Error {}

export type CodePurpose = 'signup' | 'change' | 'reset';

const hashCode = (userId: number, code: string) => sha256(`${userId}:${code}`);

/**
 * Sends a fresh 8-digit code. purpose 'signup' = the account's first address, 'change' = a new address,
 * 'reset' = 비밀번호 찾기 (to the address the account already confirmed).
 */
export async function sendCode(user: User, email: string, purpose: CodePurpose): Promise<void> {
  const now = Date.now();
  const sends = db.prepare('SELECT at FROM email_sends WHERE user_id = ? AND at > ? ORDER BY at DESC').all(user.id, now - 3_600_000) as { at: number }[];
  // The one-minute wait is for "send it again"; a code for something else (비밀번호 찾기 right after signing up) goes.
  const last = db.prepare('SELECT purpose FROM email_codes WHERE user_id = ?').get(user.id) as { purpose: string } | undefined;
  if (sends[0] && now - sends[0].at < 60_000 && last?.purpose === purpose) throw new MailRateError('방금 보냈어요. 1분 뒤에 다시 보내 주세요.');
  if (sends.length >= 5) throw new MailRateError('한 시간에 5번까지만 보낼 수 있어요. 나중에 다시 해 주세요.');

  const code = String(crypto.randomInt(0, 100_000_000)).padStart(8, '0');
  db.prepare('INSERT OR REPLACE INTO email_codes (user_id, email, purpose, code_hash, attempts, created_at, expires_at) VALUES (?, ?, ?, ?, 0, ?, ?)').run(
    user.id, email, purpose, hashCode(user.id, code), now, now + CODE_MINUTES * 60_000,
  );
  db.prepare('INSERT INTO email_sends (user_id, at) VALUES (?, ?)').run(user.id, now);
  try {
    await sendMail(email, `인증 코드 ${code.slice(0, 4)} ${code.slice(4)}`, codeMail(code, purpose, CODE_MINUTES));
  } catch (err) {
    // It never went out: trying again right away is fine. (The row stays: it holds the address that was typed.)
    db.prepare('DELETE FROM email_sends WHERE user_id = ? AND at = ?').run(user.id, now);
    throw err;
  }
}

/** Where the latest code went (for "다시 보내기" and the screen text). */
export const pendingEmail = (userId: number) =>
  (db.prepare('SELECT email FROM email_codes WHERE user_id = ?').get(userId) as { email: string } | undefined)?.email ?? null;

export type CheckResult = { ok: true; email: string; purpose: string } | { ok: false; message: string };

/**
 * Checks a typed code; on success the address becomes the member's confirmed e-mail. A 비밀번호 찾기 code
 * works only where it is asked for (`reset`), and the e-mail codes only where those are, so neither can stand
 * in for the other.
 */
export function checkCode(userId: number, input: unknown, want: 'email' | 'reset' = 'email'): CheckResult {
  const code = String(input ?? '').replace(/\D/g, '');
  const row = db.prepare('SELECT * FROM email_codes WHERE user_id = ?').get(userId) as
    | { email: string; purpose: string; code_hash: string; attempts: number; expires_at: number }
    | undefined;
  if (!row || (row.purpose === 'reset') !== (want === 'reset')) return { ok: false, message: '보낸 코드가 없어요. 코드를 다시 받아 주세요.' };
  if (row.expires_at < Date.now()) return { ok: false, message: `코드는 ${CODE_MINUTES}분 동안만 쓸 수 있어요. 다시 받아 주세요.` };
  if (row.attempts >= MAX_TRIES) return { ok: false, message: '여러 번 틀려서 이 코드는 더 못 써요. 다시 받아 주세요.' };
  if (code.length !== 8 || hashCode(userId, code) !== row.code_hash) {
    db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = ?').run(userId);
    const left = MAX_TRIES - row.attempts - 1;
    return { ok: false, message: left > 0 ? `코드가 맞지 않아요. (${left}번 더 할 수 있어요)` : '여러 번 틀려서 이 코드는 더 못 써요. 다시 받아 주세요.' };
  }
  if (row.purpose === 'reset') {
    db.prepare('DELETE FROM email_codes WHERE user_id = ?').run(userId);
    return { ok: true, email: row.email, purpose: row.purpose };
  }
  if (emailTaken(row.email, userId)) return { ok: false, message: '그새 다른 계정이 이 이메일을 쓰게 됐어요. 다른 주소로 해 주세요.' };
  db.prepare('UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?').run(row.email, Date.now(), userId);
  db.prepare('DELETE FROM email_codes WHERE user_id = ?').run(userId);
  return { ok: true, email: row.email, purpose: row.purpose };
}

export function purgeOldCodes(): void {
  // Kept for members who haven't confirmed yet: their row is the only place the address they typed is written
  // down, and "코드 다시 보내기" sends to it.
  db.prepare(
    `DELETE FROM email_codes WHERE expires_at < ?
     AND (purpose = 'reset' OR user_id IN (SELECT id FROM users WHERE email_verified_at IS NOT NULL))`,
  ).run(Date.now() - 86_400_000);
  db.prepare('DELETE FROM email_sends WHERE at < ?').run(Date.now() - 86_400_000);
}
