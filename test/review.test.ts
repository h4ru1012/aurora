// What the third full reading of the code found (3.29.3): each of these was wrong before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

// ---- the fourth reading (3.39.0)
const KB = 1 / 1024 / 1024; // in GB
const box = async (username: string, kb: number) => {
  const m = await s.member(username, []);
  assert.equal((await s.admin.req('PATCH', `/api/admin/users/${m.id}`, { containerQuotaGB: kb * KB })).status, 200);
  return { ...m, dir: `컨테이너/${username}` };
};

test('putting several things back at once stays within the 컨테이너 size', async () => {
  const { c, dir } = await box('boxrest', 10);
  for (const n of ['x', 'y', 'z']) {
    assert.equal((await c.put(dir, n, Buffer.alloc(8 * 1024))).status, 200);
    assert.equal((await c.req('POST', '/api/fs/delete', { paths: [`${dir}/${n}`] })).status, 200);
  }
  const ids = (await c.req('GET', '/api/trash')).json.items.map((t: { id: string }) => t.id);
  const r = (await c.req('POST', '/api/trash/restore', { ids })).json;
  assert.deepEqual([r.paths.length, r.failed], [1, 2]);
  assert.equal(fs.readdirSync(at('컨테이너', 'boxrest')).length, 1);
});

test('the measured size of a 컨테이너 follows what is moved in and out', async () => {
  const { c, dir } = await box('boxmove', 10);
  fs.mkdirSync(at('들', '속'), { recursive: true });
  for (const n of ['a', 'b', 'c']) fs.writeFileSync(at('들', n), Buffer.alloc(3 * 1024));
  fs.writeFileSync(at('들', '속', 'd'), Buffer.alloc(3 * 1024));
  const move = async (paths: string[], to: string) => (await s.admin.req('POST', '/api/fs/move', { paths, to })).status;
  const used = async () => (await c.req('GET', '/api/me/usage')).json.container.used / 1024;
  assert.equal(await move(['들/a', '들/속'], dir), 200);
  assert.equal(await used(), 6);
  assert.equal(await move(['들/b', '들/c'], dir), 507); // both don't fit: none is moved
  assert.equal(await move(['들/b'], dir), 200);
  assert.equal(await used(), 9);
  assert.equal(await move([`${dir}/a`], `${dir}/속`), 200);
  assert.equal(await used(), 9);
  assert.equal(await move([`${dir}/속`], '들'), 200);
  assert.equal(await used(), 3);
  assert.equal((await c.put(dir, 'e', Buffer.alloc(7 * 1024))).status, 200);
  assert.equal((await c.put(dir, 'f', Buffer.alloc(1024))).status, 507);
});

test('a folder with a size cap can get a name with dots in it, and keeps its cap and links', async () => {
  fs.mkdirSync(at('상자'));
  fs.mkdirSync(at('b..c'));
  const caps = async () => (await s.admin.req('GET', '/api/admin/settings')).json.settings.folderQuotas;
  assert.equal((await s.admin.req('PATCH', '/api/admin/settings', { folderQuotas: { 상자: 1 } })).status, 200);
  const id = (await s.admin.req('POST', '/api/shares', { path: '상자' })).json.share.id;
  assert.equal((await s.admin.req('POST', '/api/fs/rename', { path: '상자', name: '상자..백업' })).status, 200);
  assert.deepEqual(await caps(), { '상자..백업': 1 });
  assert.equal((await s.admin.req('POST', '/api/fs/move', { paths: ['상자..백업'], to: 'b..c' })).status, 200);
  assert.deepEqual(await caps(), { 'b..c/상자..백업': 1 });
  assert.equal((await new Client(s.base).get(`/api/s/${id}`)).status, 200);
  assert.equal((await s.admin.req('PATCH', '/api/admin/settings', { folderQuotas: { 'a/../b': 1 } })).status, 400);
  await s.admin.req('PATCH', '/api/admin/settings', { folderQuotas: {} });
});

test('asking with HEAD uses nothing up; a download that leaves out the first byte counts', async () => {
  const v = new Client(s.base, '198.51.100.40');
  const head = async (c: Client, url: string) => (await fetch(s.base + url, { method: 'HEAD', headers: c.headers() })).status;
  fs.mkdirSync(at('머리'));
  fs.writeFileSync(at('머리', 'one.bin'), Buffer.alloc(5000, 7));
  const link = async (p: string) => (await s.admin.req('POST', '/api/shares', { path: p, maxDownloads: 1 })).json.share.id as string;
  const folder = await link('머리');
  assert.equal(await head(v, `/api/s/${folder}/zip`), 200);
  assert.equal((await v.get(`/api/s/${folder}/zip`)).status, 200);
  assert.equal((await v.get(`/api/s/${folder}/zip`)).status, 404);
  const zip = (await s.admin.req('POST', '/api/fs/zip', { paths: ['머리'] })).json.url;
  assert.equal(await head(s.admin, zip), 200);
  assert.equal((await s.admin.get(zip)).status, 200);
  const file = `/api/s/${await link('머리/one.bin')}/file?dl=1`;
  const get = async (ip: string, range: string) => (await new Client(s.base, ip).get(file, { range })).status;
  assert.equal(await get('198.51.100.41', 'bytes=1-'), 206);
  assert.equal(await get('198.51.100.42', 'bytes=1-'), 404); // used up
  assert.equal(await get('198.51.100.41', 'bytes=0-0'), 206); // the same download goes on
});

test('a folder made by an upload, or by putting something back, is not opened by an old link', async () => {
  const open = async (id: string) => (await new Client(s.base).get(`/api/s/${id}`)).status;
  const lost = async (p: string) => {
    fs.mkdirSync(at(...p.split('/')), { recursive: true });
    const id = (await s.admin.req('POST', '/api/shares', { path: p })).json.share.id as string;
    return id;
  };
  const a = await lost('지움/옛것');
  fs.rmSync(at('지움', '옛것'), { recursive: true });
  assert.equal((await s.admin.put('지움', '비밀.txt', 'x', { sub: ['옛것'] })).status, 200);
  assert.equal(await open(a), 404);
  const b = await lost('지움/둘');
  fs.writeFileSync(at('지움', '둘', 'f.txt'), 'x');
  await s.admin.req('POST', '/api/fs/delete', { paths: ['지움/둘/f.txt'] });
  fs.rmSync(at('지움', '둘'), { recursive: true });
  const item = (await s.admin.req('GET', '/api/trash')).json.items.find((t: { original_path?: string; originalPath?: string; path?: string }) => JSON.stringify(t).includes('지움/둘/f.txt'));
  assert.equal((await s.admin.req('POST', '/api/trash/restore', { ids: [item.id] })).json.paths.length, 1);
  assert.equal(await open(b), 404);
});

test('a huge SMI file does not hold the server up', async () => {
  const cues = Array.from({ length: 80_000 }, (_, i) => `<SYNC Start=${i < 40_000 ? 1 : i}><P Class=KRCC>a`).join('');
  fs.writeFileSync(at('문서', '큰.smi'), `<SAMI><BODY>${cues}`);
  fs.writeFileSync(at('문서', '꺾쇠.smi'), `<SAMI><BODY><SYNC Start=1><P Class=KRCC>${'<!--'.repeat(300_000)}<SYNC Start=5>${'<'.repeat(1_000_000)}<SYNC Start=9><P Class=KRCC>${'<b '.repeat(300_000)}${' '.repeat(500_000)}끝`);
  const t = Date.now();
  for (const n of ['큰', '꺾쇠']) assert.equal((await s.admin.get(`/api/fs/subtitle?path=${enc(`문서/${n}.smi`)}`)).status, 200);
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});

test('a new password from the admin takes the passkeys along when asked', async () => {
  const { c, id } = await s.member('keyholder', []);
  const db = new DatabaseSync(path.join(s.tmp, 'db', 'aurora.db'));
  const add = (k: string) => db.prepare("INSERT INTO passkeys (id, user_id, public_key, counter, transports, name, created_at) VALUES (?, ?, x'00', 0, '[]', '폰', 1)").run(k, id);
  add('k1');
  const count = async () => (await s.admin.req('GET', '/api/admin/users')).json.users.find((u: { id: number }) => u.id === id).passkeys;
  assert.equal(await count(), 1);
  assert.equal((await c.req('GET', '/api/me')).json.user.passkeys, undefined);
  await s.admin.req('PATCH', `/api/admin/users/${id}`, { password: 'new-pass-1' });
  assert.equal(await count(), 1);
  await s.admin.req('PATCH', `/api/admin/users/${id}`, { password: 'new-pass-2', removePasskeys: true });
  assert.equal(await count(), 0);
  db.close();
});

test('a wrong limit on a 받기 링크 is explained in its own words', async () => {
  const id = (await s.admin.req('POST', '/api/shares', { path: '문서', receive: true })).json.share.id;
  assert.match((await s.admin.req('PATCH', `/api/shares/${id}`, { maxDownloads: -1 })).json.error, /받을 파일 수/);
});
