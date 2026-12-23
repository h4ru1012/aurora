// The files as a network drive (3.36.0): who gets in, what a member sees and may do, and that nothing is lost.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ALL, enc, startServer, type Client, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('webdav', 4100);
  fs.mkdirSync(path.join(s.files, '깊은', '사진'), { recursive: true });
  fs.mkdirSync(path.join(s.files, '비밀'), { recursive: true });
  fs.writeFileSync(path.join(s.files, '깊은', '사진', 'a & b.txt'), 'hello');
  fs.writeFileSync(path.join(s.files, '비밀', 'x.txt'), 'secret');
});
after(() => s.stop());
const at = (...p: string[]) => path.join(s.files, ...p);
const url = (p: string) => '/dav/' + p.split('/').map(enc).join('/');

type Dav = (method: string, p: string, body?: string | Buffer | null, headers?: Record<string, string>) => Promise<{ status: number; text: string; headers: Headers }>;
function drive(user: string, password: string, ip = '192.168.0.9', proto = 'https'): Dav {
  return async (method, p, body = null, headers = {}) => {
    const res = await fetch(s.base + url(p), {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`, 'x-forwarded-for': ip, 'x-forwarded-proto': proto, ...headers },
      body: body === null ? undefined : typeof body === 'string' ? body : new Uint8Array(body),
    });
    return { status: res.status, text: await res.text(), headers: res.headers };
  };
}
async function appPassword(c: Client, password: string, name = '집'): Promise<string> {
  const r = await c.req('POST', '/api/me/app-passwords', { password, name });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.password as string;
}
const names = (xml: string) => [...xml.matchAll(/<D:href>([^<]*)<\/D:href><D:propstat>/g)].map((m) => decodeURIComponent(m[1]));

test('off until an admin turns it on; only an app password gets in', async () => {
  assert.equal((await drive('boss', 'boss-password')('PROPFIND', '', null, { depth: '0' })).status, 404);
  assert.equal((await s.admin.req('POST', '/api/me/app-passwords', { password: 'boss-password', name: 'x' })).status, 403);
  assert.equal((await s.admin.req('PATCH', '/api/admin/settings', { webdav: true })).status, 200);
  const hello = await fetch(`${s.base}/dav`, { method: 'OPTIONS' });
  assert.deepEqual([hello.status, hello.headers.get('dav')], [200, '1, 2']);
  const no = await fetch(`${s.base}/dav`, { method: 'PROPFIND' });
  assert.equal(no.status, 401);
  assert.match(no.headers.get('www-authenticate') ?? '', /^Basic /);
  // The login cookie alone is not enough, nor is the account's own password.
  assert.equal((await fetch(`${s.base}/dav`, { method: 'PROPFIND', headers: { cookie: s.admin.cookie } })).status, 401);
  assert.equal((await drive('boss', 'boss-password')('PROPFIND', '', null, { depth: '0' })).status, 401);
  assert.equal((await s.admin.req('POST', '/api/me/app-passwords', { password: 'wrong', name: 'x' })).status, 400);
  const pw = await appPassword(s.admin, 'boss-password');
  assert.equal((await drive('boss', pw)('PROPFIND', '', null, { depth: '0' })).status, 207);
  // Not in the clear from the internet.
  assert.equal((await drive('boss', pw, '203.0.113.5', 'http')('PROPFIND', '', null, { depth: '0' })).status, 403);
  assert.equal((await drive('boss', pw, '203.0.113.5')('PROPFIND', '', null, { depth: '0' })).status, 207);
  // Everything is there for an admin, containers included; internal folders are not.
  const list = names((await drive('boss', pw)('PROPFIND', '', null, { depth: '1' })).text);
  assert.ok(list.includes('/dav/깊은/') && list.includes('/dav/컨테이너/') && !list.some((n) => n.includes('.aurora')), list.join());
  assert.equal((await drive('boss', pw)('PROPFIND', '.aurora', null, { depth: '1' })).status, 404);
});

test('a drive with a deleted password that keeps trying counts as one wrong try; guessing gets blocked', async () => {
  const stale = drive('boss', 'aaaaa-aaaaa-aaaaa-aaaaa', '198.51.100.7');
  for (let i = 0; i < 12; i++) assert.equal((await stale('PROPFIND', '', null, { depth: '0' })).status, 401);
  let last = 0;
  for (let i = 0; i < 12 && last !== 403; i++) last = (await drive('boss', `guess-${i}`, '198.51.100.8')('PROPFIND', '', null, { depth: '0' })).status;
  assert.equal(last, 403);
});

test('a member sees their folders by name, and only does what they may', async () => {
  const { c, id } = await s.member('driver', [{ path: '깊은/사진', perms: ['list', 'open', 'download', 'upload', 'delete'], ownOnly: true }, { path: '비밀', perms: ['list'] }]);
  const pw = await appPassword(c, 'member-pass');
  const d = drive('driver', pw);
  assert.deepEqual(names((await d('PROPFIND', '', null, { depth: '1' })).text).sort(), ['/dav/', '/dav/비밀/', '/dav/사진/', '/dav/컨테이너/']);
  assert.deepEqual(names((await d('PROPFIND', '사진', null, { depth: '1' })).text), ['/dav/사진/', '/dav/사진/a & b.txt']);
  assert.equal((await d('GET', '사진/a & b.txt')).text, 'hello');
  assert.equal((await d('GET', '사진/a & b.txt', null, { range: 'bytes=1-2' })).text, 'el');
  assert.equal((await d('GET', '비밀/x.txt')).status, 403);
  assert.equal((await d('GET', '깊은/사진/a & b.txt')).status, 404); // the real path isn't theirs to know
  // Out of the folder, sent as it is (fetch would tidy the address up first).
  for (const p of ['/dav/../../x', '/dav/%2e%2e/%2e%2e/db/aurora.db', '/dav/%EC%82%AC%EC%A7%84/..%2f..%2f%EB%B9%84%EB%B0%80%2fx.txt', '/dav/%EC%82%AC%EC%A7%84/%5c..%5cx']) {
    const { hostname, port } = new URL(s.base);
    const got = await new Promise<{ status: number; text: string }>((ok, no) => {
      http.get({ hostname, port, path: p, headers: { authorization: `Basic ${Buffer.from(`driver:${pw}`).toString('base64')}` } }, (res) => {
        let text = '';
        res.on('data', (b) => (text += b)).on('end', () => ok({ status: res.statusCode!, text }));
      }).on('error', no);
    });
    assert.ok(got.status === 400 || got.status === 404, `${p}: ${got.status}`);
    assert.ok(!got.text.includes('secret'));
  }
  assert.equal((await d('PUT', '비밀/new.txt', 'x')).status, 403);
  assert.equal((await d('PUT', 'top.txt', 'x')).status, 404);
  assert.equal((await d('PUT', '사진/a & b.txt', 'mine now')).status, 403); // someone else's
  assert.equal((await d('DELETE', '사진/a & b.txt')).status, 403);
  assert.equal((await d('DELETE', '사진')).status, 403);
  assert.equal((await d('MKCOL', '사진/새폴더')).status, 403);
  assert.equal((await d('PUT', '사진/내것.txt', 'one')).status, 201);
  assert.equal((await d('PUT', '사진/내것.txt', 'two')).status, 204);
  assert.equal(fs.readFileSync(at('깊은', '사진', '내것.txt'), 'utf8'), 'two');
  assert.equal((await d('DELETE', '사진/내것.txt')).status, 204);
  const trash = (await c.req('GET', '/api/trash')).json.items as { name: string }[];
  assert.deepEqual(trash.map((t) => t.name), ['내것.txt', '내것.txt']); // the old contents and the file
  // Over the container's size: refused.
  assert.equal((await s.admin.req('PATCH', `/api/admin/users/${id}`, { containerQuotaGB: 0.001 })).status, 200);
  assert.equal((await d('PUT', '컨테이너/big.bin', Buffer.alloc(1_200_000))).status, 507);
  assert.ok(!fs.existsSync(at('컨테이너', 'driver', 'big.bin')));
  // A new password ends the app passwords; so does suspending the account.
  assert.equal((await d('PROPFIND', '', null, { depth: '0' })).status, 207);
  assert.equal((await c.req('POST', '/api/me/password', { current: 'member-pass', next: 'member-pass-2' })).status, 200);
  assert.equal((await d('PROPFIND', '', null, { depth: '0' })).status, 401);
  const again = drive('driver', await appPassword(c, 'member-pass-2'));
  assert.equal((await s.admin.req('PATCH', `/api/admin/users/${id}`, { status: 'disabled' })).status, 200);
  assert.equal((await again('PROPFIND', '', null, { depth: '0' })).status, 403);
});

test('folders, copying, moving, replacing; links stay with a replaced file', async () => {
  const d = drive('boss', await appPassword(s.admin, 'boss-password', '작업'));
  const to = (p: string) => ({ destination: `https://nas.example.com${url(p)}` });
  assert.equal((await d('MKCOL', '작업')).status, 201);
  assert.equal((await d('MKCOL', '작업')).status, 405);
  assert.equal((await d('PUT', '없음/a.txt', 'x')).status, 409);
  assert.equal((await d('PUT', '작업/문서.txt', 'old')).status, 201);
  const link = (await s.admin.req('POST', '/api/shares', { path: '작업/문서.txt' })).json;
  const id = (link.share ?? link).id as string;
  assert.equal((await d('COPY', '작업/문서.txt', null, to('작업/사본.txt'))).status, 201);
  // As an editor saves: a new file moved over the old one.
  assert.equal((await d('PUT', '작업/~tmp', 'new')).status, 201);
  assert.equal((await d('MOVE', '작업/~tmp', null, { ...to('작업/문서.txt'), overwrite: 'F' })).status, 412);
  assert.equal((await d('MOVE', '작업/~tmp', null, to('작업/문서.txt'))).status, 204);
  assert.equal(fs.readFileSync(at('작업', '문서.txt'), 'utf8'), 'new');
  assert.deepEqual(fs.readdirSync(at('작업')).sort(), ['문서.txt', '사본.txt']);
  assert.equal((await fetch(`${s.base}/api/s/${id}`)).status, 200);
  assert.equal((await d('MKCOL', '작업/안')).status, 201);
  assert.equal((await d('MOVE', '작업/사본.txt', null, to('작업/안/딴이름.txt'))).status, 201);
  assert.equal(fs.readFileSync(at('작업', '안', '딴이름.txt'), 'utf8'), 'old');
  assert.equal((await d('MOVE', '작업/문서.txt', null, to('작업/안'))).status, 412); // never in place of a folder
  // Names as macOS sends them (in pieces) reach the same file.
  assert.equal((await d('GET', '작업/문서.txt'.normalize('NFD'))).text, 'new');
  // The date set afterwards is kept.
  const set = await d('PROPPATCH', '작업/문서.txt', '<?xml version="1.0"?><D:propertyupdate xmlns:D="DAV:" xmlns:Z="urn:schemas-microsoft-com:"><D:set><D:prop><Z:Win32LastModifiedTime>Tue, 01 Dec 2020 00:00:00 GMT</Z:Win32LastModifiedTime></D:prop></D:set></D:propertyupdate>');
  assert.equal(set.status, 207);
  assert.match(set.text, /<Z:Win32LastModifiedTime\/>/);
  assert.equal(fs.statSync(at('작업', '문서.txt')).mtimeMs, Date.UTC(2020, 11, 1));
});

test('a locked file is not written by someone else', async () => {
  const { c } = await s.member('writer', [{ path: '작업', perms: ALL }]);
  const mine = drive('boss', await appPassword(s.admin, 'boss-password', '잠금'));
  const other = drive('writer', await appPassword(c, 'member-pass'));
  const lock = '<D:lockinfo xmlns:D="DAV:"><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockinfo>';
  const r = await mine('LOCK', '작업/문서.txt', lock);
  assert.equal(r.status, 200);
  const token = r.headers.get('lock-token')!;
  assert.match(token, /^<opaquelocktoken:/);
  assert.equal((await other('LOCK', '작업/문서.txt', lock)).status, 423);
  assert.equal((await other('PUT', '작업/문서.txt', 'mine')).status, 423);
  assert.equal((await other('DELETE', '작업')).status, 423); // nor the folder it is in
  assert.equal((await mine('PUT', '작업/문서.txt', 'saved')).status, 204);
  assert.equal((await mine('UNLOCK', '작업/문서.txt', null, { 'lock-token': token })).status, 204);
  assert.equal((await other('PUT', '작업/문서.txt', 'mine')).status, 204);
});

test('an upload that breaks off leaves nothing behind', async () => {
  const pw = await appPassword(s.admin, 'boss-password', '끊김');
  await new Promise<void>((done) => {
    const q = http.request(s.base + url('작업/반.bin'), { method: 'PUT', headers: { authorization: `Basic ${Buffer.from(`boss:${pw}`).toString('base64')}`, 'content-length': 1_000_000 } });
    q.on('error', () => done());
    q.write(Buffer.alloc(200_000));
    setTimeout(() => (q.destroy(), done()), 400);
  });
  await new Promise((r) => setTimeout(r, 600));
  assert.ok(!fs.existsSync(at('작업', '반.bin')));
  assert.deepEqual(fs.readdirSync(at('.aurora', 'uploads')), []);
});

/** Sends everything before it looks at the answer, as many programs do. */
function sendAllFirst(address: string, headers: Record<string, string>, body: Buffer): Promise<string> {
  const { hostname, port } = new URL(s.base);
  return new Promise((ok, no) => {
    const c = net.connect(Number(port), hostname);
    let text = '';
    c.pause();
    c.on('error', no);
    c.write(`PUT ${address} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nContent-Length: ${body.length}\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
    c.write(body, () => {
      c.on('data', (b) => {
        text += b;
        if (text.includes('\r\n\r\n')) c.destroy();
      });
      c.on('close', () => ok(text.split('\r\n')[0]));
      c.resume();
    });
  });
}
test('a refused upload hears why, even when it sends everything first', async () => {
  const { c, id } = await s.member('filler', []);
  const auth = { authorization: `Basic ${Buffer.from(`filler:${await appPassword(c, 'member-pass')}`).toString('base64')}` };
  assert.equal((await s.admin.req('PATCH', `/api/admin/users/${id}`, { containerQuotaGB: 0.001 })).status, 200);
  const big = Buffer.alloc(12_000_000);
  for (let i = 0; i < 5; i++) assert.match(await sendAllFirst(url('컨테이너/big.bin'), auth, big), /^HTTP\/1\.1 507 /);
  // Refused halfway: more arrives in a piece than there should be.
  const up = await s.admin.req('POST', '/api/uploads', { dir: '깊은', name: '조각.bin', size: 100 });
  assert.equal(up.status, 201);
  assert.match(await sendAllFirst(`/api/uploads/${up.json.id}?offset=0`, { cookie: s.admin.cookie, origin: s.base, 'content-type': 'application/octet-stream' }, big), /^HTTP\/1\.1 503 /);
});
