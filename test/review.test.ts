// What the third full reading of the code found (3.29.3): each of these was wrong before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { codeAt } from '../server/totp.ts';
import { ALL, Client, enc, root, startServer, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('review', 3500);
  fs.mkdirSync(path.join(s.files, '문서'), { recursive: true });
});
after(() => s.stop());
const at = (...p: string[]) => path.join(s.files, ...p);

test('a folder holding something hidden from a member is not theirs to move or delete', async () => {
  fs.mkdirSync(at('사진', '여행', '숨김'), { recursive: true });
  fs.writeFileSync(at('사진', '여행', '숨김', '비밀.txt'), 'TOP');
  fs.mkdirSync(at('사진', '보통'));
  const { c } = await s.member('mover1', [{ path: '사진', perms: ALL }, { path: '사진/여행/숨김', perms: [] }]);
  assert.equal((await c.req('POST', '/api/fs/move', { paths: ['사진/여행'], to: '컨테이너/mover1' })).status, 403);
  assert.equal((await c.req('POST', '/api/fs/delete', { paths: ['사진/여행'] })).status, 403);
  assert.ok(fs.existsSync(at('사진', '여행', '숨김', '비밀.txt')));
  assert.equal((await c.req('POST', '/api/fs/move', { paths: ['사진/보통'], to: '컨테이너/mover1' })).status, 200);
});

test("an admin's own password and 2단계 인증 need the present password; so does changing a confirmed e-mail", async () => {
  const id = (await s.admin.req('GET', '/api/me')).json.user.id;
  const st = (await s.admin.req('POST', '/api/me/2fa/start', { password: 'boss-password' })).json;
  await s.admin.req('POST', '/api/me/2fa/enable', { code: codeAt(st.secret, Math.floor(Date.now() / 30_000)) });
  assert.equal((await s.admin.req('DELETE', `/api/admin/users/${id}/2fa`)).status, 400);
  assert.ok((await s.admin.req('GET', '/api/me')).json.user.twoFactorAt);
  assert.equal((await s.admin.req('PATCH', `/api/admin/users/${id}`, { password: 'other-password' })).status, 400);
  assert.equal((await s.admin.req('POST', '/api/me/2fa/disable', { password: 'boss-password' })).status, 200);
});

test('a link sleeps while its file is in the trash, comes back with it, and never opens a new file of the same name', async () => {
  const open = async (id: string) => (await new Client(s.base).get(`/api/s/${id}/file`)).status;
  const share = async (p: string) => (await s.admin.req('POST', '/api/shares', { path: p })).json.share.id as string;
  const bin = async (p: string) => (await s.admin.req('GET', '/api/trash')).json.items.find((t: { originalPath: string }) => t.originalPath === p).id as string;
  await s.admin.put('문서', '보고서.txt', 'OLD');
  const id = await share('문서/보고서.txt');
  await s.admin.req('POST', '/api/fs/delete', { paths: ['문서/보고서.txt'] });
  assert.equal(await open(id), 404);
  assert.equal((await s.admin.req('GET', '/api/shares')).json.shares.find((x: { id: string }) => x.id === id).trashed, true);
  await s.admin.put('문서', '보고서.txt', 'NEW');
  assert.equal(await open(id), 404);
  // Put back under another name, because the old one is taken: the link opens the old file.
  const back = await s.admin.req('POST', '/api/trash/restore', { ids: [await bin('문서/보고서.txt')] });
  assert.deepEqual(back.json.paths, ['문서/보고서 (1).txt']);
  assert.equal(await (await new Client(s.base).get(`/api/s/${id}/file`)).text(), 'OLD');
  // A link into a folder that is deleted and put back.
  await s.admin.req('POST', '/api/fs/mkdir', { path: '문서', name: '안😀쪽' });
  await s.admin.put('문서/안😀쪽', 'a.txt', 'a');
  const inner = await share('문서/안😀쪽/a.txt');
  await s.admin.req('POST', '/api/fs/delete', { paths: ['문서/안😀쪽'] });
  assert.equal(await open(inner), 404);
  await s.admin.req('POST', '/api/trash/restore', { ids: [await bin('문서/안😀쪽')] });
  assert.equal(await open(inner), 200);
  // Emptied from the trash: gone for good.
  await s.admin.req('POST', '/api/fs/delete', { paths: ['문서/보고서 (1).txt'] });
  await s.admin.req('POST', '/api/trash/purge', { all: true });
  assert.ok(!(await s.admin.req('GET', '/api/shares')).json.shares.some((x: { id: string }) => x.id === id));
  // Deleted on the NAS itself, then a new file of that name.
  const gone = await share('문서/보고서.txt');
  fs.rmSync(at('문서', '보고서.txt'));
  await s.admin.put('문서', '보고서.txt', 'PRIVATE');
  assert.equal(await open(gone), 404);
});

test('a folder deleted for good takes its permissions along; names that differ only in case are two folders', async () => {
  await s.admin.req('POST', '/api/fs/mkdir', { path: '', name: '한때' });
  const { c } = await s.member('later1', [{ path: '한때', perms: ['list', 'open'] }]);
  await s.admin.req('POST', '/api/fs/delete', { paths: ['한때'] });
  await s.admin.req('POST', '/api/trash/purge', { all: true });
  await s.admin.req('POST', '/api/fs/mkdir', { path: '', name: '한때' });
  assert.equal((await c.req('GET', `/api/fs/list?path=${enc('한때')}`)).status, 404);
  if (process.platform === 'win32' || process.platform === 'darwin') return;
  await s.admin.req('POST', '/api/fs/mkdir', { path: '', name: 'photos' });
  await s.admin.req('POST', '/api/fs/mkdir', { path: '', name: 'Photos' });
  await s.admin.put('photos', 'a.txt', 'a');
  const id = (await s.admin.req('POST', '/api/shares', { path: 'photos/a.txt' })).json.share.id;
  await s.admin.req('POST', '/api/fs/rename', { path: 'Photos', name: 'Other' });
  assert.equal((await new Client(s.base).get(`/api/s/${id}/file`)).status, 200);
});

test('a one-time link: a download that broke off may go on, nobody else gets one; a used link is not "active"', async () => {
  await s.admin.put('문서', '한번.bin', 'abcdef');
  const active = async () => (await s.admin.req('GET', '/api/admin/stats')).json.activeShares as number;
  const n = await active();
  const id = (await s.admin.req('POST', '/api/shares', { path: '문서/한번.bin', maxDownloads: 1 })).json.share.id;
  assert.equal(await active(), n + 1);
  const me = new Client(s.base, '198.51.100.7');
  const url = `/api/s/${id}/file?dl=1`;
  assert.equal(await (await me.get(url, { range: 'bytes=0-1' })).text(), 'ab');
  assert.equal(await (await me.get(url, { range: 'bytes=2-' })).text(), 'cdef');
  assert.equal((await me.get(url)).status, 404);
  assert.equal((await new Client(s.base, '198.51.100.8').get(url, { range: 'bytes=2-' })).status, 404);
  assert.equal(await active(), n);
});

test('a group change with one wrong value changes nothing', async () => {
  const g = (await s.admin.req('POST', '/api/admin/groups', { name: '원래' })).json.group;
  assert.equal((await s.admin.req('PATCH', `/api/admin/groups/${g.id}`, { name: '바뀜', folders: 'x' })).status, 400);
  assert.equal((await s.admin.req('GET', '/api/admin/groups')).json.groups[0].name, '원래');
});

test('names from other systems are made to fit; files deleted on the NAS stop counting toward the quota', async () => {
  const up = await s.admin.put('문서', '화면 12:30 "a"?.png', 'x');
  assert.equal(up.json.entry.name, '화면 12_30 _a__.png');
  for (const want of ['', ' (1)']) {
    const long = (await s.admin.put('문서', `${'가'.repeat(120)}.jpg`, 'x')).json.entry.name as string;
    assert.ok(Buffer.byteLength(long) <= 255 && long.endsWith(`${want}.jpg`), long);
  }
  assert.equal((await s.admin.req('POST', '/api/fs/mkdir', { path: '문서', name: '가'.repeat(90) })).status, 400);
  const { c } = await s.member('quota1', [{ path: '문서', perms: ALL }]);
  await c.put('문서', 'q.bin', Buffer.alloc(5000));
  fs.rmSync(at('문서', 'q.bin'));
  assert.equal((await c.req('GET', '/api/me/usage')).json.uploaded, 0);
});

test('최근 파일 looks at every file, also past twenty thousand, without holding up the others', async () => {
  // Real files are slow to make; many folders of a few names are enough to pass the old limit of entries.
  for (let k = 0; k < 21; k++) {
    fs.mkdirSync(at('가많음', `d${k}`), { recursive: true });
    for (let i = 0; i < 1000; i++) fs.closeSync(fs.openSync(at('가많음', `d${k}`, `${i}`), 'w'));
  }
  fs.mkdirSync(at('하새것'));
  fs.writeFileSync(at('하새것', '방금.txt'), 'n');
  const soon = new Date(Date.now() + 60_000);
  fs.utimesSync(at('하새것', '방금.txt'), soon, soon);
  await s.admin.req('POST', '/api/fs/mkdir', { path: '문서', name: '바뀜' });
  let worst = 0;
  let on = true;
  const ping = (async () => {
    while (on) {
      const t = Date.now();
      await fetch(`${s.base}/healthz`);
      worst = Math.max(worst, Date.now() - t);
    }
  })();
  let names: string[] = [];
  for (let i = 0; i < 10 && !names.includes('방금.txt'); i++) names = (await s.admin.req('GET', '/api/fs/recent')).json.entries.map((e: { name: string }) => e.name);
  on = false;
  await ping;
  assert.equal(names[0], '방금.txt');
  assert.ok(worst < 1500, `${worst} ms`);
  const t = Date.now();
  assert.equal((await s.admin.req('GET', `/api/fs/list?path=${enc('가많음/d0')}`)).json.entries.length, 1000);
  assert.ok(Date.now() - t < 1500, `list ${Date.now() - t} ms`);
});

test('CDN: style sheets work on other sites; scripts only from an address of its own', async () => {
  fs.writeFileSync(at('CDN', 'a.css'), 'body{}');
  fs.writeFileSync(at('CDN', 'a.js'), '1');
  const type = async (f: string) => (await fetch(`${s.base}/cdn/${f}`)).headers.get('content-type');
  assert.match((await type('a.css'))!, /text\/css/);
  assert.match((await type('a.js'))!, /text\/plain/);
  await s.admin.req('PATCH', '/api/admin/settings', { cdnDomain: 'https://cdn.test' });
  const own = await new Promise<string>((ok) => http.get(`${s.base}/a.js`, { headers: { host: 'cdn.test' } }, (r) => (r.resume(), ok(r.headers['content-type']!))));
  assert.match(own, /text\/javascript/);
  await s.admin.req('PATCH', '/api/admin/settings', { cdnDomain: '' });
});

test('an iPhone photo (HEIC) gets a thumbnail', async () => {
  fs.copyFileSync(path.join(root, 'test', 'fixtures', 'photo.heic'), at('문서', '아이폰.heic'));
  const r = await s.admin.get(`/api/fs/thumb?path=${enc('문서/아이폰.heic')}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/webp');
});
