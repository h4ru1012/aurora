// Live updates: open pages keep a connection (/api/events, Server-Sent Events) and are told *what kind* of thing
// changed ("files", "members", ...) whenever something is logged, so they fetch it again by themselves instead of
// waiting for a reload. Only the kinds go out, never paths or names: each page then asks for what it is allowed to
// see, the same as before. A member only hears about files in folders they can open; the admin-only kinds go to
// admins only.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentUser, requireUser, sessionToken, users } from './auth.ts';
import { appVersion } from './config.ts';
import { db, type User } from './db.ts';
import { canAccess } from './files.ts';
import { sha256 } from './util.ts';

export type Topic = 'files' | 'trash' | 'shares' | 'members' | 'admin' | 'settings' | 'activity' | 'sessions' | 'blocks';

/** Kinds that only an admin's pages show. */
const ADMIN_ONLY = new Set<Topic>(['members', 'admin', 'activity', 'sessions', 'blocks']);

/** What a logged action changes, as the kinds of things a page shows. */
export function topicsFor(action: string): Topic[] {
  const t: Topic[] = ['activity'];
  if (['upload', 'mkdir', 'rename', 'move', 'copy', 'unzip', 'edit', 'share-upload'].includes(action)) t.push('files');
  if (['delete', 'restore', 'purge'].includes(action)) t.push('files', 'trash');
  if (['share', 'share-edit', 'share-delete', 'share-download', 'share-zip', 'share-upload'].includes(action)) t.push('shares');
  if (/^(signup|email-verified|email-change|member-|discord-link|withdraw|profile|consent|2fa-)/.test(action)) t.push('members');
  if (/^(group-|invite-)/.test(action)) t.push('admin');
  // (화면 권한: the menu of whoever it is about changes at once.)
  if (['settings', 'member-screens', 'group-edit', 'group-delete'].includes(action)) t.push('settings');
  if (/^(login|logout|session-end|password$|password-reset$)/.test(action)) t.push('sessions');
  if (/^ip-/.test(action) || action === 'login-fail') t.push('blocks');
  return t;
}

interface Listener {
  user: User;
  tokenHash: string;
  reply: FastifyReply;
  pending: Set<Topic>;
  timer: NodeJS.Timeout | null;
}

const listeners = new Set<Listener>();

/** How many pages are listening (tests, and the admin's system view if wanted). */
export const listenerCount = () => listeners.size;

/**
 * Something was logged: tell the pages that can see it. Close together (a folder of uploads, a move of many
 * files) they are sent as one message a moment later, so a page fetches once instead of once per file.
 */
export function publish(action: string, path?: string, byUserId?: number | null): void {
  const topics = topicsFor(action);
  for (const l of listeners) {
    const admin = l.user.role === 'admin';
    for (const t of topics) {
      if (ADMIN_ONLY.has(t) && !admin) continue;
      // A member hears about files only where they can look; and about shares only their own (or an admin's view).
      if ((t === 'files' || t === 'trash') && !admin && !(path && canAccess(l.user, path))) continue;
      if (t === 'shares' && !admin && byUserId !== l.user.id) continue;
      l.pending.add(t);
    }
    if (l.pending.size && !l.timer) l.timer = setTimeout(() => flush(l), 250);
  }
}

function flush(l: Listener): void {
  l.timer = null;
  if (!l.pending.size) return;
  const topics = [...l.pending];
  l.pending.clear();
  send(l, `data: ${JSON.stringify({ topics })}\n\n`);
}

function send(l: Listener, text: string): void {
  try {
    l.reply.raw.write(text);
  } catch {
    drop(l);
  }
}

function drop(l: Listener): void {
  if (l.timer) clearTimeout(l.timer);
  listeners.delete(l);
  try {
    l.reply.raw.end();
  } catch {
    /* already closed */
  }
}

/** Still logged in with an active account? (A session ended by the admin, or a blocked member, stops listening.) */
function stillValid(l: Listener): boolean {
  const row = db.prepare('SELECT s.user_id FROM sessions s WHERE s.token_hash = ? AND s.expires_at > ?').get(l.tokenHash, Date.now()) as
    | { user_id: number }
    | undefined;
  if (!row || row.user_id !== l.user.id) return false;
  const u = users.byId(row.user_id);
  if (!u || u.status !== 'active') return false;
  l.user = u; // role or folder access may have changed
  return true;
}

// A comment line now and then keeps proxies from closing a quiet connection, and checks the login is still good.
const HEARTBEAT = 25_000;
setInterval(() => {
  for (const l of listeners) {
    if (!stillValid(l)) drop(l);
    else send(l, ': ping\n\n');
  }
}, HEARTBEAT).unref();

/** At most this many open pages per member (a page that is hidden closes its connection anyway). */
const PER_USER = 8;

export async function eventRoutes(app: FastifyInstance): Promise<void> {
  // Open connections never go idle, so shutting down closes them itself (or it would wait for them forever).
  app.addHook('onClose', async () => {
    for (const l of listeners) drop(l);
  });
  app.get('/api/events', { preHandler: requireUser }, async (req: FastifyRequest, reply: FastifyReply) => {
    const user = currentUser(req)!;
    const token = sessionToken(req)!;
    // Refused rather than closing an older one: that page would reconnect and close another, round and round.
    // (A refused page simply goes without live updates until it is hidden and shown again.)
    if ([...listeners].filter((l) => l.user.id === user.id).length >= PER_USER) return reply.code(429).send({ error: '열린 화면이 너무 많아요.' });
    reply.hijack();
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      // nginx (and the NAS's reverse proxy) would otherwise hold the messages back.
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
    });
    const l: Listener = { user, tokenHash: sha256(token), reply, pending: new Set(), timer: null };
    listeners.add(l);
    // Wait 5 s before reconnecting after a drop; then say hello with the running version, so a page built
    // for an older one (the server was just updated) knows to load the new one.
    send(l, `retry: 5000\nevent: hello\ndata: ${JSON.stringify({ version: appVersion })}\n\n`);
    req.raw.on('close', () => drop(l));
  });
}
