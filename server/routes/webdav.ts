// 드라이브 연결 (WebDAV): the files as a network drive in Windows, macOS, phones and other programs, at /dav.
// Off until an admin switches it on. In with one's id and an 앱 비밀번호 (apppass.ts). What may be done where is decided
// by the same functions as on the pages: permissions, limits, speed, the trash and the log are all the same.
import fs from 'node:fs';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { checkAppPassword, noteAppPasswordUse } from '../apppass.ts';
import { audit, clientInfo, sameOpening } from '../audit.ts';
import { actAs, currentUser, needsConsent, users } from '../auth.ts';
import { BLOCKED_MESSAGE, isBlockedReq } from '../blocks.ts';
import { config } from '../config.ts';
import { CONTAINER_DIR, containerPath, ensureContainer } from '../containers.ts';
import { hasScreen } from '../screens.ts';
import { db, type User } from '../db.ts';
import { needsDiscord } from '../discord.ts';
import { needsEmail } from '../email.ts';
import { absPath, allowedRoots, assertAccess, assertCan, assertChange, assertReplace, cleanName, cleanRel, internalPath, isHiddenName, listDir, PathError, setOwner, statEntry, type Entry } from '../files.ts';
import { addFolderSize, assertDownloadAllowed, assertUploadAllowed } from '../limits.ts';
import { newAt, trashItems } from '../ops.ts';
import { mimeOf, sendFile } from '../serve.ts';
import { getSettings } from '../settings.ts';
import { memberThrottle, through } from '../throttle.ts';
import { assertDiskRoom } from '../transfer.ts';
import { randomId, sha256 } from '../util.ts';
import { wrongLogin } from './auth.ts';
import { doRename, invalidateUsage, makeFolder, moveItems, trashFor } from './fs.ts';
import { isLocalIp } from './setup.ts';

const PREFIX = '/dav';
const EXTRA = ['PROPFIND', 'PROPPATCH', 'MKCOL', 'COPY', 'MOVE', 'LOCK', 'UNLOCK'];
const ALLOW = ['OPTIONS', 'GET', 'HEAD', 'PUT', 'DELETE', ...EXTRA].join(', ');
const TEMP = internalPath('uploads');

// ------------------------------------------------------------ who

/** A drive whose password was deleted keeps trying the same one: that is one wrong try, not a hundred. */
const wrongBefore = new Map<string, number>();

async function signIn(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
  if (!getSettings().webdav) return reply.code(404).send({ error: '드라이브 연결이 꺼져 있어요.' });
  reply.header('dav', '1, 2').header('ms-author-via', 'DAV');
  // Programs ask what this is before they log in.
  if (req.method === 'OPTIONS') return reply.header('allow', ALLOW).code(200).send();
  if (isBlockedReq(req)) return reply.code(403).send({ error: BLOCKED_MESSAGE });
  const { ip } = clientInfo(req);
  // The password goes along with every request: never in the clear over the internet.
  if (req.protocol !== 'https' && !isLocalIp(ip)) return reply.code(403).send({ error: 'https 주소로 연결해 주세요.' });
  const ask = () => reply.header('www-authenticate', 'Basic realm="Aurora", charset="UTF-8"').code(401).send({ error: '아이디와 앱 비밀번호가 필요해요.' });
  const basic = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(req.headers.authorization ?? '');
  if (!basic) return ask();
  const pair = Buffer.from(basic[1], 'base64').toString('utf8');
  const colon = pair.indexOf(':');
  const username = pair.slice(0, Math.max(0, colon)).trim();
  const password = pair.slice(colon + 1);
  if (!username || !password) return ask();
  const u = users.byUsername(username);
  const pass = u ? checkAppPassword(u.id, password) : null;
  if (!u || !pass) {
    const key = sha256(`${ip}|${pair}`);
    const now = Date.now();
    if ((wrongBefore.get(key) ?? 0) < now - 60 * 60_000) {
      if (wrongBefore.size > 5000) wrongBefore.clear();
      wrongBefore.set(key, now);
      if (wrongLogin(req, u, username, '드라이브 연결')) return reply.code(403).send({ error: BLOCKED_MESSAGE });
    }
    return ask();
  }
  if (u.status !== 'active' || needsConsent(u) || needsEmail(u) || needsDiscord(u)) {
    return reply.code(403).send({ error: '먼저 사이트에 로그인해서 계정을 확인해 주세요.' });
  }
  actAs(req, u);
  if (pass.lastIp !== ip || Date.now() - (pass.lastUsedAt ?? 0) > 12 * 60 * 60_000) audit(req, 'login', { detail: `드라이브 연결 (${pass.name})` });
  if (pass.lastIp !== ip || Date.now() - (pass.lastUsedAt ?? 0) > 60_000) noteAppPasswordUse(pass.id, ip);
  return undefined;
}

// ------------------------------------------------------------ where

/**
 * What is at the top of a member's drive: the folders they were given, by their own names, and their 컨테이너. (A folder
 * they were given may be deep inside others they can't see.) null = an admin, whose drive is simply everything.
 */
function topOf(u: User): Map<string, string> | null {
  const roots = allowedRoots(u);
  if (roots === null) return null;
  const home = hasScreen(u, 'container') ? containerPath(u) : null;
  const top = new Map<string, string>();
  const put = (want: string, rel: string) => {
    let name = want;
    for (let i = 2; top.has(name); i++) name = `${want} (${i})`;
    top.set(name, rel);
  };
  if (home) put(CONTAINER_DIR, home);
  for (const r of roots.filter((x) => x !== home).sort()) put(r.split('/').pop()!, r);
  return top;
}

/** macOS sends Korean names in pieces (ㄱ+ㅏ): the name as it is on the disk, else put together. */
function asOnDisk(rel: string): string {
  let at = '';
  for (const part of rel.split('/').filter(Boolean)) {
    const plain = at ? `${at}/${part}` : part;
    const whole = part.normalize('NFC');
    at = whole === part || fs.existsSync(absPath(plain)) ? plain : at ? `${at}/${whole}` : whole;
  }
  return at;
}

/** The address of a request (or its Destination) → where that is in the files. */
function relOf(u: User, address: string): string {
  let p: string;
  try {
    p = decodeURIComponent(address);
  } catch {
    throw new PathError(400, '경로가 올바르지 않아요.');
  }
  const parts = p.split('/').filter(Boolean);
  // Windows and macOS look for these in every folder.
  if (parts.some(isHiddenName)) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
  const rel = cleanRel(parts.join('/'));
  const top = topOf(u);
  if (!rel || !top) return asOnDisk(rel);
  const [first, ...rest] = rel.split('/');
  const real = top.get(first) ?? top.get(first.normalize('NFC'));
  if (real === undefined) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
  return asOnDisk([real, ...rest].join('/'));
}
const addressOf = (req: FastifyRequest) => req.url.split('?')[0].slice(PREFIX.length);
function destinationOf(req: FastifyRequest, u: User): string {
  let p = '';
  try {
    p = new URL(String(req.headers.destination ?? ''), 'http://x').pathname;
  } catch {
    // below
  }
  if (!p.startsWith(`${PREFIX}/`)) throw new PathError(400, '옮길 곳이 올바르지 않아요.');
  return relOf(u, p.slice(PREFIX.length));
}
const parentOf = (rel: string) => rel.split('/').slice(0, -1).join('/');
const nameOf = (rel: string) => rel.split('/').pop() ?? '';
const statOf = (rel: string) => fs.statSync(absPath(rel), { throwIfNoEntry: false });

/** A new thing goes into a folder that is there, under a name that can be used. */
function assertPlace(u: User, rel: string): void {
  if (!rel) throw new PathError(403, '여기에는 넣을 수 없어요.');
  assertAccess(u, parentOf(rel));
  if (!statOf(parentOf(rel))?.isDirectory()) throw new PathError(409, '넣을 폴더가 없어요.');
  if (cleanName(nameOf(rel)) !== nameOf(rel)) throw new PathError(400, '이름에 쓸 수 없는 글자가 있어요.');
}

// ------------------------------------------------------------ locks

/**
 * Office and Explorer lock a file while it is being edited. A lock keeps everyone else on a drive from writing it until
 * it is given back or runs out; its owner is known by account (kept in memory: a restart lets go of all of them).
 */
const locks = new Map<string, { token: string; userId: number; until: number }>();
const LOCK_MS = 60 * 60_000;
function lockOn(rel: string) {
  const l = locks.get(rel);
  if (l && l.until < Date.now()) locks.delete(rel);
  return l && l.until >= Date.now() ? l : null;
}
/** Nobody else holds it, or anything inside it. */
function assertUnlocked(u: User, rel: string): void {
  for (const r of locks.keys()) {
    if (r !== rel && !r.startsWith(`${rel}/`)) continue;
    const l = lockOn(r);
    if (l && l.userId !== u.id) throw new PathError(423, '다른 사람이 쓰고 있는 파일이에요.');
  }
}

// ------------------------------------------------------------ answers

// Control characters may be in a file name on Linux, but nowhere in XML: one would make the whole list unreadable.
const x = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '_').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const xml = (reply: FastifyReply, code: number, body: string) => reply.code(code).type('application/xml; charset=utf-8').send(`<?xml version="1.0" encoding="utf-8"?>\n${body}`);
const hrefOf = (p: string, folder: boolean) => `${PREFIX}/${p.split('/').filter(Boolean).map(encodeURIComponent).join('/')}${folder && p ? '/' : ''}`;

const activeLock = (l: { token: string; until: number }, href: string) =>
  `<D:activelock><D:locktype><D:write/></D:locktype><D:lockscope><D:exclusive/></D:lockscope><D:depth>0</D:depth><D:timeout>Second-${Math.max(1, Math.round((l.until - Date.now()) / 1000))}</D:timeout><D:locktoken><D:href>${l.token}</D:href></D:locktoken><D:lockroot><D:href>${x(href)}</D:href></D:lockroot></D:activelock>`;

function answerFor(e: Entry, at: string, room: number | null): string {
  const folder = e.kind === 'folder';
  const href = hrefOf(at, folder);
  const l = folder ? null : lockOn(e.path);
  return `<D:response><D:href>${x(href)}</D:href><D:propstat><D:prop><D:displayname>${x(nameOf(at) || config.siteName)}</D:displayname>${
    folder
      ? `<D:resourcetype><D:collection/></D:resourcetype>${room === null ? '' : `<D:quota-available-bytes>${room}</D:quota-available-bytes>`}`
      : `<D:resourcetype/><D:getcontentlength>${e.size}</D:getcontentlength><D:getcontenttype>${x(mimeOf(e.name))}</D:getcontenttype><D:getetag>${x(`W/"${e.size.toString(36)}-${Math.floor(e.mtime).toString(36)}"`)}</D:getetag>`
  }<D:getlastmodified>${new Date(e.mtime).toUTCString()}</D:getlastmodified><D:creationdate>${new Date(e.mtime).toISOString()}</D:creationdate><D:supportedlock><D:lockentry><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockentry></D:supportedlock><D:lockdiscovery>${l ? activeLock(l, href) : ''}</D:lockdiscovery></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`;
}

async function smallBody(req: FastifyRequest): Promise<string> {
  let size = 0;
  const parts: Buffer[] = [];
  for await (const b of req.raw) {
    size += (b as Buffer).length;
    if (size > 64 * 1024) throw new PathError(413, '보낸 데이터가 너무 커요.');
    parts.push(b as Buffer);
  }
  return Buffer.concat(parts).toString('utf8');
}

// ------------------------------------------------------------ doing it

/** Puts a finished file in its place: the same rules as an upload, and what was there goes to the trash. */
function putInPlace(req: FastifyRequest, u: User, tmp: string, rel: string, action: 'upload' | 'copy', detail?: string): boolean {
  const size = fs.statSync(tmp).size;
  const was = assertWritable(u, rel, size);
  const target = absPath(rel);
  // An empty file is only a place being held (Windows makes one before it sends the contents): nothing to keep.
  if (was?.size) trashItems([rel], u.id, undefined, true);
  fs.renameSync(tmp, target);
  if (!was) newAt(rel);
  setOwner(rel, u.id, size);
  addFolderSize(rel, size);
  invalidateUsage();
  // Windows' empty first file isn't worth a line of its own: the real one follows.
  const holding = !size && /^Microsoft-WebDAV/i.test(String(req.headers['user-agent']));
  if (!holding) audit(req, action, { path: rel, bytes: size, detail: [detail ?? '드라이브', was?.size ? '덮어쓰기 (전의 것은 휴지통에)' : ''].filter(Boolean).join(' · ') });
  return !was;
}
/** May this much be written there? What is there now, if anything. */
function assertWritable(u: User, rel: string, size: number): fs.Stats | undefined {
  assertPlace(u, rel);
  const was = statOf(rel);
  if (was && !was.isFile()) throw new PathError(405, '폴더에는 쓸 수 없어요.');
  if (was) assertReplace(u, rel);
  else assertCan(u, parentOf(rel), 'upload');
  assertUnlocked(u, rel);
  if (size > config.maxUploadSize) throw new PathError(413, '파일이 너무 커요.');
  assertUploadAllowed(u, parentOf(rel), size);
  assertDiskRoom(size);
  return was;
}

async function put(req: FastifyRequest, reply: FastifyReply, u: User): Promise<FastifyReply> {
  // Refused before everything arrived: the rest is still on its way, so this connection ends here.
  reply.header('connection', 'close');
  if (req.headers['content-range']) throw new PathError(400, '파일의 일부만 쓸 수는 없어요.');
  const rel = relOf(u, addressOf(req));
  const length = Number(req.headers['content-length'] ?? req.headers['x-expected-entity-length'] ?? 0) || 0;
  const was = assertWritable(u, rel, length);
  if (was && req.headers['if-none-match'] === '*') throw new PathError(412, '이미 있는 파일이에요.');
  const tmp = path.join(TEMP, `dav-${randomId(16)}`);
  let seen = 0;
  const guard = new Transform({
    transform(b: Buffer, _e, cb) {
      seen += b.length;
      cb(seen > config.maxUploadSize ? new PathError(413, '파일이 너무 커요.') : null, b);
    },
  });
  try {
    await pipeline(through(req.raw as Readable, memberThrottle(u, 'up')), guard, fs.createWriteStream(tmp, { flags: 'wx', highWaterMark: 1024 * 1024 }));
    if (req.headers['content-length'] !== undefined && seen !== Number(req.headers['content-length'])) throw new PathError(400, '파일이 다 오지 않았어요.');
    const isNew = putInPlace(req, users.byId(u.id) ?? u, tmp, rel, 'upload');
    reply.removeHeader('connection');
    return reply.code(isNew ? 201 : 204).send();
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

async function copy(req: FastifyRequest, reply: FastifyReply, u: User): Promise<FastifyReply> {
  const from = relOf(u, addressOf(req));
  const to = destinationOf(req, u);
  assertCan(u, from, 'download');
  const st = statOf(from);
  if (!st) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
  if (!st.isFile()) throw new PathError(403, '드라이브에서는 폴더를 통째로 복사할 수 없어요. 사이트에서 복사해 주세요.');
  if (from === to) throw new PathError(403, '같은 자리예요.');
  if (assertWritable(u, to, st.size) && req.headers.overwrite === 'F') throw new PathError(412, '이미 있는 파일이에요.');
  const tmp = path.join(TEMP, `dav-${randomId(16)}`);
  try {
    await fs.promises.copyFile(absPath(from), tmp, fs.constants.COPYFILE_FICLONE);
    await fs.promises.utimes(tmp, st.atime, st.mtime).catch(() => {});
    return reply.code(putInPlace(req, u, tmp, to, 'copy', `원본: /${from}`) ? 201 : 204).send();
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function move(req: FastifyRequest, reply: FastifyReply, u: User): FastifyReply {
  const from = relOf(u, addressOf(req));
  const to = destinationOf(req, u);
  if (!from) throw new PathError(403, '최상위는 옮길 수 없어요.');
  assertAccess(u, from);
  const a = statOf(from);
  if (!a) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
  if (from === to) return reply.code(204).send();
  assertPlace(u, to);
  assertUnlocked(u, from);
  assertUnlocked(u, to);
  const sameFolder = parentOf(from) === parentOf(to);
  if (nameOf(from) !== nameOf(to)) assertChange(u, from, 'rename');
  if (!sameFolder) moveItems(req, u, [from], parentOf(to), true);
  const b = statOf(to);
  // (The very same item under both names: only the letter case changes, on a disk that ignores it.)
  const there = !!b && !(b.ino === a.ino && b.dev === a.dev);
  if (there) {
    if (req.headers.overwrite === 'F') throw new PathError(412, '같은 이름이 이미 있어요.');
    if (b.isDirectory()) throw new PathError(412, '같은 이름의 폴더가 이미 있어요.');
    assertReplace(u, to);
    if (b.size) trashItems([to], u.id, undefined, true);
    else fs.rmSync(absPath(to));
    // Links to the file being replaced stay with its name (set aside while the new one moves in, which clears old ones).
    db.prepare("UPDATE shares SET trash_id = 'moving' WHERE path = ? AND trash_id IS NULL").run(to);
  }
  try {
    const at = sameFolder ? from : moveItems(req, u, [from], parentOf(to))[0];
    if (nameOf(at) !== nameOf(to)) doRename(req, at, nameOf(to));
  } finally {
    if (there) db.prepare("UPDATE shares SET trash_id = NULL WHERE path = ? AND trash_id = 'moving'").run(to);
  }
  locks.delete(from);
  return reply.code(there ? 204 : 201).send();
}

async function lock(req: FastifyRequest, reply: FastifyReply, u: User): Promise<FastifyReply> {
  const rel = relOf(u, addressOf(req));
  const body = await smallBody(req);
  assertPlace(u, rel);
  // Who couldn't save it anyway gets no lock: Office then opens it to read only.
  const st = statOf(rel);
  if (st?.isFile()) assertReplace(u, rel);
  else assertCan(u, st ? rel : parentOf(rel), 'upload');
  assertUnlocked(u, rel);
  let l = lockOn(rel);
  if (!l && !body) throw new PathError(412, '잠금이 이미 풀렸어요.');
  if (!l && locks.size >= 5000) {
    for (const r of [...locks.keys()]) lockOn(r);
    if (locks.size >= 5000) throw new PathError(503, '잠긴 파일이 너무 많아요.');
  }
  const asked = Number(/Second-(\d+)/i.exec(String(req.headers.timeout ?? ''))?.[1]) * 1000 || LOCK_MS;
  l = { token: l?.token ?? `opaquelocktoken:${crypto.randomUUID()}`, userId: u.id, until: Date.now() + Math.min(asked, LOCK_MS) };
  locks.set(rel, l);
  reply.header('lock-token', `<${l.token}>`);
  return xml(reply, 200, `<D:prop xmlns:D="DAV:"><D:lockdiscovery>${activeLock(l, req.url)}</D:lockdiscovery></D:prop>`);
}

/** Programs set dates and marks after writing a file. The date is kept; the rest is only nodded at. */
async function propPatch(req: FastifyRequest, reply: FastifyReply, u: User): Promise<FastifyReply> {
  const rel = relOf(u, addressOf(req));
  const body = await smallBody(req);
  assertAccess(u, rel);
  const st = statOf(rel);
  if (!st) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
  const date = Date.parse(/<(?:\w+:)?(?:Win32LastModifiedTime|getlastmodified)[^>]*>([^<]+)</i.exec(body)?.[1] ?? '');
  if (st.isFile() && date > 0) {
    assertReplace(u, rel);
    assertUnlocked(u, rel);
    fs.utimesSync(absPath(rel), new Date(date), new Date(date));
  }
  // Each property asked about, back by its own name.
  const inner = [...body.matchAll(/<(?:\w+:)?prop\b[^>]*>([\s\S]*?)<\/(?:\w+:)?prop>/gi)].map((m) => m[1]).join('');
  const spaces = [...new Set([...body.matchAll(/xmlns:(\w+)="([^"<>]*)"/g)].map((m) => `xmlns:${m[1]}="${m[2]}"`))].filter((s) => !s.startsWith('xmlns:D=')).join(' ');
  const known = new Set(['D', ...[...spaces.matchAll(/xmlns:(\w+)=/g)].map((m) => m[1])]);
  const names = [...inner.matchAll(/<(\w+):([\w.-]+)[^>]*?>/g)].filter((m) => known.has(m[1])).map((m) => `<${m[1]}:${m[2]}/>`);
  return xml(reply, 207, `<D:multistatus xmlns:D="DAV:" ${spaces}><D:response><D:href>${x(req.url.split('?')[0])}</D:href><D:propstat><D:prop>${names.join('')}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>`);
}

function propFind(req: FastifyRequest, reply: FastifyReply, u: User): FastifyReply {
  const depth = String(req.headers.depth ?? 'infinity');
  if (depth !== '0' && depth !== '1') return xml(reply, 403, '<D:error xmlns:D="DAV:"><D:propfind-finite-depth/></D:error>');
  const rel = relOf(u, addressOf(req));
  const top = topOf(u);
  // The address as asked for, so what comes back is found under it.
  const at = decodeURIComponent(addressOf(req)).split('/').filter(Boolean).join('/');
  const disk = fs.statfsSync(config.filesRoot);
  const room = disk.bavail * disk.bsize;
  assertAccess(u, rel);
  const here = rel ? statEntry(rel, nameOf(rel)) : ({ name: '', path: '', kind: 'folder', size: 0, mtime: fs.statSync(config.filesRoot).mtimeMs } satisfies Entry);
  if (!here) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
  const out = [answerFor(here, at, room)];
  if (depth === '1' && here.kind === 'folder') {
    if (!rel && top) for (const [name, real] of top) out.push(...[statEntry(real, name)].filter((e) => e !== null).map((e) => answerFor(e, name, null)));
    else {
      const list = listDir(u, rel);
      const boxes = !rel ? statEntry(CONTAINER_DIR, CONTAINER_DIR) : null;
      for (const e of boxes ? [...list, boxes] : list) out.push(answerFor(e, at ? `${at}/${e.name}` : e.name, null));
    }
  }
  return xml(reply, 207, `<D:multistatus xmlns:D="DAV:">${out.join('\n')}</D:multistatus>`);
}

function get(req: FastifyRequest, reply: FastifyReply, u: User): FastifyReply {
  const rel = relOf(u, addressOf(req));
  assertAccess(u, rel);
  const st = statOf(rel);
  if (!st) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
  if (st.isDirectory()) return reply.type('text/plain; charset=utf-8').send('드라이브로 연결할 때 쓰는 주소예요. 파일을 보려면 사이트로 들어와 주세요.\n');
  // Whatever a program reads here it has on its own disk: the same right as downloading.
  assertCan(u, rel, 'download');
  return sendFile(req, reply, absPath(rel), {
    download: true,
    throttle: memberThrottle(u, 'down'),
    beforeSend: (bytes) => assertDownloadAllowed(u, bytes),
    onSent: (bytes, start) => {
      if (start === 0 && !sameOpening(req, rel)) audit(req, 'download', { path: rel, bytes, detail: '드라이브' });
      else audit(req, 'download-part', { path: rel, bytes });
    },
  });
}

export async function webdavRoutes(app: FastifyInstance): Promise<void> {
  // Contents of any type arrive as they are, read by whoever needs them.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', (_req, _payload, done) => done(null, undefined));
  for (const m of EXTRA) if (!app.supportedMethods.includes(m)) app.addHttpMethod(m, { hasBody: true });
  app.addHook('onRequest', signIn);

  const handler = async (req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const u = currentUser(req)!;
    ensureContainer(u);
    switch (req.method) {
      case 'GET':
      case 'HEAD':
        return get(req, reply, u);
      case 'PROPFIND':
        return propFind(req, reply, u);
      case 'PUT':
        return put(req, reply, u);
      case 'MKCOL': {
        const rel = relOf(u, addressOf(req));
        assertPlace(u, rel);
        if (statOf(rel)) throw new PathError(405, '같은 이름이 이미 있어요.');
        makeFolder(req, u, parentOf(rel), nameOf(rel));
        return reply.code(201).send();
      }
      case 'DELETE': {
        const rel = relOf(u, addressOf(req));
        if (!rel) throw new PathError(403, '최상위는 지울 수 없어요.');
        assertAccess(u, rel);
        if (!statOf(rel)) throw new PathError(404, '파일이나 폴더를 찾을 수 없어요.');
        assertUnlocked(u, rel);
        trashFor(req, u, [rel]);
        for (const r of [...locks.keys()]) if (r === rel || r.startsWith(`${rel}/`)) locks.delete(r);
        return reply.code(204).send();
      }
      case 'COPY':
        return copy(req, reply, u);
      case 'MOVE':
        return move(req, reply, u);
      case 'LOCK':
        return lock(req, reply, u);
      case 'UNLOCK': {
        const rel = relOf(u, addressOf(req));
        const l = lockOn(rel);
        if (l && l.userId === u.id && String(req.headers['lock-token'] ?? '').includes(l.token)) locks.delete(rel);
        return reply.code(204).send();
      }
      default:
        return propPatch(req, reply, u);
    }
  };
  for (const url of [PREFIX, `${PREFIX}/*`]) app.route({ method: ['OPTIONS', 'GET', 'HEAD', 'PUT', 'DELETE', ...EXTRA], url, handler });
}
