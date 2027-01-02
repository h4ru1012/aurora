// Detailed activity log: who did what, when, from which IP / country / device.
import { BlockList, isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';
import { currentUser, users } from './auth.ts';
import { notify, retract } from './notify.ts';
import { db } from './db.ts';
import { publish } from './events.ts';

/** Cloudflare's published edge ranges (cloudflare.com/ips). Only these may tell us the visitor IP. */
const cloudflare = new BlockList();
for (const r of [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
]) {
  const [net, bits] = r.split('/');
  cloudflare.addSubnet(net, Number(bits), 'ipv4');
}
for (const r of ['2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32']) {
  const [net, bits] = r.split('/');
  cloudflare.addSubnet(net, Number(bits), 'ipv6');
}

const viaCloudflare = (ip: string) => {
  const v = ip.replace(/^::ffff:/i, '');
  const type = isIP(v);
  return type !== 0 && cloudflare.check(v, type === 6 ? 'ipv6' : 'ipv4');
};

/** The visitor's real address and country (Cloudflare tells us both when the request came through it). */
export function clientInfo(req: FastifyRequest): { ip: string; country: string | null } {
  const ip = req.ip;
  if (viaCloudflare(ip)) {
    const real = String(req.headers['cf-connecting-ip'] ?? '').trim();
    const country = String(req.headers['cf-ipcountry'] ?? '').trim().toUpperCase();
    return { ip: isIP(real) ? real : ip, country: /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : null };
  }
  return { ip: ip.replace(/^::ffff:/i, ''), country: null };
}

export const userAgent = (req: FastifyRequest) => String(req.headers['user-agent'] ?? '').slice(0, 300) || null;

export interface AuditOptions {
  path?: string;
  bytes?: number;
  /** Extra words shown in the log, e.g. "→ 사진/2026" or "아이디: hacker1". */
  detail?: string;
  /** Defaults to the logged-in user; null for visitors. */
  userId?: number | null;
}

/** One line in the activity log. Never throws (logging must not break the request). */
export function audit(req: FastifyRequest | null, action: string, o: AuditOptions = {}): { id: number; note: object | null } | null {
  try {
    const who = o.userId !== undefined ? o.userId : req ? (currentUser(req)?.id ?? null) : null;
    const where = req ? clientInfo(req) : { ip: null, country: null };
    const at = Date.now();
    const ua = req ? userAgent(req) : null;
    const row = db.prepare('INSERT INTO activity (user_id, action, path, bytes, at, ip, country, ua, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      who, action, o.path ?? '', o.bytes ?? 0, at, where.ip, where.country, ua, o.detail?.slice(0, 500) ?? null,
    );
    const u = who ? users.byId(who) : undefined;
    const note = notify({ action, who: u ? `${u.name} (@${u.username})` : null, path: o.path, detail: o.detail, bytes: o.bytes, ip: where.ip, country: where.country, ua, at, admin: u?.role === 'admin' });
    // Open pages that show this kind of thing fetch it again (live updates).
    publish(action, o.path, who);
    return { id: Number(row.lastInsertRowid), note };
  } catch {
    return null;
  }
}

const seenAt = new Map<string, number>();
const SEEN_MAX = 20_000;
/** Has this happened within `ms`? (Then it isn't noted again, and the clock keeps its first time.) */
function again(key: string, ms: number): boolean {
  const now = Date.now();
  if ((seenAt.get(key) ?? 0) > now - ms) return true;
  // Full: the ones noted longest ago go, not all of them (a busy CDN would have everything written down again).
  if (seenAt.size >= SEEN_MAX) for (const k of [...seenAt.keys()].slice(0, SEEN_MAX / 10)) seenAt.delete(k);
  seenAt.delete(key); // to the end of the line
  seenAt.set(key, now);
  return false;
}
/** True once a minute per key. */
export const onceAMinute = (key: string) => !again(key, 60_000);
/**
 * A CDN file is often loaded over and over (a picture on someone's page, every visitor, every reload): the same
 * visitor asking for the same file again within 30 minutes isn't a new line.
 */
export const cdnAgain = (req: FastifyRequest, path: string) => again(`cdn|${clientInfo(req).ip}|${path}`, 30 * 60_000);
/**
 * The same person opening the same file again within a few seconds is one opening: players (Safari above all)
 * ask for the first bytes two or three times before they start.
 */
export const sameOpening = (req: FastifyRequest, path: string) => again(`${visitorKey(req)}|${path}`, 5_000);

/** The address of the page in readable form ("%" that isn't an escape: left as it is). */
function pageOf(req: FastifyRequest): string {
  const p = req.url.split('?')[0];
  try {
    return decodeURIComponent(p).slice(0, 200);
  } catch {
    return p.slice(0, 200);
  }
}

/**
 * Someone opened the site (the page itself, not each request). Once per 30 minutes per member,
 * or per address for visitors who aren't logged in, so a busy evening is a few lines, not hundreds.
 */
const recentVisit = new Map<string, number>();
/** Who this is for the "once per …" rules: the member, or the address of someone not logged in. */
const visitorKey = (req: FastifyRequest) => {
  const u = currentUser(req);
  return u ? `u${u.id}` : `ip${clientInfo(req).ip}`;
};
/**
 * The folder the page opens by itself right after a visit line. That first folder-open is part of the same
 * visit, so it isn't logged (or sent to Discord) as a second line.
 */
const visitOpens = new Map<string, { at: number; matches: (path: string) => boolean }>();
/**
 * The other order: a page that was already open asks for its folder (e.g. after the site restarted), and a
 * moment later the person reloads. The visit line then takes back that folder-open line and its alert.
 */
const lastBrowse = new Map<string, { at: number; path: string; line: { id: number; note: object | null } }>();
/** The tabs that aren't a folder, by address: their names in the log ("최근 파일 접속"). Same addresses as web App.tsx. */
export const PAGES: Record<string, string> = {
  '/recent': '최근 파일',
  '/photos': '갤러리',
  '/storage': '저장 공간',
  '/shares': '공유 링크',
  '/trash': '휴지통',
  '/me': '내 정보',
  '/admin': '관리',
};
const ADMIN_PAGES = new Set(['/storage', '/admin']);

function opensFolder(page: string): ((path: string) => boolean) | null {
  if (PAGES[page]) return (p) => p === page;
  if (page === '/' || page === '/files' || page === '/files/') return (p) => p === '';
  if (page.startsWith('/files/')) {
    const rel = page.slice('/files/'.length).replace(/\/+$/, '');
    return (p) => p === rel;
  }
  if (page === '/container' || page.startsWith('/container/')) return (p) => p === '컨테이너' || p.startsWith('컨테이너/');
  const share = /^\/s\/([A-Za-z0-9]{10})/.exec(page);
  if (share) return (p) => p === `s/${share[1]}`;
  return null;
}

/**
 * `previewBot`: the request says it is a link-preview service (Discord, KakaoTalk...). Without a login that is
 * logged as 'preview' (once per 30 minutes per address, no Discord alert), so a card being drawn isn't a
 * "사이트 접속" ping, yet someone only pretending to be a bot still leaves a line with their address.
 */
export function auditVisit(req: FastifyRequest, previewBot = false): void {
  try {
    const u = currentUser(req);
    const now = Date.now();
    if (previewBot && !u) {
      const key = `p${clientInfo(req).ip}`;
      if ((recentVisit.get(key) ?? 0) > now - 30 * 60_000) return;
      if (recentVisit.size > 5000) recentVisit.clear();
      recentVisit.set(key, now);
      audit(req, 'preview', { detail: pageOf(req) });
      return;
    }
    const key = visitorKey(req);
    if ((recentVisit.get(key) ?? 0) > now - 30 * 60_000) return;
    if (recentVisit.size > 5000) recentVisit.clear();
    recentVisit.set(key, now);
    const page = pageOf(req);
    const matches = opensFolder(page);
    const before = lastBrowse.get(key);
    lastBrowse.delete(key);
    if (matches && before && now - before.at < 15_000 && matches(before.path)) {
      db.prepare("DELETE FROM activity WHERE id = ? AND action IN ('browse', 'page')").run(before.line.id);
      retract(before.line.note);
    } else if (matches) {
      if (visitOpens.size > 5000) visitOpens.clear();
      visitOpens.set(key, { at: now, matches });
    }
    const where = page.startsWith('/s/') ? '공유 링크' : page.startsWith('/admin') || page.startsWith('/manage') ? '관리' : u ? (PAGES[page] ?? '') : '로그인 화면';
    audit(req, 'visit', { detail: [where, page !== '/' ? page : ''].filter(Boolean).join(' · ') || undefined });
  } catch {
    // ignore
  }
}

/**
 * Every time someone opens a folder is logged (the page marks its own quiet reloads with refresh=1). Only the
 * same request arriving twice within a moment (double click, two requests from one open) counts once.
 */
const recentBrowse = new Map<string, number>();
export function auditBrowse(req: FastifyRequest, path: string): void {
  logOpen(req, path, () => audit(req, 'browse', { path }));
}

/** Someone opened a tab that isn't a folder (the page says so itself). Unknown addresses and tabs not theirs: nothing. */
export function auditPage(req: FastifyRequest, page: string): void {
  if (!Object.hasOwn(PAGES, page) || (ADMIN_PAGES.has(page) && currentUser(req)?.role !== 'admin')) return;
  logOpen(req, page, () => audit(req, 'page', { detail: PAGES[page] }));
}

/** `path`: the folder, or the tab's address (starts with "/", which no folder path does). */
function logOpen(req: FastifyRequest, path: string, write: () => ReturnType<typeof audit>): void {
  const u = currentUser(req);
  const key = `${u?.id ?? clientInfo(req).ip}|${path}`;
  const now = Date.now();
  if ((recentBrowse.get(key) ?? 0) > now - 1000) return;
  if (recentBrowse.size > 5000) recentBrowse.clear();
  recentBrowse.set(key, now);
  // The folder the visit's page opened (within a few seconds): already said by the visit line.
  const vk = visitorKey(req);
  const visit = visitOpens.get(vk);
  if (visit) {
    visitOpens.delete(vk);
    if (now - visit.at < 15_000 && visit.matches(path)) return;
  }
  const line = write();
  if (lastBrowse.size > 5000) lastBrowse.clear();
  if (line) lastBrowse.set(vk, { at: now, path, line });
}
