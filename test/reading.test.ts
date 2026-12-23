// What the full reading of 2026-12-23 found (3.36.2): each of these was wrong before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { Client, enc, startServer, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('reading', 4400);
  for (const d of ['사진', '받기', '잠김']) fs.mkdirSync(path.join(s.files, d), { recursive: true });
});
after(() => s.stop());
const at = (...p: string[]) => path.join(s.files, ...p);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asks for the photos until the server is done looking. */
async function photos(): Promise<{ path: string; taken: number }[]> {
  for (let i = 0; i < 60; i++) {
    const r = (await s.admin.req('GET', '/api/photos')).json;
    if (!r.indexing) return r.photos;
    await wait(200);
  }
  throw new Error('still indexing');
}

test('사진: a date that was not read before the server stopped is read the next time', async () => {
  const jpg = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#888' } }).withExif({ IFD2: { DateTimeOriginal: '2015:05:05 12:00:00' } }).jpeg().toBuffer();
  fs.writeFileSync(at('사진', 'a.jpg'), jpg);
  fs.writeFileSync(at('사진', 'b.jpg'), jpg);
  const year = async () => (await photos()).map((p) => new Date(p.taken).getFullYear());
  assert.deepEqual(await year(), [2015, 2015]);
  await s.restart(() => {
    // As an older version, or a stop halfway, leaves it.
    const db = new DatabaseSync(path.join(s.tmp, 'db', 'aurora.db'));
    db.exec(`UPDATE media_index SET taken = ${Date.UTC(2026, 0, 5)}, read = 0`);
    db.close();
  });
  assert.deepEqual(await year(), [2015, 2015]);
});

test('사진: deleted on the NAS while some folder cannot be read: gone from the list; what is in the closed folder stays', async (t) => {
  if (process.platform === 'win32' || process.getuid?.() === 0) return t.skip('needs folders that cannot be read');
  fs.copyFileSync(at('사진', 'a.jpg'), at('잠김', 'c.jpg'));
  await s.restart();
  assert.equal((await photos()).length, 3);
  fs.chmodSync(at('잠김'), 0);
  fs.rmSync(at('사진', 'b.jpg'));
  await s.restart();
  assert.deepEqual((await photos()).map((p) => p.path).sort(), ['사진/a.jpg', '잠김/c.jpg']);
  fs.chmodSync(at('잠김'), 0o755);
});

test('a backup that fails does not keep the trash from being emptied', async () => {
  for (const n of ['1.txt', '2.txt']) await s.admin.put('받기', n, 'x');
  await s.admin.req('POST', '/api/fs/delete', { paths: ['받기/1.txt', '받기/2.txt'] });
  const backups = path.join(s.tmp, 'db', 'backups');
  await s.restart(() => {
    const db = new DatabaseSync(path.join(s.tmp, 'db', 'aurora.db'));
    db.exec('UPDATE trash SET deleted_at = 1');
    db.close();
    fs.rmSync(backups, { recursive: true, force: true });
    fs.writeFileSync(backups, 'not a folder');
  });
  assert.equal((await s.admin.req('GET', '/api/trash')).json.items.length, 0);
  await s.restart(() => fs.rmSync(backups));
  assert.equal(fs.readdirSync(backups).length, 1);
});

test('signing up: closed says nothing about who has an account; open, only a few times', async () => {
  await s.member('mailer1', [], { email: 'known@example.com' });
  const v = new Client(s.base, '198.51.100.31');
  const ask = async (email: string, username = 'probe1') => (await v.req('POST', '/api/auth/signup', { agree: true, username, name: 'x', password: 'probe-pass', email })).status;
  await s.admin.req('PATCH', '/api/admin/settings', { signupOpen: false });
  assert.deepEqual([await ask('known@example.com'), await ask('nobody@example.com'), await ask('nobody@example.com', 'mailer1')], [403, 403, 403]);
  await s.admin.req('PATCH', '/api/admin/settings', { signupOpen: true });
  const got: number[] = [];
  for (let i = 0; i < 16; i++) got.push(await ask('known@example.com'));
  assert.deepEqual([got[0], got[14], got[15]], [409, 409, 429]);
});

test('받기 링크: a dropped folder keeps its folders; names that lead out are refused', async () => {
  const id = (await s.admin.req('POST', '/api/shares', { path: '받기', receive: true })).json.share.id as string;
  const v = new Client(s.base, '198.51.100.32');
  const send = (sub: unknown, from?: string) => v.req('POST', `/api/r/${id}/uploads`, { name: 'a.txt', size: 0, sub, from });
  assert.equal((await send(['여행', '첫날'], '친구')).status, 201);
  assert.ok(fs.existsSync(at('받기', '친구', '여행', '첫날', 'a.txt')));
  for (const bad of [['..'], ['../..'], ['a/b'], [5]]) assert.equal((await send(bad)).status, 400, JSON.stringify(bad));
});

test('a finished link: a pressed download button goes back to its page, a program still gets the code', async () => {
  await s.admin.put('받기', '한번.txt', 'x');
  const id = (await s.admin.req('POST', '/api/shares', { path: '받기/한번.txt', maxDownloads: 1 })).json.share.id as string;
  const url = `${s.base}/api/s/${id}/file?dl=1`;
  assert.equal((await fetch(url)).status, 200);
  const button = await fetch(url, { headers: { accept: 'text/html,*/*' }, redirect: 'manual' });
  assert.deepEqual([button.status, button.headers.get('location')], [302, `/s/${id}`]);
  assert.equal((await fetch(url)).status, 404);
});

test('a download in pieces counts once, with all of its bytes; the thumbnails are counted too', async () => {
  fs.writeFileSync(at('받기', 'big.bin'), Buffer.alloc(1000));
  const share = (await s.admin.req('POST', '/api/shares', { path: '받기/big.bin' })).json.share.id as string;
  const now = async () => {
    const st = (await s.admin.req('GET', '/api/admin/stats')).json;
    const sys = (await s.admin.req('GET', '/api/admin/system')).json;
    assert.equal(typeof sys.thumbs.files, 'number');
    const today = sys.week.at(-1);
    assert.deepEqual([today.downloads, today.downBytes], [st.downloadsToday, st.bytesToday]);
    return [st.downloadsToday, st.bytesToday] as [number, number];
  };
  const [n, b] = await now();
  for (const url of [`/api/fs/file?dl=1&path=${enc('받기/big.bin')}`, `/api/s/${share}/file?dl=1`])
    for (const range of ['bytes=0-399', 'bytes=400-']) await (await s.admin.get(url, { range })).arrayBuffer();
  assert.deepEqual(await now(), [n + 2, b + 2000]);
  const log = (await s.admin.req('GET', '/api/admin/activity?limit=50')).json.activity as { action: string }[];
  assert.ok(!log.some((l) => l.action.endsWith('-part')));
});

test('드라이브: a control character in a file name does not break the list', async (t) => {
  if (process.platform === 'win32') return t.skip('no such names on Windows');
  fs.writeFileSync(at('받기', 'a\x01b.txt'), 'x');
  await s.admin.req('PATCH', '/api/admin/settings', { webdav: true });
  const pw = (await s.admin.req('POST', '/api/me/app-passwords', { password: 'boss-password', name: 'x' })).json.password as string;
  const r = await fetch(`${s.base}/dav/${enc('받기')}/`, { method: 'PROPFIND', headers: { depth: '1', authorization: `Basic ${Buffer.from(`boss:${pw}`).toString('base64')}` } });
  const xml = await r.text();
  assert.ok(xml.includes('<D:displayname>a_b.txt<') && xml.includes('a%01b.txt'));
  assert.doesNotMatch(xml, /[\x00-\x08]/);
});

test('mail: a certificate that is not accepted is told as that, not as a wrong address', async () => {
  // (Loaded into this process: with a database of its own.)
  Object.assign(process.env, { DATA_DIR: path.join(s.tmp, 'mail-db'), FILES_ROOT: s.files });
  const { mailError } = await import('../server/mail.ts');
  const err = Object.assign(new Error('self-signed certificate'), { code: 'ESOCKET' });
  assert.match(mailError(err), /인증서/);
  assert.match(mailError(Object.assign(new Error('connect refused'), { code: 'ESOCKET' })), /연결하지 못했어요/);
});
