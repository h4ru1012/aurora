// "디스코드 연결": every member links their Discord account (log in on Discord, OAuth2 'identify' only),
// so the admin knows how to reach them. Needs a Discord app: DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET.
import crypto from 'node:crypto';
import { config } from './config.ts';
import { topAdminId, type User } from './db.ts';
import { getSettings } from './settings.ts';

export const discordConfigured = () => !!(config.discordClientId && config.discordClientSecret);

/** Someone who must still link Discord before using the site: everyone but the one 최고관리자 (other admins too). */
export const needsDiscord = (u: User) => discordConfigured() && getSettings().discordLinkRequired && u.status === 'active' && !u.discord_id && u.id !== topAdminId();

/**
 * Someone applying to join who still has to link Discord: the application counts (the admin can approve it)
 * only once the e-mail is confirmed and Discord is linked.
 */
export const signupNeedsDiscord = (u: User) => discordConfigured() && getSettings().discordLinkRequired && u.status === 'pending' && !u.discord_id;

export const redirectUri = () => `${config.publicUrl}/api/auth/discord/callback`;

/**
 * An applicant isn't logged in, so after the e-mail step (or the password, when they come back later)
 * they get a short-lived pass for the Discord step: token → their account. Good for 30 minutes.
 */
const signupPasses = new Map<string, { userId: number; at: number }>();
const PASS_MS = 30 * 60_000;
export function signupPass(userId: number): string {
  const now = Date.now();
  for (const [k, v] of signupPasses) if (now - v.at > PASS_MS) signupPasses.delete(k);
  const token = crypto.randomBytes(24).toString('base64url');
  signupPasses.set(token, { userId, at: now });
  return token;
}
export function passOwner(token: string): number | null {
  const p = signupPasses.get(token);
  return p && Date.now() - p.at <= PASS_MS ? p.userId : null;
}

/**
 * Login attempts on their way to Discord and back: state → who started it, from where, and a secret kept
 * in a cookie of the browser that started it. Good for 10 minutes.
 * The cookie stops someone from sending their own half-finished link to another person, who would then
 * attach *their* Discord account to the sender's account.
 */
const pending = new Map<string, { userId: number; at: number; signup: boolean; browser: string }>();
const STATE_MS = 10 * 60_000;
export const BROWSER_COOKIE = 'aurora_discord';
export const browserCookieOptions = (secure: boolean) => ({ path: '/api/auth/discord', httpOnly: true, sameSite: 'lax' as const, secure, maxAge: STATE_MS / 1000 });

/** Where to send the browser, and the secret to put in its cookie. */
export function startLogin(userId: number, signup = false): { url: string; browser: string } {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > STATE_MS) pending.delete(k);
  const state = crypto.randomBytes(24).toString('base64url');
  const browser = crypto.randomBytes(24).toString('base64url');
  pending.set(state, { userId, at: now, signup, browser });
  const q = new URLSearchParams({ client_id: config.discordClientId, response_type: 'code', redirect_uri: redirectUri(), scope: 'identify', state, prompt: 'consent' });
  return { url: `https://discord.com/oauth2/authorize?${q}`, browser };
}

/** Who the state was made for, whether it came from signing up, and its browser secret (used once); null when unknown or too old. */
export function takeState(state: string): { userId: number; signup: boolean; browser: string } | null {
  const p = pending.get(state);
  pending.delete(state);
  return p && Date.now() - p.at <= STATE_MS ? { userId: p.userId, signup: p.signup, browser: p.browser } : null;
}

export interface DiscordAccount {
  id: string;
  username: string;
  globalName: string | null;
}

/** Code from Discord → the account it belongs to. Throws on any failure. */
export async function fetchAccount(code: string): Promise<DiscordAccount> {
  const tokenRes = await fetch(`${config.discordApi}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), client_id: config.discordClientId, client_secret: config.discordClientSecret }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenRes.ok) throw new Error(`token ${tokenRes.status}`);
  const token = (await tokenRes.json()) as { access_token?: string; token_type?: string };
  if (!token.access_token) throw new Error('no token');
  const meRes = await fetch(`${config.discordApi}/users/@me`, {
    headers: { authorization: `${token.token_type ?? 'Bearer'} ${token.access_token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!meRes.ok) throw new Error(`me ${meRes.status}`);
  const me = (await meRes.json()) as { id?: string; username?: string; global_name?: string | null; discriminator?: string };
  if (!me.id || !/^\d{5,25}$/.test(me.id) || !me.username) throw new Error('bad account');
  // Older accounts still have a #1234 tag.
  const username = me.discriminator && me.discriminator !== '0' ? `${me.username}#${me.discriminator}` : me.username;
  return { id: me.id, username: username.slice(0, 60), globalName: me.global_name ? me.global_name.slice(0, 60) : null };
}
