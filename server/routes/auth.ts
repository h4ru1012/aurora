import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  FailureLimiter,
  burnPasswordCheck,
  createSession,
  currentUser,
  destroySession,
  destroyUserSessions,
  hashPassword,
  goneWithEmail,
  isGone,
  markGone,
  publicUser,
  requireUser,
  sessionToken,
  users,
  verifyPassword,
} from '../auth.ts';
import { config } from '../config.ts';
import { getSettings } from '../settings.ts';
import { needsSetup } from './setup.ts';
import { db, DEFAULT_PERMS, nextUserId, type Invite, type User } from '../db.ts';
import { fail, randomId, sha256 } from '../util.ts';
import { checkCode as checkOtp, newRecoveryCodes, newSecret, otpUri, qrSvg, recoveryHash } from '../totp.ts';
import { audit, auditPage, onceAMinute, userAgent } from '../audit.ts';
import { shortUA } from '../ua.ts';
import { addAppPassword, appPasswordsOf, removeAppPassword, removeAppPasswords } from '../apppass.ts';
import { finishAdding, finishLogin as finishPasskey, passkeyHost, passkeysOf, removePasskey, startAdding, startLogin as startPasskey } from '../passkeys.ts';
import { ACCOUNT_LOCKED_MESSAGE, accountLocked, BLOCKED_MESSAGE, deviceOf, isBlockedReq, recordLoginFailure } from '../blocks.ts';
import { clientInfo } from '../audit.ts';
import { groups } from '../groups.ts';
import { usageOf } from '../limits.ts';
import { retireAccountFiles } from './fs.ts';
import { legalDocs } from '../legal.ts';
import { checkCode, cleanEmail, EMAIL_RE, emailRequired, emailTaken, MailRateError, pendingEmail, sendCode } from '../email.ts';
import { idMail, newDeviceMail, mailError, mailInfo, sendMail } from '../mail.ts';
import { BROWSER_COOKIE, browserCookieOptions, discordConfigured, fetchAccount, passOwner, signupNeedsDiscord, signupPass, startLogin, takeState } from '../discord.ts';

export const USERNAME_RE = /^[A-Za-z0-9]{4,20}$/;
export const MIN_PASSWORD = 8;

const signupLimiter = new FailureLimiter(5, 60 * 60 * 1000);
/** "That e-mail (or id) is taken" is told a few times an hour, not to someone trying a whole list. */
const takenLimiter = new FailureLimiter(15, 60 * 60 * 1000);
/** 아이디·비밀번호 찾기: a few tries per address an hour, so it can't be used to flood someone's inbox. */
const findLimiter = new FailureLimiter(6, 60 * 60 * 1000);
// Per address too (from any network), but not so tight that a stranger could keep its owner out for long.
const findMailLimiter = new FailureLimiter(5, 60 * 60 * 1000);
/** A wrong id or password: logged, counted, and true when that got the address blocked (which is logged too). */
export function wrongLogin(req: FastifyRequest, u: User | undefined, username: string, where = ''): boolean {
  audit(req, 'login-fail', { userId: u?.id ?? null, detail: `아이디: ${username.slice(0, 40)}${where ? ` · ${where}` : ''}` });
  const r = recordLoginFailure(req, username);
  if (r.blocked) audit(req, 'ip-blocked', { userId: null, detail: `${clientInfo(req).ip}${r.device ? ' · 기기도 차단' : ''} · ${r.failures}번 틀림` });
  return r.blocked;
}
/** Typing one's own password again (2단계 인증, 비밀번호 바꾸기, 탈퇴): a few tries, in case it is someone at an unlocked PC. */
const ownTries = new FailureLimiter(10, 15 * 60_000);
function ownPassword(u: User, password: unknown, reply: FastifyReply, wrong = '비밀번호가 맞지 않아요.'): boolean {
  const key = `u${u.id}`;
  if (ownTries.isBlocked(key)) {
    fail(reply, 429, '비밀번호를 여러 번 틀렸어요. 15분 뒤에 다시 해 주세요.');
    return false;
  }
  if (typeof password === 'string' && verifyPassword(password, u.password_hash)) return true;
  ownTries.recordFailure(key);
  fail(reply, 400, wrong);
  return false;
}
const FIND_OFF = '이 사이트는 메일을 보낼 수 없어서 찾기를 쓸 수 없어요. 관리자에게 물어봐 주세요.';
/** Accounts that may get their id or a new password: confirmed address, not switched off by the admin. */
const recoverable = (email: string) =>
  (db.prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE AND email_verified_at IS NOT NULL AND status <> 'disabled' ORDER BY id").all(email) as unknown as User[]);

// ------------------------------------------------------------ 2단계 인증
/** Right password, code still to come: a short ticket for the second step (5 minutes, 5 tries). */
const otpTickets = new Map<string, { userId: number; remember: boolean; expires: number; tries: number }>();
/** Wrong codes per account, across tickets: after 10 in 15 minutes, wait (a guesser who has the password). */
const otpFailures = new FailureLimiter(10, 15 * 60_000);
/** Being set up: the secret shown as a QR code, until the first code from the app proves it was saved. */
const otpPending = new Map<number, { secret: string; expires: number }>();

/** A code from the app, or one of the recovery codes (used up). True when it let them in. */
function passSecondStep(u: User, typed: string): 'code' | 'recovery' | null {
  if (!u.totp_secret) return null;
  const step = checkOtp(u.totp_secret, typed, u.totp_last_step ?? null);
  if (step !== null) {
    db.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(step, u.id);
    return 'code';
  }
  const h = recoveryHash(typed);
  const left = JSON.parse(u.totp_recovery ?? '[]') as string[];
  if (h && left.includes(h)) {
    db.prepare('UPDATE users SET totp_recovery = ? WHERE id = ?').run(JSON.stringify(left.filter((x) => x !== h)), u.id);
    return 'recovery';
  }
  return null;
}

/** Notes the browser; a mail goes out when this member logged in before, but never with this one. */
function noteDevice(req: FastifyRequest, u: User): void {
  const device = deviceOf(req);
  const known = db.prepare('SELECT device FROM known_devices WHERE user_id = ? ORDER BY at DESC').all(u.id) as { device: string }[];
  // Only a fingerprint of its id is kept (the id itself gets past a device block).
  const print = device && sha256(`known|${device}`).slice(0, 32);
  if (print) db.prepare('INSERT OR REPLACE INTO known_devices (user_id, device, at) VALUES (?, ?, ?)').run(u.id, print, Date.now());
  for (const k of known.slice(50)) db.prepare('DELETE FROM known_devices WHERE user_id = ? AND device = ?').run(u.id, k.device);
  if (!known.length || known.some((k) => k.device === print) || !u.login_mail || !u.email || !u.email_verified_at || !mailInfo().configured) return;
  const { ip, country } = clientInfo(req);
  const mail = newDeviceMail({ username: u.username, device: shortUA(userAgent(req)), ip, country, at: new Date().toLocaleString('ko-KR') });
  sendMail(u.email, '처음 보는 기기에서 로그인했어요', mail).catch((err) => req.log.warn({ err }, 'new device mail'));
}

function finishLogin(req: FastifyRequest, reply: FastifyReply, u: User, remember: boolean, detail?: string) {
  createSession(reply, u.id, remember);
  noteDevice(req, u);
  audit(req, 'login', { userId: u.id, detail: [remember ? '로그인 상태 유지' : '', detail ?? ''].filter(Boolean).join(' · ') || undefined });
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(Date.now(), u.id);
  return { user: publicUser(u) };
}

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
      emailRequired: emailRequired(),
      loginNotice: s.loginNotice,
      loginTitle: s.loginTitle,
      shareDefaultDays: s.shareDefaultDays,
      // How long the trash keeps things, and whether signing up asks to agree to the terms.
      trashDays: s.trashDays,
      legalRequired: s.legalRequired,
      // 아이디·비밀번호 찾기 needs a mail server.
      canRecover: mailInfo().configured,
      // Where 패스키 works (null: not on this site).
      passkeyHost: passkeyHost(),
      webdav: getSettings().webdav,
      // Test servers only: the sky test panel.
      ...(config.skyTest ? { skyTest: true } : {}),
    };
  });

  app.post<{ Body: { username?: unknown; password?: unknown; remember?: unknown } }>(
    '/api/auth/login',
    async (req, reply) => {
      if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
      const { username, password, remember } = req.body ?? {};
      if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
        return fail(reply, 400, '아이디와 비밀번호를 입력해 주세요.');
      }
      // Locked for a while after many wrong passwords from anywhere: not even the right one gets in meanwhile
      // (or the lock would only slow a guesser down until they hit it).
      if (accountLocked(req, username.trim())) {
        // Someone may keep hammering a locked id: a line a minute says enough.
        if (onceAMinute(`locked|${clientInfo(req).ip}|${username.trim().toLowerCase()}`)) audit(req, 'login-fail', { userId: users.byUsername(username.trim())?.id ?? null, detail: `아이디: ${username.trim().slice(0, 40)} · 잠긴 아이디` });
        return fail(reply, 429, ACCOUNT_LOCKED_MESSAGE);
      }
      const u = users.byUsername(username.trim());
      const ok = u ? verifyPassword(password, u.password_hash) : (burnPasswordCheck(password), false);
      if (!u || !ok) {
        if (wrongLogin(req, u, username.trim())) return fail(reply, 403, BLOCKED_MESSAGE);
        return fail(reply, 401, '아이디나 비밀번호가 맞지 않아요.');
      }
      // Status is only revealed after a correct password.
      if (u.status !== 'active') {
        const unconfirmed = u.status === 'pending' && emailRequired() && !u.email_verified_at;
        audit(req, 'login-fail', { userId: u.id, detail: u.status === 'pending' ? (unconfirmed ? '메일 인증 전' : '승인 대기 중') : '정지된 계정' });
        if (unconfirmed) {
          return reply.code(403).send({ error: '이메일 인증을 아직 안 했어요. 메일로 받은 코드를 넣어 주세요.', emailUnverified: true, email: pendingEmail(u.id) });
        }
        // Came back to finish signing up: the Discord step is still open.
        if (signupNeedsDiscord(u)) {
          return reply.code(403).send({ error: '디스코드 계정을 연결해야 가입 신청이 끝나요.', discordUnlinked: true, discordPass: signupPass(u.id) });
        }
        return fail(reply, 403, u.status === 'pending' ? '아직 관리자 승인을 기다리고 있어요.' : '정지된 계정이에요. 관리자에게 문의해 주세요.');
      }
      // 2단계 인증 on: the password was right, now the code from the phone.
      if (u.totp_on_at) {
        const now = Date.now();
        for (const [k, t] of otpTickets) if (t.expires < now) otpTickets.delete(k);
        const ticket = randomId(24);
        otpTickets.set(ticket, { userId: u.id, remember: remember === true, expires: now + 5 * 60_000, tries: 0 });
        return { twoFactor: true, ticket };
      }
      return finishLogin(req, reply, u, remember === true);
    },
  );

  app.post<{ Body: { ticket?: unknown; code?: unknown } }>('/api/auth/login/2fa', async (req, reply) => {
    if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
    const { ticket, code } = req.body ?? {};
    const t = typeof ticket === 'string' ? otpTickets.get(ticket) : undefined;
    const AGAIN = '시간이 지났어요. 아이디와 비밀번호부터 다시 넣어 주세요.';
    if (!t || t.expires < Date.now()) return fail(reply, 401, AGAIN);
    const u = users.byId(t.userId);
    if (!u || u.status !== 'active' || !u.totp_on_at) {
      otpTickets.delete(ticket as string);
      return fail(reply, 401, AGAIN);
    }
    const key = `u${u.id}`;
    if (otpFailures.isBlocked(key)) return fail(reply, 429, '코드를 여러 번 틀렸어요. 15분 뒤에 다시 해 주세요.');
    const how = typeof code === 'string' ? passSecondStep(u, code) : null;
    if (!how) {
      otpFailures.recordFailure(key);
      audit(req, 'login-fail', { userId: u.id, detail: '2단계 인증 코드 틀림' });
      if (++t.tries >= 5) otpTickets.delete(ticket as string);
      return fail(reply, 401, t.tries >= 5 ? AGAIN : '코드가 맞지 않아요. 앱에 지금 보이는 6자리를 넣어 주세요.');
    }
    otpTickets.delete(ticket as string);
    return finishLogin(req, reply, users.byId(u.id)!, t.remember, how === 'recovery' ? '복구 코드로 2단계 인증' : '2단계 인증');
  });

  // Turning it on: password again → a QR code → the first code from the app → recovery codes (shown once).
  app.post<{ Body: { password?: unknown } }>('/api/me/2fa/start', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    if (!ownPassword(u, req.body?.password, reply)) return reply;
    if (u.totp_on_at) return fail(reply, 409, '이미 켜져 있어요.');
    const secret = newSecret();
    otpPending.set(u.id, { secret, expires: Date.now() + 15 * 60_000 });
    const uri = otpUri(secret, config.siteName, u.username);
    return { secret, uri, qr: `data:image/svg+xml;base64,${Buffer.from(await qrSvg(uri)).toString('base64')}` };
  });
  app.post<{ Body: { code?: unknown } }>('/api/me/2fa/enable', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    const p = otpPending.get(u.id);
    if (!p || p.expires < Date.now()) return fail(reply, 400, '시간이 지났어요. 처음부터 다시 해 주세요.');
    const step = typeof req.body?.code === 'string' ? checkOtp(p.secret, req.body.code, null) : null;
    if (step === null) return fail(reply, 400, '코드가 맞지 않아요. 앱에 지금 보이는 6자리를 넣어 주세요.');
    otpPending.delete(u.id);
    const rc = newRecoveryCodes();
    db.prepare('UPDATE users SET totp_secret = ?, totp_on_at = ?, totp_last_step = ?, totp_recovery = ? WHERE id = ?').run(p.secret, Date.now(), step, JSON.stringify(rc.hashes), u.id);
    audit(req, '2fa-on');
    return { user: publicUser(users.byId(u.id)!), recoveryCodes: rc.codes };
  });
  app.post<{ Body: { password?: unknown } }>('/api/me/2fa/recovery', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    if (!ownPassword(u, req.body?.password, reply)) return reply;
    if (!u.totp_on_at) return fail(reply, 400, '2단계 인증이 꺼져 있어요.');
    const rc = newRecoveryCodes();
    db.prepare('UPDATE users SET totp_recovery = ? WHERE id = ?').run(JSON.stringify(rc.hashes), u.id);
    audit(req, '2fa-recovery');
    return { user: publicUser(users.byId(u.id)!), recoveryCodes: rc.codes };
  });
  app.post<{ Body: { password?: unknown } }>('/api/me/2fa/disable', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    if (!ownPassword(u, req.body?.password, reply)) return reply;
    db.prepare('UPDATE users SET totp_secret = NULL, totp_on_at = NULL, totp_last_step = NULL, totp_recovery = NULL WHERE id = ?').run(u.id);
    audit(req, '2fa-off');
    return { user: publicUser(users.byId(u.id)!) };
  });

  // ------------------------------------------------------------ 패스키
  // The device asks for a fingerprint, face or PIN itself, so this stands for the password and the second step.
  app.post('/api/auth/passkey/start', async (req, reply) => {
    if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
    if (!passkeyHost()) return fail(reply, 404, '이 사이트에서는 패스키를 쓸 수 없어요.');
    return startPasskey();
  });
  app.post<{ Body: { ticket?: unknown; response?: unknown; remember?: unknown } }>('/api/auth/passkey/finish', async (req, reply) => {
    if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
    const { ticket, response, remember } = req.body ?? {};
    const who = passkeyHost() && typeof ticket === 'string' ? await finishPasskey(ticket, response) : null;
    const u = who ? users.byId(who.userId) : undefined;
    if (!who || !u) return fail(reply, 401, '이 패스키로는 로그인할 수 없어요. 비밀번호로 로그인해 주세요.');
    if (u.status !== 'active') {
      audit(req, 'login-fail', { userId: u.id, detail: '정지된 계정 · 패스키' });
      return fail(reply, 403, '정지된 계정이에요. 관리자에게 문의해 주세요.');
    }
    return finishLogin(req, reply, u, remember === true, `패스키 (${who.name})`);
  });
  app.get('/api/me/passkeys', { preHandler: requireUser }, async (req) => ({ passkeys: passkeysOf(currentUser(req)!.id) }));
  app.post<{ Body: { password?: unknown } }>('/api/me/passkeys/start', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    if (!passkeyHost()) return fail(reply, 404, '이 사이트에서는 패스키를 쓸 수 없어요.');
    if (!ownPassword(u, req.body?.password, reply)) return reply;
    return (await startAdding(u)) ?? fail(reply, 400, '패스키가 너무 많아요. 안 쓰는 것을 먼저 지워 주세요.');
  });
  app.post<{ Body: { response?: unknown; name?: unknown } }>('/api/me/passkeys/finish', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    const name = (typeof req.body?.name === 'string' && req.body.name.trim().slice(0, 40)) || shortUA(userAgent(req));
    if (!(await finishAdding(u, req.body?.response, name))) return fail(reply, 400, '패스키를 확인하지 못했어요. 처음부터 다시 해 주세요.');
    audit(req, 'passkey-add', { detail: name });
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>('/api/me/passkeys/:id', { preHandler: requireUser }, async (req, reply) => {
    const name = removePasskey(currentUser(req)!.id, req.params.id);
    if (name === null) return fail(reply, 404, '없는 패스키예요.');
    audit(req, 'passkey-delete', { detail: name });
    return { ok: true };
  });

  // ------------------------------------------------------------ 앱 비밀번호 (드라이브 연결)
  app.get('/api/me/app-passwords', { preHandler: requireUser }, async (req) => ({ passwords: appPasswordsOf(currentUser(req)!.id) }));
  app.post<{ Body: { password?: unknown; name?: unknown } }>('/api/me/app-passwords', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    if (!getSettings().webdav) return fail(reply, 403, '드라이브 연결이 꺼져 있어요.');
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
    if (!name) return fail(reply, 400, '어디에 쓸 것인지 이름을 적어 주세요.');
    if (!ownPassword(u, req.body?.password, reply)) return reply;
    const made = addAppPassword(u.id, name);
    if (!made) return fail(reply, 400, '앱 비밀번호가 너무 많아요. 안 쓰는 것을 먼저 지워 주세요.');
    audit(req, 'app-password-add', { detail: name });
    reply.header('cache-control', 'no-store');
    return reply.code(201).send({ password: made });
  });
  app.delete<{ Params: { id: string } }>('/api/me/app-passwords/:id', { preHandler: requireUser }, async (req, reply) => {
    const name = removeAppPassword(currentUser(req)!.id, Number(req.params.id));
    if (name === null) return fail(reply, 404, '없는 앱 비밀번호예요.');
    audit(req, 'app-password-delete', { detail: name });
    return { ok: true };
  });

  // ------------------------------------------------------------ my own devices (the id is the start of the token's hash)
  app.get('/api/me/sessions', { preHandler: requireUser }, async (req) => {
    const mine = sha256(sessionToken(req)!);
    const rows = db
      .prepare('SELECT token_hash, created_at, ip, country, ua, last_seen_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY COALESCE(last_seen_at, created_at) DESC')
      .all(currentUser(req)!.id, Date.now()) as { token_hash: string; created_at: number; ip: string | null; country: string | null; ua: string | null; last_seen_at: number | null }[];
    return {
      sessions: rows.map((r) => ({ id: r.token_hash.slice(0, 16), createdAt: r.created_at, lastSeenAt: r.last_seen_at ?? r.created_at, ip: r.ip, country: r.country, ua: r.ua, current: r.token_hash === mine })),
    };
  });
  app.delete<{ Params: { id: string } }>('/api/me/sessions/:id', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    const s = db.prepare('SELECT token_hash, ip, ua FROM sessions WHERE user_id = ? AND substr(token_hash, 1, 16) = ?').get(u.id, req.params.id) as { token_hash: string; ip: string | null; ua: string | null } | undefined;
    if (!s) return fail(reply, 404, '이미 로그아웃된 기기예요.');
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(s.token_hash);
    audit(req, 'session-end', { detail: `내 기기 · ${shortUA(s.ua)}${s.ip ? ` · ${s.ip}` : ''}` });
    return { ok: true };
  });
  app.post('/api/me/sessions/revoke-others', { preHandler: requireUser }, async (req) => {
    destroyUserSessions(currentUser(req)!.id, req);
    audit(req, 'session-end-all', { detail: '내 다른 기기 모두' });
    return { ok: true };
  });
  app.post<{ Body: { on?: unknown } }>('/api/me/login-mail', { preHandler: requireUser }, async (req) => {
    const u = currentUser(req)!;
    db.prepare('UPDATE users SET login_mail = ? WHERE id = ?').run(req.body?.on === true ? 1 : 0, u.id);
    return { user: publicUser(users.byId(u.id)!) };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (currentUser(req)) audit(req, 'logout');
    destroySession(req, reply);
    return { ok: true };
  });

  // The 8-digit code from the mail, typed on the signup / login screen.
  app.post<{ Body: { username?: unknown; code?: unknown } }>('/api/auth/verify', async (req, reply) => {
    if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
    const u = typeof req.body?.username === 'string' ? users.byUsername(req.body.username.trim()) : undefined;
    if (!u) return fail(reply, 400, '코드가 맞지 않아요.');
    const r = checkCode(u.id, req.body?.code);
    if (!r.ok) return fail(reply, 400, r.message);
    audit(req, r.purpose === 'signup' ? 'email-verified' : 'email-change', { userId: u.id, detail: r.email });
    // Next step of signing up: link Discord (the application counts only after that).
    return { ok: true, email: r.email, pending: u.status === 'pending', discordPass: signupNeedsDiscord(u) ? signupPass(u.id) : null };
  });

  // "코드 다시 보내기" for someone who signed up but can't log in yet (needs their password).
  app.post<{ Body: { username?: unknown; password?: unknown } }>('/api/auth/resend', async (req, reply) => {
    if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return fail(reply, 400, '아이디와 비밀번호를 입력해 주세요.');
    // The same as logging in: this form checks the password too, so it mustn't be a way around the lock.
    if (accountLocked(req, username.trim())) return fail(reply, 429, ACCOUNT_LOCKED_MESSAGE);
    const u = users.byUsername(username.trim());
    const ok = u ? verifyPassword(password, u.password_hash) : (burnPasswordCheck(password), false);
    if (!u || !ok) {
      if (wrongLogin(req, u, username.trim(), '코드 다시 보내기')) return fail(reply, 403, BLOCKED_MESSAGE);
      return fail(reply, 401, '아이디나 비밀번호가 맞지 않아요.');
    }
    if (u.email_verified_at) return { ok: true, already: true };
    const to = pendingEmail(u.id) ?? u.email;
    if (!to) return fail(reply, 400, '등록된 이메일이 없어요. 로그인해서 이메일을 넣어 주세요.');
    try {
      await sendCode(u, to, 'signup');
    } catch (err) {
      if (err instanceof MailRateError) return fail(reply, 429, err.message);
      return fail(reply, 502, `메일을 보내지 못했어요. ${mailError(err)}`);
    }
    return { ok: true, email: to };
  });

  // ------------------------------------------------------------ 아이디·비밀번호 찾기
  // Both answer the same whether or not an account matches, so they can't be used to find out who has one here;
  // anything about the account goes only to its confirmed address.
  const findGate = (req: FastifyRequest, reply: FastifyReply, email: string) => {
    const ip = clientInfo(req).ip ?? '';
    if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
    if (!mailInfo().configured) return fail(reply, 503, FIND_OFF);
    if (!EMAIL_RE.test(email)) return fail(reply, 400, '이메일 주소를 확인해 주세요.');
    if (findLimiter.isBlocked(ip) || findMailLimiter.isBlocked(email)) return fail(reply, 429, '찾기를 너무 많이 했어요. 한 시간 뒤에 다시 해 주세요.');
    findLimiter.recordFailure(ip);
    findMailLimiter.recordFailure(email);
    return null;
  };

  app.post<{ Body: { email?: unknown } }>('/api/auth/find-id', async (req, reply) => {
    const email = cleanEmail(req.body?.email);
    const stop = findGate(req, reply, email);
    if (stop) return stop;
    const found = recoverable(email);
    if (found.length) {
      audit(req, 'find-id', { userId: found[0].id, detail: found.map((u) => u.username).join(', ') });
      // Not awaited: a reply that takes longer when the address is known would give it away.
      sendMail(email, '아이디 찾기', idMail(found.map((u) => u.username))).catch((err) => req.log.warn({ err }, 'find-id mail'));
    }
    return { ok: true };
  });

  app.post<{ Body: { username?: unknown; email?: unknown } }>('/api/auth/reset/start', async (req, reply) => {
    const email = cleanEmail(req.body?.email);
    const stop = findGate(req, reply, email);
    if (stop) return stop;
    const name = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const u = recoverable(email).find((x) => x.username.toLowerCase() === name);
    if (u) {
      audit(req, 'password-reset-request', { userId: u.id });
      sendCode(u, email, 'reset').catch((err) => {
        if (!(err instanceof MailRateError)) req.log.warn({ err }, 'reset mail');
      });
    }
    return { ok: true };
  });

  app.post<{ Body: { username?: unknown; code?: unknown; password?: unknown } }>('/api/auth/reset/finish', async (req, reply) => {
    if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
    const { username, code, password } = req.body ?? {};
    if (!validPassword(password)) return fail(reply, 400, `새 비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`);
    // One answer for every failure (no such id, no code, wrong code, too many tries): different words would tell
    // whoever is trying which id goes with which address, which the first step is careful not to.
    const NOPE = '코드가 맞지 않거나 쓸 수 없는 코드예요. 코드를 다시 받아 주세요.';
    // Same letter-case rule as the first step (ids are unique in any case).
    const u =
      typeof username === 'string'
        ? (db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username.trim()) as User | undefined)
        : undefined;
    if (!u || u.status === 'disabled') return fail(reply, 400, NOPE);
    const r = checkCode(u.id, code, 'reset');
    if (!r.ok) return fail(reply, 400, NOPE);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), u.id);
    removeAppPasswords(u.id);
    destroyUserSessions(u.id); // whoever was logged in with the old password is logged out
    audit(req, 'password-reset', { userId: u.id });
    return { ok: true };
  });

  // Add or change one's e-mail: a code goes to the new address; it counts once typed in.
  app.post<{ Body: { email?: unknown; password?: unknown } }>('/api/me/email', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    const email = cleanEmail(req.body?.email);
    if (!EMAIL_RE.test(email)) return fail(reply, 400, '이메일 주소가 올바르지 않아요.');
    // The address can set a new password (비밀번호 찾기), so changing a confirmed one asks for the present password.
    if (u.email_verified_at && !ownPassword(u, req.body?.password, reply)) return reply;
    if (emailTaken(email, u.id)) return fail(reply, 409, '다른 계정이 쓰고 있는 이메일이에요.');
    if (!mailInfo().configured) {
      if (u.role !== 'admin') return fail(reply, 503, '지금은 메일을 보낼 수 없어요. 관리자에게 알려 주세요.');
      // Admin without a mail server: just save it.
      db.prepare('UPDATE users SET email = ?, email_verified_at = NULL WHERE id = ?').run(email, u.id);
      return { ok: true, sent: false };
    }
    try {
      await sendCode(u, email, u.email_verified_at ? 'change' : 'signup');
    } catch (err) {
      if (err instanceof MailRateError) return fail(reply, 429, err.message);
      return fail(reply, 502, `메일을 보내지 못했어요. ${mailError(err)}`);
    }
    return { ok: true, sent: true, email };
  });

  app.post<{ Body: { code?: unknown } }>('/api/me/email/verify', { preHandler: requireUser }, async (req, reply) => {
    const u = currentUser(req)!;
    const r = checkCode(u.id, req.body?.code);
    if (!r.ok) return fail(reply, 400, r.message);
    audit(req, r.purpose === 'signup' ? 'email-verified' : 'email-change', { detail: r.email });
    return { user: publicUser(users.byId(u.id)!) };
  });

  // ------------------------------------------------------------ 디스코드 연결
  // The browser goes to /api/me/discord/start → Discord's login page → back to the callback,
  // which saves the account and sends the member to 내 정보 (?discord=linked | cancelled | expired | taken | failed).
  /** Off to Discord, remembering in this browser's cookie that it was this browser that went. */
  const toDiscord = (reply: FastifyReply, userId: number, signup: boolean) => {
    const { url, browser } = startLogin(userId, signup);
    reply.setCookie(BROWSER_COOKIE, browser, browserCookieOptions(reply.request.protocol === 'https'));
    return reply.redirect(url);
  };

  app.get('/api/me/discord/start', { preHandler: requireUser }, async (req, reply) => {
    if (!discordConfigured()) return fail(reply, 404, '디스코드 연결이 아직 준비되지 않았어요. 관리자에게 알려 주세요.');
    return toDiscord(reply, currentUser(req)!.id, false);
  });

  // Signing up (not logged in yet): the pass from the e-mail step (or from logging in to finish) starts the same login.
  app.get<{ Querystring: { pass?: string } }>('/api/auth/signup/discord', async (req, reply) => {
    const id = typeof req.query.pass === 'string' ? passOwner(req.query.pass) : null;
    const u = id ? users.byId(id) : undefined;
    if (!u || !signupNeedsDiscord(u)) return reply.redirect('/login?signup-discord=expired');
    return toDiscord(reply, u.id, true);
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>('/api/auth/discord/callback', async (req, reply) => {
    const owner = typeof req.query.state === 'string' ? takeState(req.query.state) : null;
    const sameBrowser = !!owner && req.cookies[BROWSER_COOKIE] === owner.browser;
    reply.clearCookie(BROWSER_COOKIE, { path: '/api/auth/discord' });
    // Signing up goes back to the login screen (they can't log in until approved); linking later goes to 내 정보.
    const back = (result: string) => reply.redirect(owner?.signup ? `/login?signup-discord=${result}` : `/me?discord=${result}`);
    const u = owner?.signup ? users.byId(owner.userId) : currentUser(req);
    if (!u) return reply.redirect(owner?.signup ? '/login?signup-discord=expired' : '/login');
    if (req.query.error) return back('cancelled');
    if (!owner || !sameBrowser || owner.userId !== u.id || typeof req.query.code !== 'string') return back('expired');
    if (owner.signup && u.status !== 'pending') return back('expired');
    let acc;
    try {
      acc = await fetchAccount(req.query.code);
    } catch (err) {
      req.log.warn({ err }, 'discord link failed');
      return back('failed');
    }
    const other = db.prepare('SELECT id FROM users WHERE discord_id = ? AND id <> ?').get(acc.id, u.id);
    if (other) return back('taken');
    try {
      db.prepare('UPDATE users SET discord_id = ?, discord_name = ?, discord_display = ?, discord_linked_at = ? WHERE id = ?').run(acc.id, acc.username, acc.globalName, Date.now(), u.id);
    } catch {
      return back('taken'); // someone else linked the same account a moment ago (unique index)
    }
    audit(req, 'discord-link', { userId: u.id, detail: `@${acc.username}${acc.globalName ? ` (${acc.globalName})` : ''}${owner.signup ? ' · 가입 신청' : ''}` });
    return back('linked');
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
    if (!ownPassword(u, req.body?.password, reply)) return reply;
    audit(req, 'withdraw', { detail: `${u.name} (@${u.username})` });
    db.prepare('UPDATE invite_uses SET outcome = ? WHERE user_id = ?').run('deleted', u.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id); // sessions, folders, groups cascade
    markGone(u, 'withdraw');
    retireAccountFiles(u.username);
    destroySession(req, reply);
    return { ok: true };
  });

  app.post<{ Body: { username?: unknown; name?: unknown; password?: unknown; inviteCode?: unknown; agree?: unknown; email?: unknown } }>(
    '/api/auth/signup',
    async (req, reply) => {
      if (isBlockedReq(req)) return fail(reply, 403, BLOCKED_MESSAGE);
      if (signupLimiter.isBlocked(clientInfo(req).ip) || takenLimiter.isBlocked(clientInfo(req).ip)) return fail(reply, 429, '가입 시도가 너무 많아요. 나중에 다시 해 주세요.');
      const { username, name, password, inviteCode, agree } = req.body ?? {};
      const email = cleanEmail(req.body?.email);
      if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
        return fail(reply, 400, '아이디는 영문과 숫자 4~20자로 만들어 주세요.');
      }
      const displayName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
      if (!displayName) return fail(reply, 400, '이름을 입력해 주세요.');
      if (!validPassword(password)) return fail(reply, 400, `비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`);
      if (getSettings().legalRequired && agree !== true) return fail(reply, 400, '이용약관과 개인정보 처리방침에 동의해 주세요.');
      const mustConfirm = emailRequired();
      if (mustConfirm && !email) return fail(reply, 400, '이메일을 입력해 주세요.');
      if (email && !EMAIL_RE.test(email)) return fail(reply, 400, '이메일 주소가 올바르지 않아요.');

      // An invite code lets someone apply while open signup is off and pre-selects their folders.
      // Either way the admin approves every new member.
      let invite: Invite | undefined;
      const code = typeof inviteCode === 'string' ? inviteCode.trim().toUpperCase() : '';
      if (code) {
        invite = db.prepare('SELECT * FROM invites WHERE upper(code) = ?').get(code) as Invite | undefined;
        const usable = invite && invite.uses < invite.max_uses && (!invite.expires_at || invite.expires_at > Date.now());
        if (!usable) {
          signupLimiter.recordFailure(clientInfo(req).ip);
          return fail(reply, 400, '초대 코드가 맞지 않거나 이미 쓰였어요.');
        }
      }
      if (!invite && !getSettings().signupOpen) return fail(reply, 403, '지금은 초대 코드가 있어야 가입할 수 있어요.');
      // Only from here on is anything told about other accounts: to people who may sign up at all.
      const taken = (code: number, message: string) => {
        takenLimiter.recordFailure(clientInfo(req).ip);
        return fail(reply, code, message);
      };
      if (email && emailTaken(email)) return taken(409, '이미 가입에 쓰인 이메일이에요.');
      if (users.nameTaken(username)) return taken(409, '이미 쓰고 있는 아이디예요. (대소문자만 다른 아이디도 안 돼요)');
      if (isGone(username)) return taken(403, '탈퇴했거나 삭제된 계정의 아이디는 다시 쓸 수 없어요. 다른 아이디로 가입해 주세요.');

      db.exec('BEGIN');
      let id: number;
      try {
        const res = db
          .prepare("INSERT INTO users (id, username, name, password_hash, role, status, created_at, invite_code, terms_version, terms_agreed_at, email) VALUES (?, ?, ?, ?, 'user', 'pending', ?, ?, ?, ?, ?)")
          .run(nextUserId(), username, displayName, hashPassword(password), Date.now(), invite?.code ?? null, agree === true ? getSettings().legalVersion : null, agree === true ? Date.now() : null, mustConfirm ? null : email || null);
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
      if (mustConfirm) {
        try {
          await sendCode(users.byId(id)!, email, 'signup');
        } catch (err) {
          // No mail, no account: undo the signup so they can simply try again.
          db.prepare('DELETE FROM users WHERE id = ?').run(id);
          if (invite) {
            db.prepare('UPDATE invites SET uses = uses - 1 WHERE code = ?').run(invite.code);
            db.prepare('DELETE FROM invite_uses WHERE user_id = ?').run(id);
          }
          req.log.warn(`[Aurora] 인증 메일 실패: ${mailError(err)}`);
          return fail(reply, 502, '인증 메일을 보내지 못했어요. 주소를 확인하거나 잠시 후 다시 해 주세요.');
        }
      }
      const past = goneWithEmail(email).map((g) => `@${g.username}`);
      audit(req, 'signup', {
        userId: id,
        detail: [email, invite ? `초대 코드 ${invite.code}` : '', past.length ? `전에 탈퇴·삭제된 계정의 이메일 (${past.join(', ')})` : ''].filter(Boolean).join(' · ') || undefined,
      });
      // Counts towards the limit so nobody can flood the approval list.
      if (!invite) signupLimiter.recordFailure(clientInfo(req).ip);
      // Without a mail server there is no e-mail step: straight on to Discord.
      const needDiscord = !mustConfirm && signupNeedsDiscord(users.byId(id)!);
      return reply.code(201).send({ user: null, pending: true, emailSent: mustConfirm, email: mustConfirm ? email : null, discordPass: needDiscord ? signupPass(id) : null });
    },
  );

  app.post<{ Body: { current?: unknown; next?: unknown } }>(
    '/api/me/password',
    { preHandler: requireUser },
    async (req, reply) => {
      const u = currentUser(req)!;
      const { current, next } = req.body ?? {};
      if (!ownPassword(u, current, reply, '지금 비밀번호가 맞지 않아요.')) return reply;
      if (!validPassword(next)) return fail(reply, 400, `새 비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), u.id);
      removeAppPasswords(u.id);
      destroyUserSessions(u.id, req); // other devices are logged out
      audit(req, 'password');
      return { ok: true };
    },
  );

  // The page says which tab was opened (folders are logged when they are listed): "최근 파일 접속" in the log.
  app.post<{ Body: { page?: unknown } }>('/api/me/page', { preHandler: requireUser }, async (req) => {
    if (typeof req.body?.page === 'string') auditPage(req, req.body.page);
    return { ok: true };
  });

  app.get('/api/me/usage', { preHandler: requireUser }, async (req) => usageOf(currentUser(req)!));

  /** A member's own activity log (newest first, "더 보기" with before=<id>). */
  app.get<{ Querystring: { before?: string; limit?: string } }>('/api/me/activity', { preHandler: requireUser }, async (req) => {
    const u = currentUser(req)!;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const rows = db
      .prepare(
        `SELECT id, action, path, bytes, at, ip, country, ua, detail, user_id AS userId, ? AS username, ? AS name
         FROM activity WHERE user_id = ? AND id < ? AND action NOT IN ('browse', 'page', 'download-part', 'view-part', 'share-part') ORDER BY id DESC LIMIT ?`,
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
