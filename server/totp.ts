// 2단계 인증: time-based one-time codes (RFC 6238, the 6 digits apps like Google Authenticator show every 30 s).
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { sha256 } from './util.ts';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function fromBase32(s: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new secret: 20 random bytes, as the 32 letters people can also type into the app by hand. */
export const newSecret = () => base32(crypto.randomBytes(20));

const STEP = 30_000;

/** The 6-digit code for one 30-second step. */
export function codeAt(secret: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', fromBase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, '0');
}

/**
 * Checks a typed code: this step or one either side (phones a little off the clock).
 * Returns the step it matched, which must be newer than the last one used (a code works once), or null.
 */
export function checkCode(secret: string, code: string, lastStep: number | null, now = Date.now()): number | null {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const at = Math.floor(now / STEP);
  for (const step of [at, at - 1, at + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    if (crypto.timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(c))) return step;
  }
  return null;
}

/** The otpauth:// address the phone app reads from the QR code. */
export function otpUri(secret: string, site: string, username: string): string {
  const label = encodeURIComponent(`${site}:${username}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(site)}&algorithm=SHA1&digits=6&period=30`;
}

export const qrSvg = (text: string) => QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });

/** 10 one-use recovery codes ("abcd-efgh-ijkl") for a lost phone; only their hashes are kept. */
export function newRecoveryCodes(): { codes: string[]; hashes: string[] } {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const codes = Array.from({ length: 10 }, () => {
    const b = crypto.randomBytes(12);
    const s = [...b].map((x) => abc[x % abc.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
  });
  return { codes, hashes: codes.map((c) => sha256(c)) };
}

/** A recovery code as typed (any case, with or without dashes or spaces) → its hash. */
export const recoveryHash = (typed: string) => {
  const s = typed.toLowerCase().replace(/[^a-z0-9]/g, '');
  return s.length === 12 ? sha256(`${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`) : null;
};
