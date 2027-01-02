// 패스키: logging in with a fingerprint, face or screen lock instead of a password. The phone or PC keeps a secret key
// for this site's address only; here is just its public half. Works only at PUBLIC_URL over https (or localhost).
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { config } from './config.ts';
import { db, type User } from './db.ts';
import { randomId } from './util.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS passkeys (
    id           TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    public_key   BLOB NOT NULL,
    counter      INTEGER NOT NULL,
    transports   TEXT NOT NULL,
    name         TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    last_used_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS passkeys_user ON passkeys(user_id);
`);

interface Row {
  id: string;
  user_id: number;
  public_key: Uint8Array<ArrayBuffer>;
  counter: number;
  transports: string;
  name: string;
  created_at: number;
  last_used_at: number | null;
}

const site = new URL(config.publicUrl);
/** The address passkeys belong to; null when this site's address can't have any (plain http, an IP). */
export const passkeyHost = (): string | null => {
  const local = site.hostname === 'localhost';
  return (site.protocol === 'https:' || local) && !/^[\d.]+$|:/.test(site.hostname) ? site.hostname : null;
};
const MAX_PER_USER = 20;
const WAIT_MS = 5 * 60_000;

/** Questions asked and not answered yet: ticket (or "u<id>" while adding one) → what must come back signed. */
const asked = new Map<string, { challenge: string; at: number }>();
function ask(key: string, challenge: string): void {
  const now = Date.now();
  for (const [k, v] of asked) if (now - v.at > WAIT_MS) asked.delete(k);
  if (asked.size > 5000) asked.clear();
  asked.set(key, { challenge, at: now });
}
/** Good for one try. */
function answered(key: string): string | null {
  const a = asked.get(key);
  asked.delete(key);
  return a && Date.now() - a.at <= WAIT_MS ? a.challenge : null;
}

export const passkeysOf = (userId: number) =>
  (db.prepare('SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at').all(userId) as unknown as Row[]).map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, lastUsedAt: r.last_used_at }));

export async function startAdding(u: User) {
  const mine = db.prepare('SELECT id, transports FROM passkeys WHERE user_id = ?').all(u.id) as { id: string; transports: string }[];
  if (mine.length >= MAX_PER_USER) return null;
  const options = await generateRegistrationOptions({
    rpName: config.siteName,
    rpID: passkeyHost()!,
    userName: u.username,
    userDisplayName: u.name,
    userID: new TextEncoder().encode(`aurora-${u.id}`),
    attestationType: 'none',
    excludeCredentials: mine.map((m) => ({ id: m.id, transports: JSON.parse(m.transports) })),
    // Found by the device itself (no user name typed), and always with a fingerprint, face or PIN.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  ask(`u${u.id}`, options.challenge);
  return options;
}

export async function finishAdding(u: User, response: unknown, name: string): Promise<boolean> {
  const challenge = answered(`u${u.id}`);
  if (!challenge) return false;
  try {
    const r = await verifyRegistrationResponse({
      response: response as Parameters<typeof verifyRegistrationResponse>[0]['response'],
      expectedChallenge: challenge,
      expectedOrigin: site.origin,
      expectedRPID: passkeyHost()!,
      requireUserVerification: true,
    });
    if (!r.verified || !r.registrationInfo) return false;
    const c = r.registrationInfo.credential;
    db.prepare('INSERT INTO passkeys (id, user_id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      c.id, u.id, c.publicKey, c.counter, JSON.stringify(c.transports ?? []), name, Date.now(),
    );
    return true;
  } catch {
    return false;
  }
}

export const countPasskeys = (userId: number) => (db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').get(userId) as { n: number }).n;
/** All of them, when an admin sets a new password because someone else may have got in. Returns how many. */
export const removePasskeys = (userId: number) => Number(db.prepare('DELETE FROM passkeys WHERE user_id = ?').run(userId).changes);

export const removePasskey = (userId: number, id: string): string | null => {
  const r = db.prepare('SELECT name FROM passkeys WHERE id = ? AND user_id = ?').get(id, userId) as { name: string } | undefined;
  if (r) db.prepare('DELETE FROM passkeys WHERE id = ?').run(id);
  return r?.name ?? null;
};

export async function startLogin() {
  const options = await generateAuthenticationOptions({ rpID: passkeyHost()!, userVerification: 'required' });
  const ticket = randomId(24);
  ask(ticket, options.challenge);
  return { ticket, options };
}

/** Whose passkey this answer was signed with; null when it isn't a good one. */
export async function finishLogin(ticket: string, response: unknown): Promise<{ userId: number; name: string } | null> {
  const challenge = answered(ticket);
  const id = (response as { id?: unknown } | null)?.id;
  if (!challenge || typeof id !== 'string') return null;
  const row = db.prepare('SELECT * FROM passkeys WHERE id = ?').get(id) as unknown as Row | undefined;
  if (!row) return null;
  try {
    const r = await verifyAuthenticationResponse({
      response: response as Parameters<typeof verifyAuthenticationResponse>[0]['response'],
      expectedChallenge: challenge,
      expectedOrigin: site.origin,
      expectedRPID: passkeyHost()!,
      credential: { id: row.id, publicKey: row.public_key, counter: row.counter, transports: JSON.parse(row.transports) },
      requireUserVerification: true,
    });
    if (!r.verified) return null;
    db.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?').run(r.authenticationInfo.newCounter, Date.now(), row.id);
    return { userId: row.user_id, name: row.name };
  } catch {
    return null;
  }
}
