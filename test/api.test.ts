// End-to-end API tests: starts a real server on a temp data folder.
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { codeAt, checkCode as checkOtp } from '../server/totp.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'data', `test-${process.pid}`);
const files = path.join(tmp, 'files');
const PORT = 3900 + (process.pid % 90);
const base = `http://localhost:${PORT}`;
let server: ChildProcess;

// A stand-in for ghcr.io (새 버전 알림): anonymous token, then the image's tag list.
const REG_PORT = PORT + 100;
let registryTags: string[] = [];
let registryDown = false;
let registryHits = 0;
let skyAsks: string[] = [];
const registry = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  // Stand-ins for the sky banner's outside services (weather, place search, map names, IP lookup).
  if (req.url?.startsWith('/sky/')) {
    const u = new URL(req.url, 'http://x');
    skyAsks.push(u.pathname);
    if (u.pathname === '/sky/forecast')
      return void res.end(JSON.stringify({ current: { temperature_2m: 3.4, weather_code: 3, cloud_cover: 90 }, timezone: 'Asia/Seoul' }));
    if (u.pathname === '/sky/search')
      return void res.end(JSON.stringify({ results: [{ name: '담양군', admin1: '전라남도', country: '대한민국', latitude: 35.3211, longitude: 126.9881, timezone: 'Asia/Seoul' }] }));
    if (u.pathname === '/sky/reverse')
      return void res.end(JSON.stringify({ address: { city: Number(u.searchParams.get('lat')) > 60 ? '레이캬비크' : '파리' } }));
    if (u.pathname.startsWith('/sky/ip/'))
      return void res.end(JSON.stringify({ success: true, city: '레이캬비크', latitude: 64.1466, longitude: -21.9426, timezone: { id: 'Atlantic/Reykjavik' } }));
    return void res.writeHead(404).end('{}');
  }
  if (registryDown) return void res.writeHead(500).end('{}');
  if (req.url === '/token?scope=repository:h4ru1012/aurora:pull') return void res.end(JSON.stringify({ token: 'anon' }));
  if (req.url === '/v2/h4ru1012/aurora/tags/list?n=1000' && req.headers.authorization === 'Bearer anon') {
    registryHits++;
    return void res.end(JSON.stringify({ name: 'h4ru1012/aurora', tags: registryTags }));
  }
  res.writeHead(401).end('{}');
});

class Client {
  cookie = '';
  async req(method: string, url: string, body?: unknown, raw?: Buffer) {
    const headers: Record<string, string> = { origin: base };
    if (this.cookie) headers.cookie = this.cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (raw) headers['content-type'] = 'application/octet-stream';
    const res = await fetch(base + url, { method, headers, body: raw ? new Uint8Array(raw) : (body !== undefined ? JSON.stringify(body) : undefined) });
    const set = res.headers.getSetCookie();
    for (const c of set) {
      const [kv] = c.split(';');
      const [k] = kv.split('=');
      this.cookie = [...this.cookie.split('; ').filter((x) => x && !x.startsWith(k + '=')), kv].join('; ');
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json, headers: res.headers };
  }
}

const admin = new Client();

before(async () => {
  await new Promise<void>((r) => registry.listen(REG_PORT, '127.0.0.1', r));
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(path.join(files, '사진', '여행'), { recursive: true });
  fs.mkdirSync(path.join(files, '비밀'), { recursive: true });
  fs.mkdirSync(path.join(files, 'CDN'), { recursive: true });
  fs.writeFileSync(path.join(files, '사진', '여행', '메모.txt'), '안녕');
  fs.writeFileSync(path.join(files, '비밀', 'key.txt'), 'secret');
  fs.writeFileSync(path.join(files, 'CDN', 'a.css'), 'body{}');
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: path.join(tmp, 'db'), FILES_ROOT: files, TRUST_PROXY: '127.0.0.1', MAIL_CAPTURE_DIR: path.join(tmp, 'mail'), UPLOAD_CHUNK_SIZE: '1M', LOG_LEVEL: 'warn', UPDATE_REGISTRY_URL: `http://127.0.0.1:${REG_PORT}`, SKY_SERVICES_URL: `http://127.0.0.1:${REG_PORT}/sky` },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base + '/healthz')).ok) break;
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  // The first admin always comes from the setup wizard.
  assert.equal((await admin.req('POST', '/api/setup', { siteName: 'aurora', username: 'boss', name: 'boss', password: 'boss-password', folders: [], signupOpen: true, cdnEnabled: true })).status, 200);
  const r = await admin.req('POST', '/api/auth/login', { username: 'boss', password: 'boss-password' });
  assert.equal(r.status, 200);
  // With a mail server e-mail verification is always on; its own test turns it back on.
  assert.equal((await fetch(base + '/api/me').then((x) => x.json())).emailRequired, true);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { emailVerification: false })).status, 200);
});

after(async () => {
  registry.close();
  if (server && server.exitCode === null) {
    const exited = new Promise((r) => server.once('exit', r));
    server.kill();
    await exited;
  }
  // Windows may hold the database a moment longer.
  for (let i = 0; i < 10; i++) {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
});

test('rejects bad logins, cross-site writes and path tricks', async () => {
  const c = new Client();
  assert.equal((await c.req('POST', '/api/auth/login', { username: 'boss', password: 'nope-nope' })).status, 401);
  assert.equal((await c.req('GET', '/api/fs/list')).status, 401);
  for (const p of ['..', '../..', '사진/../../x', '.aurora', '.alpha', '사진\\..\\..']) {
    const r = await admin.req('GET', `/api/fs/list?path=${encodeURIComponent(p)}`);
    assert.equal(r.status, 400, p);
  }
  const res = await fetch(base + '/api/fs/mkdir', { method: 'POST', headers: { origin: 'https://evil.example', cookie: admin.cookie, 'content-type': 'application/json' }, body: '{"path":"","name":"x"}' });
  assert.equal(res.status, 403);
});

test('chunked upload lands in the folder with a free name', async () => {
  const data = Buffer.alloc(2.5 * 1024 * 1024, 7);
  const start = await admin.req('POST', '/api/uploads', { dir: '사진/여행', name: '메모.txt', size: data.length });
  assert.equal(start.status, 201);
  const { id, chunkSize } = start.json;
  // Out of order, like parallel workers.
  for (const i of [2, 0, 1]) {
    const r = await admin.req('PUT', `/api/uploads/${id}?offset=${i * chunkSize}`, undefined, data.subarray(i * chunkSize, (i + 1) * chunkSize));
    assert.equal(r.status, 200);
    if (i === 1) assert.equal(r.json.complete, true);
  }
  const saved = path.join(files, '사진', '여행', '메모 (1).txt');
  assert.equal(fs.statSync(saved).size, data.length);
});

test('folders: mkdir, rename, move, trash and restore', async () => {
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: '사진', name: '새 폴더' })).status, 201);
  assert.equal((await admin.req('POST', '/api/fs/newfile', { path: '사진/새 폴더', name: '빈 메모.txt' })).status, 201);
  assert.equal(fs.statSync(path.join(files, '사진', '새 폴더', '빈 메모.txt')).size, 0);
  assert.notEqual((await admin.req('POST', '/api/fs/newfile', { path: '사진/새 폴더', name: '빈 메모.txt' })).status, 201);
  assert.equal((await admin.req('POST', '/api/fs/rename', { path: '사진/새 폴더', name: '모음' })).status, 200);
  // A name taken by another item: refused, nothing overwritten. Only the case of its own name: fine.
  assert.equal((await admin.req('POST', '/api/fs/newfile', { path: '사진/모음', name: '다른 메모.txt' })).status, 201);
  assert.equal((await admin.req('POST', '/api/fs/rename', { path: '사진/모음/빈 메모.txt', name: '다른 메모.txt' })).status, 409);
  assert.ok(fs.existsSync(path.join(files, '사진', '모음', '빈 메모.txt')));
  assert.equal((await admin.req('POST', '/api/fs/newfile', { path: '사진/모음', name: 'case.txt' })).status, 201);
  assert.equal((await admin.req('POST', '/api/fs/rename', { path: '사진/모음/case.txt', name: 'CASE.txt' })).status, 200);
  assert.ok(fs.readdirSync(path.join(files, '사진', '모음')).includes('CASE.txt'));
  assert.equal((await admin.req('POST', '/api/fs/move', { paths: ['사진/여행/메모.txt'], to: '사진/모음' })).status, 200);
  assert.ok(fs.existsSync(path.join(files, '사진', '모음', '메모.txt')));
  assert.equal((await admin.req('POST', '/api/fs/move', { paths: ['사진'], to: '사진/모음' })).status, 400);
  assert.equal((await admin.req('POST', '/api/fs/delete', { paths: ['사진/모음'] })).status, 200);
  assert.ok(!fs.existsSync(path.join(files, '사진', '모음')));
  const trash = await admin.req('GET', '/api/trash');
  assert.equal(trash.json.items.length, 1);
  const restored = await admin.req('POST', '/api/trash/restore', { ids: [trash.json.items[0].id] });
  assert.deepEqual(restored.json.paths, ['사진/모음']);
  assert.ok(fs.existsSync(path.join(files, '사진', '모음', '메모.txt')));
});

test('members see only their folders; signup needs approval or an invite', async () => {
  const pending = new Client();
  const s = await pending.req('POST', '/api/auth/signup', { agree: true, username: 'friend1', name: '친구', password: 'friend-pass' });
  assert.equal(s.json.pending, true);
  assert.equal((await pending.req('POST', '/api/auth/login', { username: 'friend1', password: 'friend-pass' })).status, 403);

  const inv = await admin.req('POST', '/api/admin/invites', { days: 7, maxUses: 1, folders: ['사진'] });
  assert.match(inv.json.invite.code, /^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
  const member = new Client();
  const s2 = await member.req('POST', '/api/auth/signup', { agree: true, username: 'friend2', name: '친구2', password: 'friend-pass', inviteCode: inv.json.invite.code });
  assert.equal(s2.status, 201);
  // An invite code still needs the admin's approval; its folders are already filled in.
  assert.equal(s2.json.pending, true);
  assert.equal((await member.req('POST', '/api/auth/login', { username: 'friend2', password: 'friend-pass' })).status, 403);
  // Invite is used up (and the code is not case-sensitive).
  assert.equal((await new Client().req('POST', '/api/auth/signup', { agree: true, username: 'friend3', name: 'x', password: 'friend-pass', inviteCode: inv.json.invite.code.toLowerCase() })).status, 400);
  const invites = await admin.req('GET', '/api/admin/invites');
  const used = invites.json.invites.find((i: { code: string }) => i.code === inv.json.invite.code);
  assert.deepEqual(used.usedBy.map((u: { username: string }) => u.username), ['friend2']);
  const pendingUser = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'friend2');
  assert.deepEqual(pendingUser.folders, [{ path: '사진', perms: ['list', 'open', 'download', 'zip'], ownOnly: false }]);
  assert.equal(pendingUser.inviteCode, inv.json.invite.code);
  assert.equal((await admin.req('PATCH', `/api/admin/users/${pendingUser.id}`, { status: 'active' })).status, 200);
  assert.equal((await member.req('POST', '/api/auth/login', { username: 'friend2', password: 'friend-pass' })).status, 200);

  const rootList = await member.req('GET', '/api/fs/list');
  assert.deepEqual(rootList.json.entries.map((e: { name: string }) => e.name), ['사진']);
  assert.equal((await member.req('GET', '/api/fs/list?path=' + encodeURIComponent('비밀'))).status, 404);
  assert.equal((await member.req('GET', '/api/fs/file?path=' + encodeURIComponent('비밀/key.txt'))).status, 404);
  assert.equal((await member.req('GET', '/api/fs/file?path=' + encodeURIComponent('사진/여행/메모 (1).txt'))).status, 200);
  assert.equal((await member.req('POST', '/api/fs/mkdir', { path: '사진', name: 'x' })).status, 403);
  const found = await member.req('GET', '/api/fs/search?q=key');
  assert.equal(found.json.entries.length, 0);
});

test('share links: expiry, password, no escape from the shared folder', async () => {
  // A link that stops after so many downloads: viewing doesn't count, the 2nd download ends it.
  assert.equal((await admin.req('POST', '/api/shares', { path: 'CDN/a.css', maxDownloads: 0.5 })).status, 400);
  const twice = (await admin.req('POST', '/api/shares', { path: 'CDN/a.css', maxDownloads: 2 })).json.share;
  assert.equal(twice.maxDownloads, 2);
  const guest = new Client();
  assert.equal((await guest.req('GET', `/api/s/${twice.id}/file`)).status, 200);
  assert.equal((await guest.req('GET', `/api/s/${twice.id}/file?dl=1`)).status, 200);
  assert.equal((await guest.req('GET', `/api/s/${twice.id}/file?dl=1`)).status, 200);
  assert.equal((await guest.req('GET', `/api/s/${twice.id}`)).status, 404);
  assert.equal((await guest.req('GET', `/api/s/${twice.id}/file?dl=1`)).status, 404);
  const mine = (await admin.req('GET', '/api/shares')).json.shares.find((x: { id: string }) => x.id === twice.id);
  assert.equal(mine.used, true);
  // Raising the limit opens it again.
  assert.equal((await admin.req('PATCH', `/api/shares/${twice.id}`, { maxDownloads: 3 })).status, 200);
  assert.equal((await guest.req('GET', `/api/s/${twice.id}`)).status, 200);
  await admin.req('DELETE', `/api/shares/${twice.id}`);
  const s = await admin.req('POST', '/api/shares', { path: '사진', days: 1, password: 'pw12' });
  const id = s.json.share.id;
  const visitor = new Client();
  const locked = (await visitor.req('GET', `/api/s/${id}`)).json;
  assert.equal(locked.locked, true);
  // Nothing about what is behind the password: not the name, not whether it is a folder.
  assert.equal(locked.name, null);
  assert.equal(locked.isDir, false);
  assert.equal(locked.entry, undefined);
  assert.equal((await visitor.req('GET', `/api/s/${id}/list`)).status, 401);
  assert.equal((await visitor.req('POST', `/api/s/${id}/unlock`, { password: 'wrong' })).status, 401);
  assert.equal((await visitor.req('POST', `/api/s/${id}/unlock`, { password: 'pw12' })).status, 200);
  assert.equal((await visitor.req('GET', `/api/s/${id}`)).json.name, '사진');
  const list = await visitor.req('GET', `/api/s/${id}/list`);
  assert.ok(list.json.entries.some((e: { name: string }) => e.name === '여행'));
  assert.equal((await visitor.req('GET', `/api/s/${id}/file?path=${encodeURIComponent('../비밀/key.txt')}`)).status, 400);
  const zip = await visitor.req('GET', `/api/s/${id}/zip`);
  assert.equal(zip.status, 200);
  assert.equal(zip.headers.get('content-type'), 'application/zip');
});

test('CDN folder is public, everything else is not', async () => {
  const r = await fetch(`${base}/cdn/a.css`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.match(r.headers.get('cache-control') ?? '', /public/);
  assert.equal((await fetch(`${base}/cdn/${encodeURIComponent('../비밀/key.txt')}`)).status, 404);
  assert.equal((await fetch(`${base}/cdn/`)).status, 404);
  // The 1.0 address (/c/) is gone.
  assert.equal((await fetch(`${base}/c/a.css`, { redirect: 'manual' })).status, 404);
  // Each fetch is a line in the log (kind "cdn"), with the page that loaded it; the same file again soon is not.
  await fetch(`${base}/cdn/a.css`, { headers: { referer: 'https://forum.example.com/post/1' } });
  const lines = (await admin.req('GET', '/api/admin/activity?kind=cdn')).json.activity as { action: string; path: string; detail: string | null }[];
  assert.equal(lines.length, 1);
  assert.equal(lines[0].path, 'CDN/a.css');
  assert.match(lines[0].detail ?? '', /사이트 \/cdn 주소/);
});

test('a separate CDN address serves CDN files only, and links use it', async () => {
  // fetch can't set Host, so this one goes through node:http (the proxy passes the browser's Host on).
  const onCdn = (p: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new Promise<{ status: number; text: () => Promise<string>; headers: { get: (k: string) => string | null } }>((resolve, reject) => {
      const r = http.request(`${base}${p}`, { method: init.method ?? 'GET', headers: { ...init.headers, host: `cdn.test:${PORT}` } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            text: async () => Buffer.concat(chunks).toString('utf8'),
            headers: { get: (k: string) => (res.headers[k.toLowerCase()] as string | undefined) ?? null },
          }),
        );
      });
      r.on('error', reject);
      r.end(init.body);
    });
  // The site's own host, a path, or junk are refused.
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { cdnDomain: 'localhost' })).status, 400);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { cdnDomain: 'https://cdn.test/c' })).status, 400);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { cdnDomain: 'ftp://cdn.test' })).status, 400);
  const set = await admin.req('PATCH', '/api/admin/settings', { cdnDomain: ' cdn.test/ ' });
  assert.equal(set.status, 200);
  assert.equal(set.json.settings.cdnDomain, 'https://cdn.test');

  const list = await admin.req('GET', '/api/fs/list?path=CDN');
  assert.equal(list.json.entries.find((e: { name: string }) => e.name === 'a.css').cdn, 'https://cdn.test/a.css');
  assert.equal((await admin.req('GET', '/api/admin/system')).json.cdnUrl, 'https://cdn.test/');

  const r = await onCdn('/a.css');
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'body{}');
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  // Only <address>/<path>: site-style paths don't work on the CDN address.
  assert.equal((await onCdn('/c/a.css')).status, 404);
  assert.equal((await onCdn('/cdn/a.css')).status, 404);
  // …unless the CDN folder really has a folder by that name.
  fs.mkdirSync(path.join(files, 'CDN', 'cdn'), { recursive: true });
  fs.writeFileSync(path.join(files, 'CDN', 'cdn', 'b.txt'), 'b');
  assert.equal((await onCdn('/cdn/b.txt')).status, 200);
  fs.rmSync(path.join(files, 'CDN', 'cdn'), { recursive: true });
  assert.equal((await fetch(`${base}/cdn/a.css`)).status, 200); // and on the site
  // The site's own /cdn/ can be closed once there is a CDN address.
  await admin.req('PATCH', '/api/admin/settings', { cdnSitePath: false });
  assert.equal((await fetch(`${base}/cdn/a.css`)).status, 404);
  assert.equal((await onCdn('/a.css')).status, 200);
  await admin.req('PATCH', '/api/admin/settings', { cdnSitePath: true });
  assert.equal((await fetch(`${base}/cdn/a.css`)).status, 200);
  assert.equal((await onCdn('/a.css', { method: 'OPTIONS' })).status, 204);
  // Nothing of the site under the CDN address.
  for (const p of ['/', '/files', '/api/me', '/api/cdn', `/${encodeURIComponent('../비밀/key.txt')}`, '/../비밀/key.txt', '/CDN']) {
    assert.equal((await onCdn(p)).status, 404, p);
  }
  // X-Forwarded-Host (which a visitor can add) neither opens the site on the CDN address nor the other way round.
  assert.equal((await onCdn('/api/me', { headers: { 'x-forwarded-host': 'localhost' } })).status, 404);
  assert.equal((await fetch(`${base}/api/me`, { headers: { 'x-forwarded-host': 'cdn.test' } })).status, 200);
  // Writes never reach the site (the cross-site check or the CDN host answers first).
  assert.ok([403, 405].includes((await onCdn('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://cdn.test' }, body: '{}' })).status));
  assert.equal((await onCdn('/api/me')).headers.get('set-cookie'), null);

  // CDN off → the address answers nothing; cleared address → links go back to /cdn/ (and the site's /cdn/ can't be off then).
  await admin.req('PATCH', '/api/admin/settings', { cdnEnabled: false });
  assert.equal((await onCdn('/a.css')).status, 404);
  await admin.req('PATCH', '/api/admin/settings', { cdnEnabled: true, cdnDomain: '' });
  const back = await admin.req('GET', '/api/fs/list?path=CDN');
  assert.equal(back.json.entries.find((e: { name: string }) => e.name === 'a.css').cdn, `${base}/cdn/a.css`);
  await admin.req('PATCH', '/api/admin/settings', { cdnSitePath: false });
  assert.equal((await fetch(`${base}/cdn/a.css`)).status, 200);
  await admin.req('PATCH', '/api/admin/settings', { cdnSitePath: true });
  assert.equal((await onCdn('/api/me')).status, 200); // the site again (not signed in)
});

test('subtitles beside a video: found by name, SRT in EUC-KR turned into WebVTT', async () => {
  const dir = path.join(files, '사진', '여행');
  fs.writeFileSync(path.join(dir, '바다.mp4'), Buffer.alloc(10));
  // "안녕" in EUC-KR, the way old Korean subtitle files are saved.
  fs.writeFileSync(path.join(dir, '바다.ko.srt'), Buffer.concat([Buffer.from('1\r\n00:00:01,500 --> 00:00:03,000\r\n'), Buffer.from([0xbe, 0xc8, 0xb3, 0xe7]), Buffer.from('\r\n')]));
  fs.writeFileSync(path.join(dir, '바다.en.vtt'), 'WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n');
  fs.writeFileSync(path.join(dir, '다른.srt'), 'x');
  const list = (await admin.req('GET', `/api/fs/subtitles?path=${encodeURIComponent('사진/여행/바다.mp4')}`)).json.tracks;
  assert.deepEqual(list.map((t: { label: string }) => t.label).sort(), ['English', '한국어']);
  const vtt = await admin.req('GET', `/api/fs/subtitle?path=${encodeURIComponent('사진/여행/바다.ko.srt')}`);
  assert.match(vtt.headers.get('content-type') ?? '', /text\/vtt/);
  assert.match(vtt.json, /^WEBVTT\n\n1\n00:00:01\.500 --> 00:00:03\.000\n안녕/);
  assert.equal((await admin.req('GET', `/api/fs/subtitle?path=${encodeURIComponent('사진/여행/메모.txt')}`)).status, 400);
  for (const f of ['바다.mp4', '바다.ko.srt', '바다.en.vtt', '다른.srt']) fs.rmSync(path.join(dir, f));
});

test('backup: the 최고관리자 only, password again, a one-time zip with the database and how to restore it', async () => {
  assert.equal((await admin.req('POST', '/api/admin/backup', { password: 'wrong-one' })).status, 400);
  const r = await admin.req('POST', '/api/admin/backup', { password: 'boss-password' });
  assert.equal(r.status, 200);
  const res = await fetch(base + r.json.url, { headers: { cookie: admin.cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition') ?? '', /aurora-backup-\d{4}-\d{2}-\d{2}\.zip/);
  const zip = Buffer.from(await res.arrayBuffer());
  assert.equal(zip.subarray(0, 2).toString(), 'PK');
  assert.ok(zip.includes(Buffer.from('aurora.db')));
  // The first entry is the database (deflated): it unpacks to a SQLite file.
  const start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  assert.equal(zip.subarray(30, 30 + zip.readUInt16LE(26)).toString(), 'aurora.db');
  assert.equal(zlib.inflateRawSync(zip.subarray(start)).subarray(0, 15).toString(), 'SQLite format 3');
  // Once only, and the copy is gone from the data folder.
  assert.equal((await fetch(base + r.json.url, { headers: { cookie: admin.cookie } })).status, 404);
  await new Promise((ok) => setTimeout(ok, 200));
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'db')).filter((n) => n.startsWith('backup-')), []);
  // Not logged in: no. (Members never reach admin routes; other admins are refused by the 최고관리자 check.)
  assert.equal((await new Client().req('POST', '/api/admin/backup', { password: 'boss-password' })).status, 401);
});

test('one-time codes match the RFC 6238 example', () => {
  // RFC 6238 test secret "12345678901234567890" (SHA-1), at 59 s → 94287082 (8 digits; we use the last 6).
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(codeAt(secret, 1), '287082');
  assert.equal(codeAt(secret, Math.floor(1111111109 / 30)), '081804');
  // One step either side is fine, older than the last one used is not.
  assert.equal(checkOtp(secret, '287082', null, 59_000), 1);
  assert.equal(checkOtp(secret, '287082', 1, 59_000), null);
  assert.equal(checkOtp(secret, '28708', null, 59_000), null);
});

test('2단계 인증: on with a code from the app; login asks for it; codes and recovery codes work once; admin can reset', async () => {
  const c = new Client();
  const inv = (await admin.req('POST', '/api/admin/invites', { days: 1, maxUses: 1 })).json.invite.code;
  await c.req('POST', '/api/auth/signup', { agree: true, username: 'otp1', name: '오티피', password: 'otp1-password', inviteCode: inv });
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'otp1').id;
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active' });
  assert.equal((await c.req('POST', '/api/auth/login', { username: 'otp1', password: 'otp1-password' })).status, 200);
  assert.equal((await c.req('POST', '/api/me/2fa/start', { password: 'nope-nope' })).status, 400);
  const st = (await c.req('POST', '/api/me/2fa/start', { password: 'otp1-password' })).json;
  assert.match(st.secret, /^[A-Z2-7]{32}$/);
  assert.match(st.qr, /^data:image\/svg\+xml;base64,/);
  assert.equal((await c.req('POST', '/api/me/2fa/enable', { code: '000000' === codeAt(st.secret, Math.floor(Date.now() / 30_000)) ? '111111' : '000000' })).status, 400);
  const now = Math.floor(Date.now() / 30_000);
  const on = await c.req('POST', '/api/me/2fa/enable', { code: codeAt(st.secret, now) });
  assert.equal(on.status, 200);
  assert.equal(on.json.recoveryCodes.length, 10);
  assert.ok(on.json.user.twoFactorAt);

  // Logging in: the password alone isn't enough.
  const d = new Client();
  const first = (await d.req('POST', '/api/auth/login', { username: 'otp1', password: 'otp1-password' })).json;
  assert.equal(first.twoFactor, true);
  assert.equal(first.user, undefined);
  assert.equal((await d.req('GET', '/api/me')).json.user, null);
  // The code used to turn it on doesn't work again; the next one does.
  assert.equal((await d.req('POST', '/api/auth/login/2fa', { ticket: first.ticket, code: codeAt(st.secret, now) })).status, 401);
  assert.equal((await d.req('POST', '/api/auth/login/2fa', { ticket: first.ticket, code: codeAt(st.secret, now + 1) })).status, 200);
  assert.equal((await d.req('GET', '/api/me')).json.user.username, 'otp1');
  assert.equal((await d.req('POST', '/api/auth/login/2fa', { ticket: first.ticket, code: codeAt(st.secret, now + 1) })).status, 401);

  // A recovery code, typed any old way, works once.
  const rc = on.json.recoveryCodes[0] as string;
  const e = new Client();
  const t2 = (await e.req('POST', '/api/auth/login', { username: 'otp1', password: 'otp1-password' })).json.ticket;
  assert.equal((await e.req('POST', '/api/auth/login/2fa', { ticket: t2, code: rc.replace(/-/g, ' ').toUpperCase() })).status, 200);
  assert.equal((await e.req('GET', '/api/me')).json.user.recoveryLeft, 9);
  const t3 = (await new Client().req('POST', '/api/auth/login', { username: 'otp1', password: 'otp1-password' })).json.ticket;
  assert.equal((await new Client().req('POST', '/api/auth/login/2fa', { ticket: t3, code: rc })).status, 401);
  // Five wrong codes and the ticket is gone.
  const f = new Client();
  const t4 = (await f.req('POST', '/api/auth/login', { username: 'otp1', password: 'otp1-password' })).json.ticket;
  for (let i = 0; i < 5; i++) await f.req('POST', '/api/auth/login/2fa', { ticket: t4, code: '999999' === codeAt(st.secret, now) ? '888888' : '999999' });
  assert.equal((await f.req('POST', '/api/auth/login/2fa', { ticket: t4, code: codeAt(st.secret, Math.floor(Date.now() / 30_000)) })).status, 401);

  // Lost phone: the admin turns it off, and the password is enough again.
  assert.equal((await admin.req('DELETE', `/api/admin/users/${id}/2fa`)).status, 200);
  assert.ok((await new Client().req('POST', '/api/auth/login', { username: 'otp1', password: 'otp1-password' })).json.user);
});

test('받기 링크: visitors send files into the folder (in pieces), never see inside, and it stops when switched off', async () => {
  // Only folders, and the folder itself is never listed or downloaded through it.
  assert.equal((await admin.req('POST', '/api/shares', { path: 'CDN/a.css', receive: true })).status, 400);
  const link = (await admin.req('POST', '/api/shares', { path: '사진', receive: true, password: 'give' })).json.share;
  assert.equal(link.receive, true);
  const v = new Client();
  assert.equal((await v.req('POST', `/api/r/${link.id}/uploads`, { name: 'a.txt', size: 3 })).status, 404); // password first
  await v.req('POST', `/api/s/${link.id}/unlock`, { password: 'give' });
  const info = (await v.req('GET', `/api/s/${link.id}`)).json;
  assert.equal(info.receive, true);
  assert.equal(info.entry, undefined);
  assert.equal((await v.req('GET', `/api/s/${link.id}/list`)).status, 404);
  assert.equal((await v.req('GET', `/api/s/${link.id}/zip`)).status, 404);
  // Send a file in two pieces, with a name: it lands in a folder with that name, owned by the link's maker.
  const big = Buffer.alloc(1_500_000, 7);
  const st = (await v.req('POST', `/api/r/${link.id}/uploads`, { name: '받은.bin', size: big.length, from: '친구' })).json;
  const piece = st.chunkSize as number;
  for (let off = 0; off < big.length; off += piece) {
    const r = await v.req('PUT', `/api/r/${link.id}/uploads/${st.id}?offset=${off}`, undefined, big.subarray(off, off + piece));
    assert.equal(r.status, 200);
  }
  assert.ok(fs.existsSync(path.join(files, '사진', '친구', '받은.bin')));
  // Somebody else's upload id doesn't work through the link, nor the link's ids through the member route.
  assert.equal((await admin.req('GET', `/api/uploads/${st.id}`)).status, 404);
  const mine = (await admin.req('GET', '/api/shares')).json.shares.find((x: { id: string }) => x.id === link.id);
  assert.equal(mine.downloads, 1);
  const log = (await admin.req('GET', '/api/admin/activity?limit=20')).json.activity as { action: string; detail: string | null }[];
  assert.ok(log.some((r) => r.action === 'share-upload' && r.detail?.includes('친구')));
  // Switched off: no more.
  await admin.req('DELETE', `/api/shares/${link.id}`);
  assert.equal((await v.req('POST', `/api/r/${link.id}/uploads`, { name: 'b.txt', size: 1 })).status, 404);
  fs.rmSync(path.join(files, '사진', '친구'), { recursive: true });
});

test('the site can be installed like an app: manifest under the site name', async () => {
  const r = await fetch(base + '/manifest.webmanifest');
  assert.match(r.headers.get('content-type') ?? '', /manifest\+json/);
  const m = (await r.json()) as { name: string; start_url: string; display: string; icons: unknown[] };
  assert.equal(m.start_url, '/files');
  assert.equal(m.display, 'standalone');
  assert.equal(m.icons.length, 2);
  assert.ok(m.name);
});

test('Range requests and HTML served as text', async () => {
  fs.writeFileSync(path.join(files, '사진', 'x.html'), '<script>alert(1)</script>');
  const r = await fetch(`${base}/api/fs/file?path=${encodeURIComponent('사진/x.html')}`, { headers: { cookie: admin.cookie, range: 'bytes=0-7' } });
  assert.equal(r.status, 206);
  assert.equal(await r.text(), '<script>');
  assert.match(r.headers.get('content-type') ?? '', /text\/plain/);
  assert.match(r.headers.get('content-security-policy') ?? '', /sandbox/);
});

test('admin settings apply immediately; members cannot reach admin APIs', async () => {
  const sys = await admin.req('GET', '/api/admin/system');
  assert.equal(sys.status, 200);
  assert.ok(sys.json.disk.total > 0);

  assert.equal((await admin.req('PATCH', '/api/admin/settings', { trashDays: 0 })).status, 400);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { cdnFolder: '../x' })).status, 400);
  const r = await admin.req('PATCH', '/api/admin/settings', { siteName: '테스트 NAS', signupOpen: false, cdnEnabled: false });
  assert.equal(r.status, 200);
  assert.equal((await new Client().req('GET', '/api/me')).json.siteName, '테스트 NAS');
  // Signup closed without an invite; CDN off.
  assert.equal((await new Client().req('POST', '/api/auth/signup', { agree: true, username: 'late1', name: 'x', password: 'late-pass1' })).status, 403);
  assert.equal((await fetch(`${base}/cdn/a.css`)).status, 404);
  await admin.req('PATCH', '/api/admin/settings', { signupOpen: true, cdnEnabled: true });
  assert.equal((await fetch(`${base}/cdn/a.css`)).status, 200);

  const member = new Client();
  await member.req('POST', '/api/auth/login', { username: 'friend2', password: 'friend-pass' });
  assert.equal((await member.req('GET', '/api/admin/system')).status, 403);
  assert.equal((await member.req('PATCH', '/api/admin/settings', { signupOpen: true })).status, 403);

  // Sessions: admin can see and end the member's login.
  const list = await admin.req('GET', '/api/admin/sessions');
  const theirs = list.json.sessions.find((s: { username: string }) => s.username === 'friend2');
  assert.ok(theirs);
  assert.equal((await admin.req('DELETE', `/api/admin/sessions/${theirs.id}`)).status, 200);
  assert.equal((await member.req('GET', '/api/fs/list')).status, 401);
  assert.equal((await admin.req('POST', '/api/admin/maintenance', { action: 'cleanup' })).status, 200);
  assert.equal((await admin.req('GET', '/api/fs/list')).status, 200); // still logged in
});

test('activity log: who, what, IP and country (Cloudflare headers only trusted from Cloudflare)', async () => {
  const viaCf = { 'x-forwarded-for': '203.0.113.5, 104.16.0.1', 'cf-connecting-ip': '203.0.113.5', 'cf-ipcountry': 'KR', 'user-agent': 'TestPhone/1.0' };
  const spoof = { 'x-forwarded-for': '8.8.8.8', 'cf-connecting-ip': '1.1.1.1', 'cf-ipcountry': 'US' };
  const post = (body: unknown, h: Record<string, string>) =>
    fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...h }, body: JSON.stringify(body) });

  assert.equal((await post({ username: 'boss', password: 'wrong-pass' }, viaCf)).status, 401);
  assert.equal((await post({ username: 'nobody', password: 'wrong-pass' }, spoof)).status, 401);
  await fetch(`${base}/api/fs/file?path=${encodeURIComponent('사진/여행/메모 (1).txt')}&dl=1`, { headers: { cookie: admin.cookie } });

  const log = (await admin.req('GET', '/api/admin/activity?limit=300')).json.activity as {
    action: string; ip: string; country: string | null; ua: string | null; detail: string | null; path: string; username: string | null;
  }[];
  const viaCfFail = log.find((r) => r.action === 'login-fail' && r.username === 'boss')!;
  assert.equal(viaCfFail.ip, '203.0.113.5');
  assert.equal(viaCfFail.country, 'KR');
  assert.equal(viaCfFail.ua, 'TestPhone/1.0');
  const spoofed = log.find((r) => r.action === 'login-fail' && r.detail?.includes('nobody'))!;
  assert.equal(spoofed.ip, '8.8.8.8'); // not the faked 1.1.1.1
  assert.equal(spoofed.country, null);
  assert.ok(log.some((r) => r.action === 'download' && r.path === '사진/여행/메모 (1).txt' && r.username === 'boss'));
  assert.ok(log.some((r) => r.action === 'member-approve'));
  assert.ok(log.some((r) => r.action === 'upload'));

  const fails = (await admin.req('GET', '/api/admin/activity?kind=fail')).json.activity as { action: string }[];
  // "디스크가 거의 참" is in this group too (the test PC's disk can really be nearly full).
  assert.ok(fails.length >= 2 && fails.every((r) => r.action.endsWith('fail') || r.action === 'disk-low' || r.action === 'ip-blocked'));
  const sessions = (await admin.req('GET', '/api/admin/sessions')).json.sessions as { ip: string | null }[];
  assert.ok(sessions.every((s) => s.ip));
});

test('invite list says who used a code, and 거부 when that signup was rejected', async () => {
  const inv = await admin.req('POST', '/api/admin/invites', { days: 1, maxUses: 2 });
  const code = inv.json.invite.code as string;
  await new Client().req('POST', '/api/auth/signup', { agree: true, username: 'late2', name: '늦은친구', password: 'late-pass2', inviteCode: code });
  const late = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'late2');
  assert.equal((await admin.req('DELETE', `/api/admin/users/${late.id}`)).status, 200);
  const row = (await admin.req('GET', '/api/admin/invites')).json.invites.find((i: { code: string }) => i.code === code);
  assert.deepEqual(row.usedBy.map((u: { username: string; status: string }) => [u.username, u.status]), [['late2', 'rejected']]);
});

test('4 wrong passwords from one IP within the window block it until an admin lifts it; LAN is exempt', async () => {
  const from = (ip: string) => ({ 'x-forwarded-for': ip });
  const login = (password: string, h: Record<string, string>) =>
    fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...h }, body: JSON.stringify({ username: 'boss', password }) });

  const bad = from('198.51.100.20');
  for (let i = 1; i <= 3; i++) assert.equal((await login('wrong-pass', bad)).status, 401, `try ${i}`);
  assert.equal((await login('wrong-pass', bad)).status, 403); // 4th → blocked
  assert.equal((await login('boss-password', bad)).status, 403); // even the right password
  assert.equal((await login('boss-password', from('198.51.100.21'))).status, 200); // other IPs are fine

  const blocks = (await admin.req('GET', '/api/admin/blocks')).json.blocks as { ip: string; failures: number; usernames: string[] }[];
  const b = blocks.find((x) => x.ip === '198.51.100.20')!;
  assert.equal(b.failures, 4);
  assert.deepEqual(b.usernames, ['boss']);
  const log = (await admin.req('GET', '/api/admin/activity?kind=fail')).json.activity as { action: string }[];
  assert.ok(log.length);

  assert.equal((await admin.req('DELETE', `/api/admin/blocks/${encodeURIComponent('198.51.100.20')}`)).status, 200);
  assert.equal((await login('boss-password', bad)).status, 200);

  // LAN addresses never get blocked (owner can't lock themselves out at home).
  for (let i = 0; i < 6; i++) await login('wrong-pass', from('192.168.0.50'));
  assert.equal((await login('boss-password', from('192.168.0.50'))).status, 200);

  // Discord webhook must be a real Discord webhook address.
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { discordWebhook: 'https://example.com/hook' })).status, 400);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { discordEvents: ['nope'] })).status, 400);
});

test('per-folder permissions: look-only folder vs. own-files-only editing', async () => {
  const m = new Client();
  await m.req('POST', '/api/auth/signup', { agree: true, username: 'perm1', name: '권한', password: 'perm1-pass' });
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'perm1').id;
  await admin.req('PATCH', `/api/admin/users/${id}`, {
    status: 'active',
    folders: [
      { path: '사진', perms: ['list'] }, // names only
      { path: 'CDN', perms: ['list', 'open', 'download', 'upload', 'edit', 'delete', 'share'], ownOnly: true },
    ],
  });
  assert.equal((await m.req('POST', '/api/auth/login', { username: 'perm1', password: 'perm1-pass' })).status, 200);

  const root = await m.req('GET', '/api/fs/list');
  assert.deepEqual(root.json.entries.map((e: { name: string }) => e.name).sort(), ['CDN', '사진']);
  const photos = await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진/여행'));
  assert.equal(photos.status, 200);
  assert.deepEqual(photos.json.perms, ['list']);
  const memo = encodeURIComponent('사진/여행/메모 (1).txt');
  assert.equal((await m.req('GET', `/api/fs/file?path=${memo}`)).status, 403); // can't open
  assert.equal((await m.req('GET', `/api/fs/file?path=${memo}&dl=1`)).status, 403); // can't download
  assert.equal((await m.req('POST', '/api/fs/zip', { paths: ['사진/여행'] })).status, 403);
  assert.equal((await m.req('POST', '/api/uploads', { dir: '사진', name: 'x.txt', size: 3 })).status, 403);
  assert.equal((await m.req('POST', '/api/fs/mkdir', { path: '사진', name: 'x' })).status, 403);
  assert.equal((await m.req('POST', '/api/shares', { path: '사진/여행' })).status, 403);
  assert.equal((await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('비밀'))).status, 404); // not given at all

  // CDN: upload, then only their own file can be renamed / deleted.
  const up = await m.req('POST', '/api/uploads', { dir: 'CDN', name: 'mine.txt', size: 0 });
  assert.equal(up.status, 201);
  const cdn = await m.req('GET', '/api/fs/list?path=CDN');
  const mineFlags = Object.fromEntries(cdn.json.entries.map((e: { name: string; mine: boolean }) => [e.name, e.mine]));
  assert.equal(mineFlags['mine.txt'], true);
  assert.equal(mineFlags['a.css'], false);
  assert.equal((await m.req('POST', '/api/fs/rename', { path: 'CDN/a.css', name: 'b.css' })).status, 403);
  assert.equal((await m.req('POST', '/api/fs/delete', { paths: ['CDN/a.css'] })).status, 403);
  assert.equal((await m.req('POST', '/api/fs/rename', { path: 'CDN/mine.txt', name: 'mine2.txt' })).status, 200);
  assert.equal((await m.req('POST', '/api/fs/mkdir', { path: 'CDN', name: '내 폴더' })).status, 201);
  assert.equal((await m.req('POST', '/api/fs/move', { paths: ['CDN/mine2.txt'], to: 'CDN/내 폴더' })).status, 200);
  assert.equal((await m.req('POST', '/api/shares', { path: 'CDN/내 폴더' })).status, 201);
  assert.equal((await m.req('GET', '/api/shares')).json.shares.length, 1); // only their own links
  assert.equal((await m.req('POST', '/api/fs/delete', { paths: ['CDN/내 폴더'] })).status, 200); // folder with only their files
  // Their own trash: only what they deleted, and they can put it back (it is theirs again).
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: 'CDN', name: '관리자것' })).status, 201);
  assert.equal((await admin.req('POST', '/api/fs/delete', { paths: ['CDN/관리자것'] })).status, 200);
  const bin = (await m.req('GET', '/api/trash')).json.items;
  assert.deepEqual(bin.map((t: { originalPath: string }) => t.originalPath), ['CDN/내 폴더']);
  const theirs = (await admin.req('GET', '/api/trash')).json.items.find((t: { originalPath: string }) => t.originalPath === 'CDN/관리자것');
  assert.deepEqual((await m.req('POST', '/api/trash/restore', { ids: [theirs.id] })).json.paths, []); // not theirs
  assert.equal((await m.req('POST', '/api/trash/purge', { all: true })).json.purged, 1); // empties only their own
  assert.ok((await admin.req('GET', '/api/trash')).json.items.some((t: { id: string }) => t.id === theirs.id));
  assert.equal((await m.req('POST', '/api/fs/mkdir', { path: 'CDN', name: '또 폴더' })).status, 201);
  assert.equal((await m.req('POST', '/api/fs/delete', { paths: ['CDN/또 폴더'] })).status, 200);
  const again = (await m.req('GET', '/api/trash')).json.items[0];
  assert.equal((await m.req('POST', '/api/trash/restore', { ids: [again.id] })).status, 200);
  const back = (await m.req('GET', '/api/fs/list?path=CDN')).json.entries.find((e: { name: string }) => e.name === '또 폴더');
  assert.equal(back.mine, true);
  // Not where they can't put things any more.
  assert.equal((await m.req('POST', '/api/fs/delete', { paths: ['CDN/또 폴더'] })).status, 200);
  await admin.req('PATCH', `/api/admin/users/${id}`, { folders: [{ path: 'CDN', perms: ['list', 'open'] }] });
  const locked = (await m.req('GET', '/api/trash')).json.items[0];
  assert.equal((await m.req('POST', '/api/trash/restore', { ids: [locked.id] })).status, 403);
});

test('groups: combined permissions, hidden sub-folders, personal grant wins, invite joins a group', async () => {
  const fam = (await admin.req('POST', '/api/admin/groups', { name: '가족' })).json.group;
  const fri = (await admin.req('POST', '/api/admin/groups', { name: '친구' })).json.group;
  assert.equal((await admin.req('POST', '/api/admin/groups', { name: '가족' })).status, 409);
  await admin.req('PATCH', `/api/admin/groups/${fam.id}`, { folders: [{ path: '사진', perms: ['list', 'open'] }, { path: '사진/여행', perms: [] }] });
  await admin.req('PATCH', `/api/admin/groups/${fri.id}`, { folders: [{ path: '사진', perms: ['list', 'download'] }] });

  // Invite that puts the new member into 가족.
  const inv = (await admin.req('POST', '/api/admin/invites', { days: 1, maxUses: 1, groups: [fam.id] })).json.invite;
  assert.deepEqual(inv.groups.map((g: { name: string }) => g.name), ['가족']);
  const m = new Client();
  await m.req('POST', '/api/auth/signup', { agree: true, username: 'grp1', name: '그룹회원', password: 'grp1-pass', inviteCode: inv.code });
  const u = (await admin.req('GET', '/api/admin/users')).json.users.find((x: { username: string }) => x.username === 'grp1');
  assert.deepEqual(u.groups.map((g: { name: string }) => g.name), ['가족']);
  await admin.req('PATCH', `/api/admin/users/${u.id}`, { status: 'active', groups: [fam.id, fri.id] });
  await m.req('POST', '/api/auth/login', { username: 'grp1', password: 'grp1-pass' });

  // 가족 (list+open) + 친구 (list+download) on 사진 → list, open, download.
  const me = (await m.req('GET', '/api/me')).json.user;
  assert.deepEqual(me.grants.find((g: { path: string }) => g.path === '사진').perms.sort(), ['download', 'list', 'open']);
  const photos = await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진'));
  assert.ok(!photos.json.entries.some((e: { name: string }) => e.name === '여행')); // hidden sub-folder
  assert.equal((await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진/여행'))).status, 404);
  const found = (await m.req('GET', '/api/fs/search?q=' + encodeURIComponent('메모'))).json.entries as { path: string }[];
  assert.ok(found.length > 0 && found.every((e) => !e.path.startsWith('사진/여행')));
  assert.equal((await m.req('GET', '/api/fs/file?path=' + encodeURIComponent('사진/x.html') + '&dl=1')).status, 200);

  // A personal grant for the same folder wins over the groups.
  await admin.req('PATCH', `/api/admin/users/${u.id}`, { folders: [{ path: '사진', perms: ['list'] }] });
  assert.equal((await m.req('GET', '/api/fs/file?path=' + encodeURIComponent('사진/x.html') + '&dl=1')).status, 403);

  // A sub-folder of its own: only that folder shows at the top.
  await admin.req('PATCH', `/api/admin/users/${u.id}`, { folders: [], groups: [] });
  await admin.req('PATCH', `/api/admin/users/${u.id}`, { folders: [{ path: '사진/여행', perms: ['list', 'open'] }] });
  const root = await m.req('GET', '/api/fs/list');
  assert.deepEqual(root.json.entries.map((e: { path: string }) => e.path), ['사진/여행']);
  assert.equal((await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진'))).status, 404);

  assert.equal((await admin.req('DELETE', `/api/admin/groups/${fri.id}`)).status, 200);
  assert.deepEqual((await admin.req('GET', '/api/admin/groups')).json.groups.map((g: { name: string }) => g.name), ['가족']);
});

test('limits: daily download amount, member upload quota, folder size cap; usage and own activity', async () => {
  const m = new Client();
  await m.req('POST', '/api/auth/signup', { agree: true, username: 'lim1', name: '제한', password: 'lim1-pass' });
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'lim1').id;
  fs.writeFileSync(path.join(files, 'CDN', 'big.bin'), Buffer.alloc(8 * 1024));
  await admin.req('PATCH', `/api/admin/users/${id}`, {
    status: 'active',
    folders: [{ path: 'CDN', perms: ['list', 'open', 'download', 'zip', 'upload'] }],
    downloadDailyGB: 10 / 1024 / 1024, // 10 KB a day
    uploadQuotaGB: 4 / 1024 / 1024, // 4 KB in total
  });
  await m.req('POST', '/api/auth/login', { username: 'lim1', password: 'lim1-pass' });

  assert.equal((await m.req('GET', '/api/fs/file?path=CDN/big.bin&dl=1')).status, 200); // 8 KB
  const second = await m.req('GET', '/api/fs/file?path=CDN/big.bin&dl=1'); // 16 KB > 10 KB
  assert.equal(second.status, 429);
  assert.match(second.json.error, /하루에 내려받을 수 있는 양/);
  assert.equal((await m.req('POST', '/api/fs/zip', { paths: ['CDN/big.bin'] })).status, 429);
  // A folder counts in full, however deep: 3 KB buried 5 folders down still goes over what is left today.
  fs.mkdirSync(path.join(files, 'CDN', 'deep', 'a', 'b', 'c', 'd'), { recursive: true });
  fs.writeFileSync(path.join(files, 'CDN', 'deep', 'a', 'b', 'c', 'd', 'x.bin'), Buffer.alloc(3 * 1024));
  assert.equal((await m.req('POST', '/api/fs/zip', { paths: ['CDN/deep'] })).status, 429);
  fs.rmSync(path.join(files, 'CDN', 'deep'), { recursive: true });
  assert.equal((await m.req('GET', '/api/fs/file?path=CDN/big.bin')).status, 200); // opening isn't limited
  // Ranges count by the bytes they send: "all but the first byte" no longer slips past the limit.
  const ranged = (range: string) => fetch(`${base}/api/fs/file?path=CDN/big.bin&dl=1`, { headers: { cookie: m.cookie, range } });
  assert.equal((await ranged('bytes=1-')).status, 429);
  assert.equal((await ranged('bytes=1-1000')).status, 206); // 1000 bytes still fit (8192 + 1000 ≤ 10240)
  assert.equal((await ranged('bytes=2000-3999')).status, 429);

  assert.equal((await m.req('POST', '/api/uploads', { dir: 'CDN', name: 'a.txt', size: 3000 })).status, 201);
  // Only finished uploads count, so starting a second one is still fine.
  const over = await m.req('POST', '/api/uploads', { dir: 'CDN', name: 'b.txt', size: 3000 });
  assert.equal(over.status, 201);
  const usage = (await m.req('GET', '/api/me/usage')).json;
  assert.equal(usage.downloadToday, 8 * 1024 + 1000);
  assert.equal(usage.downloadLimit, 10 * 1024);
  assert.equal(usage.uploadQuota, 4 * 1024);

  // Finish one 3 KB upload → the next 3 KB is over the 4 KB quota.
  const up = await m.req('POST', '/api/uploads', { dir: 'CDN', name: 'c.txt', size: 3 * 1024 });
  await m.req('PUT', `/api/uploads/${up.json.id}?offset=0`, undefined, Buffer.alloc(3 * 1024, 1));
  assert.equal((await m.req('GET', '/api/me/usage')).json.uploaded, 3 * 1024);
  const quota = await m.req('POST', '/api/uploads', { dir: 'CDN', name: 'd.txt', size: 3 * 1024 });
  assert.equal(quota.status, 507);
  assert.match(quota.json.error, /올릴 수 있는 양/);

  // Folder cap applies to admins too.
  await admin.req('PATCH', '/api/admin/settings', { folderQuotas: { CDN: 20 / 1024 / 1024 } }); // 20 KB
  const cap = await admin.req('POST', '/api/uploads', { dir: 'CDN', name: 'e.bin', size: 50 * 1024 });
  assert.equal(cap.status, 507);
  assert.match(cap.json.error, /'CDN' 폴더는/);
  // Renaming a folder takes its size cap along.
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: '', name: '상자' })).status, 201);
  await admin.req('PATCH', '/api/admin/settings', { folderQuotas: { 상자: 1 } });
  assert.equal((await admin.req('POST', '/api/fs/rename', { path: '상자', name: '상자2' })).status, 200);
  assert.deepEqual((await admin.req('GET', '/api/admin/settings')).json.settings.folderQuotas, { 상자2: 1 });
  // The CDN folder itself: settings only. No rename, move or delete, even for an admin.
  assert.equal((await admin.req('POST', '/api/fs/rename', { path: 'CDN', name: 'CDN2' })).status, 403);
  assert.equal((await admin.req('POST', '/api/fs/move', { paths: ['CDN'], to: '상자2' })).status, 403);
  assert.equal((await admin.req('POST', '/api/fs/delete', { paths: ['CDN'] })).status, 403);
  assert.equal((await admin.req('GET', '/api/fs/list?path=')).json.entries.find((e: { name: string }) => e.name === 'CDN').locked, true);
  // Moving into a capped folder is checked like an upload for members; admins may go over.
  await admin.req('PATCH', `/api/admin/users/${id}`, {
    folders: [
      { path: 'CDN', perms: ['list', 'open', 'download', 'zip', 'upload', 'edit', 'delete'] }, // taking it out of CDN needs delete there
      { path: '상자2', perms: ['list', 'open', 'upload', 'edit'] },
    ],
  });
  await admin.req('PATCH', '/api/admin/settings', { folderQuotas: { 상자2: 4 / 1024 / 1024 } }); // 4 KB
  const tooBig = await m.req('POST', '/api/fs/move', { paths: ['CDN/big.bin'], to: '상자2' }); // 8 KB
  assert.equal(tooBig.status, 507);
  assert.match(tooBig.json.error, /'상자2' 폴더는/);
  assert.equal((await admin.req('POST', '/api/fs/move', { paths: ['CDN/big.bin'], to: '상자2' })).status, 200);
  assert.equal((await admin.req('POST', '/api/fs/move', { paths: ['상자2/big.bin'], to: 'CDN' })).status, 200);
  await admin.req('PATCH', '/api/admin/settings', { folderQuotas: {} });
  // A member change with one wrong value changes nothing.
  assert.equal((await admin.req('PATCH', `/api/admin/users/${id}`, { name: '바뀜', downloadDailyGB: 'many' })).status, 400);
  assert.equal((await admin.req('GET', '/api/admin/users')).json.users.find((u: { id: number }) => u.id === id).name, '제한');
  // 최근 파일 is kept for a minute, but a new file shows at once.
  const before = (await admin.req('GET', '/api/fs/recent')).json.entries.length;
  const fresh = await admin.req('POST', '/api/uploads', { dir: 'CDN', name: 'fresh.txt', size: 2 });
  await admin.req('PUT', `/api/uploads/${fresh.json.id}?offset=0`, undefined, Buffer.from('hi'));
  const recent = (await admin.req('GET', '/api/fs/recent')).json.entries;
  assert.equal(recent[0].name, 'fresh.txt');
  assert.ok(recent.length >= before);

  const mine = (await m.req('GET', '/api/me/activity')).json.activity as { action: string; userId: number }[];
  assert.ok(mine.length && mine.every((r) => r.userId === id));
  assert.ok(mine.some((r) => r.action === 'download') && mine.some((r) => r.action === 'upload'));
});

test("a deleted member's id is never given to a new member (no inherited log or files)", async () => {
  const signup = (u: string) =>
    fetch(base + '/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.77' }, // its own IP (signup limit)
      body: JSON.stringify({ agree: true, username: u, name: u, password: 'reuse-pass1' }),
    });
  await signup('reuse1');
  const first = (await admin.req('GET', '/api/admin/users')).json.users.find((x: { username: string }) => x.username === 'reuse1');
  await admin.req('DELETE', `/api/admin/users/${first.id}`);
  await signup('reuse2');
  const second = (await admin.req('GET', '/api/admin/users')).json.users.find((x: { username: string }) => x.username === 'reuse2');
  assert.ok(second.id > first.id);
  const log = (await admin.req('GET', `/api/admin/activity?user=${first.id}`)).json.activity as { name: string }[];
  assert.ok(log.length && log.every((r) => r.name === '(삭제된 회원)'));
});

test('speed limits: member downloads and uploads are paced; per-member "no limit"; admins never limited', async () => {
  fs.writeFileSync(path.join(files, 'CDN', 'speed.bin'), Buffer.alloc(200 * 1024));
  const m = new Client();
  await fetch(base + '/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.88' },
    body: JSON.stringify({ agree: true, username: 'speed1', name: 'speed1', password: 'speed1-pass' }),
  });
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'speed1').id;
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active', folders: [{ path: 'CDN', perms: ['list', 'open', 'download', 'upload'] }] });
  await m.req('POST', '/api/auth/login', { username: 'speed1', password: 'speed1-pass' });
  await admin.req('PATCH', '/api/admin/settings', { speedDownloadMBps: 0.1, speedUploadMBps: 0.1 }); // ~100 KB/s

  const timed = async (f: () => Promise<unknown>) => {
    const t = Date.now();
    await f();
    return Date.now() - t;
  };
  const get = (c: Client) => fetch(`${base}/api/fs/file?path=CDN/speed.bin&dl=1`, { headers: { cookie: c.cookie } }).then((r) => r.arrayBuffer());
  const slow = await timed(() => get(m));
  assert.ok(slow >= 1300, `200 KB at 100 KB/s took ${slow} ms`);
  assert.ok((await timed(() => get(admin))) < 1000); // admins aren't limited
  assert.ok((await timed(() => fetch(`${base}/api/fs/file?path=CDN/speed.bin`, { headers: { cookie: m.cookie } }).then((r) => r.arrayBuffer()))) < 1000); // opening isn't limited

  const up = await m.req('POST', '/api/uploads', { dir: 'CDN', name: 'up.bin', size: 150 * 1024 });
  const upTime = await timed(() => m.req('PUT', `/api/uploads/${up.json.id}?offset=0`, undefined, Buffer.alloc(150 * 1024)));
  assert.ok(upTime >= 900, `150 KB upload took ${upTime} ms`);

  await admin.req('PATCH', `/api/admin/users/${id}`, { speedDownMBps: 0 }); // this person: no limit
  assert.ok((await timed(() => get(m))) < 1000);
  assert.equal((await m.req('GET', '/api/me/usage')).json.speedDown, null);
  await admin.req('PATCH', '/api/admin/settings', { speedDownloadMBps: 0, speedUploadMBps: 0 });
});

test('terms: agree to sign up; a new version must be agreed before using the site; members can withdraw', async () => {
  const legal = (await fetch(base + '/api/legal').then((r) => r.json())) as { terms: string; privacy: string; version: number };
  assert.match(legal.terms, /이용약관/);
  assert.match(legal.privacy, /개인정보 보호책임자/);
  const v1 = legal.version;

  const signup = (body: Record<string, unknown>) =>
    fetch(base + '/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.99' },
      body: JSON.stringify(body),
    });
  assert.equal((await signup({ username: 'terms1', name: 't', password: 'terms1-pass' })).status, 400); // no agreement
  assert.equal((await signup({ username: 'terms1', name: 't', password: 'terms1-pass', agree: true })).status, 201);
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'terms1').id;
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active', folders: [{ path: 'CDN', perms: ['list'] }] });
  const m = new Client();
  await m.req('POST', '/api/auth/login', { username: 'terms1', password: 'terms1-pass' });
  assert.equal((await m.req('GET', '/api/fs/list?path=CDN')).status, 200);

  // The admin changes the terms and asks everyone to agree again.
  await admin.req('PATCH', '/api/admin/settings', { legalOperator: '홍길동', legalContact: 'help@example.com', bumpLegalVersion: true });
  const me = (await m.req('GET', '/api/me')).json.user;
  assert.equal(me.needsConsent, true);
  const blocked = await m.req('GET', '/api/fs/list?path=CDN');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.consent, true);
  assert.equal((await admin.req('GET', '/api/fs/list')).status, 200); // admins aren't asked
  assert.equal((await m.req('POST', '/api/me/consent', { version: v1 })).status, 409); // agreed to the old text
  assert.equal((await m.req('POST', '/api/me/consent', { version: v1 + 1 })).status, 200);
  assert.equal((await m.req('GET', '/api/fs/list?path=CDN')).status, 200);
  assert.match((await fetch(base + '/api/legal').then((r) => r.json())).privacy, /help@example\.com/);
  // 시행일: picked by hand, kept on a plain save, and wins over 'today' when picked in the same bump.
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { legalDate: '2026-13-40' })).status, 400);
  await admin.req('PATCH', '/api/admin/settings', { legalDate: '2026-01-02' });
  assert.match((await fetch(base + '/api/legal').then((r) => r.json())).terms, /2026-01-02/);
  await admin.req('PATCH', '/api/admin/settings', { legalDate: '2026-03-04', bumpLegalVersion: true });
  assert.match((await fetch(base + '/api/legal').then((r) => r.json())).terms, /2026-03-04/);
  assert.equal((await m.req('POST', '/api/me/consent', { version: v1 + 2 })).status, 200);

  // Withdrawal needs the password.
  assert.equal((await m.req('POST', '/api/me/withdraw', { password: 'nope' })).status, 400);
  assert.equal((await m.req('POST', '/api/me/withdraw', { password: 'terms1-pass' })).status, 200);
  assert.equal((await m.req('GET', '/api/me')).json.user, null);
  assert.ok(!(await admin.req('GET', '/api/admin/users')).json.users.some((u: { username: string }) => u.username === 'terms1'));
  assert.equal((await admin.req('POST', '/api/me/withdraw', { password: 'boss-password' })).status, 400); // admins can't
});

test('e-mail verification: 8-digit code on the signup screen, approval only after, existing members add one', async () => {
  const mailDir = path.join(tmp, 'mail');
  const lastCode = (to: string) => {
    const mails = fs.readdirSync(mailDir).sort().map((f) => JSON.parse(fs.readFileSync(path.join(mailDir, f), 'utf8')) as { to: string; text: string });
    const m = mails.filter((x) => x.to === to).pop()!;
    return /인증 코드: (\d{4}) (\d{4})/.exec(m.text)!.slice(1).join('');
  };
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { emailVerification: true })).status, 200);
  assert.equal((await fetch(base + '/api/me').then((r) => r.json())).emailRequired, true);

  const post = (url: string, body: unknown) =>
    fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.120' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  assert.equal((await post('/api/auth/signup', { agree: true, username: 'mail1', name: '메일', password: 'mail1-pass' })).status, 400); // e-mail needed
  const s = await post('/api/auth/signup', { agree: true, username: 'mail1', name: '메일', password: 'mail1-pass', email: 'Mail1@Example.com' });
  assert.equal(s.status, 201);
  assert.equal(s.json.emailSent, true);
  const code = lastCode('mail1@example.com');
  assert.match(code, /^\d{8}$/);

  // Can't log in or be approved before confirming.
  const login = await post('/api/auth/login', { username: 'mail1', password: 'mail1-pass' });
  assert.equal(login.status, 403);
  assert.equal(login.json.emailUnverified, true);
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'mail1').id;
  assert.equal((await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active' })).status, 400);

  const wrong = code === '00000000' ? '11111111' : '00000000';
  const bad = await post('/api/auth/verify', { username: 'mail1', code: wrong });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /4번 더/);
  assert.equal((await post('/api/auth/verify', { username: 'mail1', code: `${code.slice(0, 4)} ${code.slice(4)}` })).status, 200);
  assert.equal((await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active' })).status, 200);
  assert.equal((await post('/api/auth/login', { username: 'mail1', password: 'mail1-pass' })).status, 200);
  // Someone else can't take that address.
  assert.equal((await post('/api/auth/signup', { agree: true, username: 'mail2', name: 'x', password: 'mail2-pass', email: 'mail1@example.com' })).status, 409);

  // An existing member without an e-mail is asked for one before anything else.
  const old = new Client();
  await old.req('POST', '/api/auth/login', { username: 'friend2', password: 'friend-pass' });
  // (Terms changed in an earlier test: that screen comes first.)
  const v = (await fetch(base + '/api/legal').then((r) => r.json())).version;
  await old.req('POST', '/api/me/consent', { version: v });
  const blocked = await old.req('GET', '/api/fs/list');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.emailRequired, true);
  assert.equal((await old.req('POST', '/api/me/email', { email: 'friend2@example.com' })).status, 200);
  assert.equal((await old.req('POST', '/api/me/email/verify', { code: lastCode('friend2@example.com') })).status, 200);
  assert.equal((await old.req('GET', '/api/fs/list')).status, 200);

  // A deleted account's e-mail may sign up again under another id; the admin is told it was used before.
  assert.equal((await admin.req('DELETE', `/api/admin/users/${id}`)).status, 200);
  assert.equal((await post('/api/auth/signup', { agree: true, username: 'mail1', name: 'x', password: 'mail1-pass', email: 'mail1@example.com' })).status, 403);
  assert.equal((await post('/api/auth/signup', { agree: true, username: 'mail3', name: '다시', password: 'mail3-pass', email: 'MAIL1@example.com' })).status, 201);
  const back = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'mail3');
  assert.deepEqual(back.pastAccounts.map((g: { username: string; how: string }) => [g.username, g.how]), [['mail1', 'deleted']]);
  assert.deepEqual((await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'friend2').pastAccounts, []);

  await admin.req('PATCH', '/api/admin/settings', { emailVerification: false });
});

test('컨테이너: own folder with a size cap, private to its member, kept when the account goes', async () => {
  const a = new Client();
  const b = new Client();
  for (const [c, name] of [[a, 'boxa'], [b, 'boxb']] as const) {
    await fetch(base + '/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.140' },
      body: JSON.stringify({ agree: true, username: name, name, password: `${name}-password` }),
    });
    const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === name).id;
    assert.equal((await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active' })).status, 200);
    assert.equal((await c.req('POST', '/api/auth/login', { username: name, password: `${name}-password` })).status, 200);
  }
  const me = (await a.req('GET', '/api/me')).json.user;
  assert.equal(me.container, '컨테이너/boxa');
  assert.equal(me.containerQuota, 16 * 1024 ** 3);
  assert.ok(fs.statSync(path.join(files, '컨테이너', 'boxa')).isDirectory());

  // Not mixed into 스토리지 (for the admin either); everything is allowed inside.
  assert.deepEqual((await a.req('GET', '/api/fs/list')).json.entries, []);
  assert.ok(!(await admin.req('GET', '/api/fs/list')).json.entries.some((e: { name: string }) => e.name === '컨테이너'));
  assert.ok((await admin.req('GET', '/api/fs/list?path=' + encodeURIComponent('컨테이너'))).json.entries.some((e: { name: string }) => e.name === 'boxa'));
  assert.equal((await a.req('POST', '/api/fs/mkdir', { path: '컨테이너/boxa', name: '자료' })).status, 201);
  assert.equal((await a.req('POST', '/api/fs/newfile', { path: '컨테이너/boxa/자료', name: '메모.txt' })).status, 201);
  assert.equal((await a.req('POST', '/api/fs/rename', { path: '컨테이너/boxa/자료/메모.txt', name: '메모2.txt' })).status, 200);
  assert.equal((await a.req('POST', '/api/shares', { path: '컨테이너/boxa/자료/메모2.txt' })).status, 201);

  // Search stays inside what each person may see: a's 컨테이너 is found by a and the admin, never by b.
  const find = async (c: Client, q: string) => ((await c.req('GET', '/api/fs/search?q=' + encodeURIComponent(q))).json.entries as { path: string }[]).map((e) => e.path);
  assert.deepEqual(await find(a, '메모2'), ['컨테이너/boxa/자료/메모2.txt']);
  assert.deepEqual(await find(b, '메모2'), []);
  assert.deepEqual(await find(b, 'boxa'), []);
  assert.ok((await find(admin, '메모2')).includes('컨테이너/boxa/자료/메모2.txt'));
  // Wildcards, several words, first consonants.
  assert.deepEqual(await find(a, '*.txt'), ['컨테이너/boxa/자료/메모2.txt']);
  assert.deepEqual(await find(a, '메모?.txt'), ['컨테이너/boxa/자료/메모2.txt']);
  assert.deepEqual(await find(a, '메모?'), []);
  assert.deepEqual(await find(a, 'txt 메모'), ['컨테이너/boxa/자료/메모2.txt']);
  assert.deepEqual(await find(a, 'txt 없는말'), []);
  assert.deepEqual(await find(a, 'ㅈㄹ'), ['컨테이너/boxa/자료']);
  assert.equal((await a.req('GET', '/api/fs/search?q=' + encodeURIComponent('메모2'))).json.more, null);
  // A pattern built to make a regular expression crawl answers at once (it is matched by hand).
  assert.equal((await a.req('POST', '/api/fs/newfile', { path: '컨테이너/boxa', name: 'a'.repeat(150) + '.log' })).status, 201);
  const t0 = Date.now();
  assert.deepEqual(await find(a, '*a'.repeat(40) + '*b'), []);
  assert.ok(Date.now() - t0 < 2000, 'wildcard search must not hang');
  assert.deepEqual(await find(a, 'a*a.log'), ['컨테이너/boxa/' + 'a'.repeat(150) + '.log']);
  assert.equal((await a.req('POST', '/api/fs/delete', { paths: ['컨테이너/boxa/' + 'a'.repeat(150) + '.log'] })).status, 200);
  const stats = (await a.req('GET', '/api/server/stats')).json;
  // Members learn only how long it has been up; the disk, CPU and memory are the admins'.
  assert.ok(stats.uptime >= 0 && stats.osUptime > 0);
  assert.deepEqual(Object.keys(stats).sort(), ['osUptime', 'uptime', 'version']);
  assert.equal((await a.req('GET', '/api/fs/usage')).status, 403);
  assert.ok((await admin.req('GET', '/api/server/stats')).json.memTotal > 0);
  assert.ok((await admin.req('GET', '/api/fs/usage')).json.total > 0);

  // Not the container itself, not anyone else's, and the other member can't see in.
  assert.equal((await a.req('POST', '/api/fs/rename', { path: '컨테이너/boxa', name: 'x' })).status, 403);
  assert.equal((await a.req('POST', '/api/fs/delete', { paths: ['컨테이너/boxa'] })).status, 403);
  assert.equal((await a.req('GET', '/api/fs/list?path=' + encodeURIComponent('컨테이너'))).status, 404);
  assert.equal((await b.req('GET', '/api/fs/list?path=' + encodeURIComponent('컨테이너/boxa'))).status, 404);
  assert.equal((await b.req('POST', '/api/fs/newfile', { path: '컨테이너/boxa', name: 'x.txt' })).status, 404);
  // The admin sees all of them.
  assert.equal((await admin.req('GET', '/api/fs/list?path=' + encodeURIComponent('컨테이너/boxa/자료'))).json.entries.length, 1);

  // Size cap: 16GB by default, the admin can change it or lift it.
  const start = (size: number) => a.req('POST', '/api/uploads', { dir: '컨테이너/boxa', name: 'big.bin', size });
  assert.equal((await start(17 * 1024 ** 3)).status, 507);
  assert.equal((await admin.req('PATCH', `/api/admin/users/${me.id}`, { containerQuotaGB: 0.001 })).status, 200);
  assert.equal((await start(2 * 1024 ** 2)).status, 507);
  // Two uploads that each fit, started side by side: the cap still holds, the one that finishes second is turned away.
  const one = await start(700_000);
  const two = await start(700_000);
  assert.equal(one.status, 201);
  assert.equal(two.status, 201);
  const sent = await a.req('PUT', `/api/uploads/${one.json.id}?offset=0`, undefined, Buffer.alloc(700_000, 1));
  assert.equal(sent.json.complete, true);
  const late = await a.req('PUT', `/api/uploads/${two.json.id}?offset=0`, undefined, Buffer.alloc(700_000, 1));
  assert.equal(late.status, 507);
  assert.match(late.json.error, /컨테이너는/);
  assert.equal((await a.req('GET', `/api/uploads/${two.json.id}`)).status, 404);
  assert.equal((await a.req('GET', '/api/me/usage')).json.container.used, 700_000);
  // A folder dropped by the admin lands in sub-folders of the 컨테이너: the same cap applies there.
  assert.equal((await admin.req('POST', '/api/uploads', { dir: '', sub: ['컨테이너', 'boxa', '새로'], name: 'x.bin', size: 700_000 })).status, 507);
  assert.equal((await admin.req('PATCH', `/api/admin/users/${me.id}`, { containerQuotaGB: null })).status, 200);
  assert.equal((await a.req('GET', '/api/me')).json.user.containerQuota, 16 * 1024 ** 3);
  assert.equal((await a.req('GET', '/api/me/usage')).json.container.path, '컨테이너/boxa');
  // The log can be narrowed to one exact action.
  const onlyNew = (await admin.req('GET', '/api/admin/activity?action=mkdir')).json.activity;
  assert.ok(onlyNew.length && onlyNew.every((r: { action: string }) => r.action === 'mkdir'));

  // The top admin (the account made at setup) has no cap on their own 컨테이너.
  assert.equal((await admin.req('GET', '/api/me')).json.user.containerQuota, null);
  // 컨테이너 can't be handed out as a folder: it isn't offered, and a grant on it does nothing.
  assert.ok(!(await admin.req('GET', '/api/admin/folders')).json.folders.includes('컨테이너'));
  const bId = (await b.req('GET', '/api/me')).json.user.id;
  assert.equal((await admin.req('PATCH', `/api/admin/users/${bId}`, { folders: [{ path: '컨테이너', perms: ['list', 'open', 'download'] }] })).status, 200);
  assert.equal((await b.req('GET', '/api/fs/list?path=' + encodeURIComponent('컨테이너/boxa'))).status, 404);
  // Something moved into a 컨테이너 leaves other people's links behind.
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: '', name: '옮길것' })).status, 201);
  const pub = (await admin.req('POST', '/api/shares', { path: '옮길것' })).json.share.id;
  assert.equal((await admin.req('POST', '/api/fs/move', { paths: ['옮길것'], to: '컨테이너/boxa' })).status, 200);
  assert.equal((await new Client().req('GET', `/api/s/${pub}`)).status, 404);
  // Their own link works while the account is there; something of theirs sits in the trash.
  const mine = (await a.req('POST', '/api/shares', { path: '컨테이너/boxa' })).json.share.id;
  assert.equal((await new Client().req('GET', `/api/s/${mine}`)).status, 200);
  assert.equal((await a.req('POST', '/api/fs/delete', { paths: ['컨테이너/boxa/옮길것'] })).status, 200);

  // Account removed: the files stay for the admin under a name a new "boxa" can't inherit.
  assert.equal((await admin.req('DELETE', `/api/admin/users/${me.id}`)).status, 200);
  assert.ok(!fs.existsSync(path.join(files, '컨테이너', 'boxa')));
  const kept = fs.readdirSync(path.join(files, '컨테이너')).filter((n) => n.startsWith('boxa '));
  assert.equal(kept.length, 1);
  assert.ok(fs.existsSync(path.join(files, '컨테이너', kept[0], '자료', '메모2.txt')));
  // Nothing still points at the live name: the link is dead and the trash goes back to the put-away folder.
  assert.equal((await new Client().req('GET', `/api/s/${mine}`)).status, 404);
  const binned = (await admin.req('GET', '/api/trash')).json.items.find((t: { originalPath: string }) => t.originalPath.endsWith('/옮길것'));
  assert.equal(binned.originalPath, `컨테이너/${kept[0]}/옮길것`);

  // A member who was deleted (or left) can't sign up again; a signup that was only turned down can.
  const again = (u: string, ip: string) =>
    fetch(base + '/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': ip },
      body: JSON.stringify({ agree: true, username: u, name: u, password: 'again-pass1' }),
    });
  const no = await again('boxa', '192.0.2.91');
  assert.equal(no.status, 403);
  assert.match(((await no.json()) as { error: string }).error, /아이디는 다시 쓸 수 없어요/);
  assert.equal((await again('terms1', '192.0.2.92')).status, 403); // withdrew earlier
  assert.ok((await again('reuse1', '192.0.2.93')).status < 300); // was only rejected

  // 최고관리자: the account from setup. Other admins can't touch it or hand out the admin role.
  assert.equal((await admin.req('GET', '/api/me')).json.user.top, true);
  const bossId = (await admin.req('GET', '/api/me')).json.user.id;
  assert.equal((await admin.req('PATCH', `/api/admin/users/${bId}`, { role: 'admin' })).status, 200);
  assert.equal((await b.req('GET', '/api/me')).json.user.top, false);
  assert.equal((await b.req('PATCH', `/api/admin/users/${bossId}`, { name: 'x' })).status, 403);
  assert.equal((await b.req('PATCH', `/api/admin/users/${bossId}`, { password: 'hijack-pass1' })).status, 403);
  assert.equal((await b.req('DELETE', `/api/admin/users/${bossId}`)).status, 403);
  assert.equal((await b.req('PATCH', `/api/admin/users/${bossId}`, { top: true })).status, 403);
  const other = (await admin.req('GET', '/api/admin/users')).json.users.find((x: { username: string }) => x.username === 'reuse2');
  assert.equal((await b.req('PATCH', `/api/admin/users/${other.id}`, { role: 'admin' })).status, 403);
  assert.equal((await b.req('PATCH', `/api/admin/users/${other.id}`, { name: '바꿈' })).status, 200); // ordinary admin work is fine
  // The seat can be handed over, and back.
  assert.equal((await admin.req('PATCH', `/api/admin/users/${bId}`, { top: true })).status, 200);
  assert.equal((await b.req('GET', '/api/me')).json.user.top, true);
  assert.equal((await admin.req('GET', '/api/me')).json.user.top, false);
  assert.equal((await b.req('PATCH', `/api/admin/users/${bossId}`, { top: true })).status, 200);
  // Another admin's account is the 최고관리자's to change or delete, not a fellow admin's.
  assert.equal((await admin.req('PATCH', `/api/admin/users/${other.id}`, { role: 'admin' })).status, 200);
  assert.equal((await b.req('PATCH', `/api/admin/users/${other.id}`, { name: '또' })).status, 403);
  assert.equal((await b.req('DELETE', `/api/admin/users/${other.id}`)).status, 403);
  assert.equal((await admin.req('PATCH', `/api/admin/users/${other.id}`, { role: 'user' })).status, 200);
  // 컨테이너 itself holds only the containers, and a container keeps its owner's name, even for an admin.
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: '컨테이너', name: 'boxz' })).status, 403);
  assert.equal((await admin.req('POST', '/api/fs/rename', { path: `컨테이너/${kept[0]}`, name: 'boxz' })).status, 403);
  assert.equal((await admin.req('POST', '/api/shares', { path: '컨테이너' })).status, 403);
  assert.equal((await admin.req('PATCH', `/api/admin/users/${bId}`, { role: 'user' })).status, 200);
});

test('review fixes: moving out needs delete, opened folders stay put, CDN names, links, sessions, chunks, e-mails', async () => {
  // A member who may edit '사진' but not delete there.
  const m = new Client();
  const signup = (body: object) =>
    fetch(base + '/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.160' }, body: JSON.stringify(body) });
  assert.equal((await signup({ agree: true, username: 'mover1', name: '옮김', password: 'mover1-pass', email: 'mover@example.com' })).status, 201);
  // The same address again (kept unconfirmed while verification is off): refused, not a server error.
  assert.equal((await signup({ agree: true, username: 'mover2', name: '또', password: 'mover2-pass', email: 'MOVER@example.com' })).status, 409);
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'mover1').id;
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active', folders: [{ path: '사진', perms: ['list', 'open', 'upload', 'edit', 'share'] }] });
  assert.equal((await m.req('POST', '/api/auth/login', { username: 'mover1', password: 'mover1-pass' })).status, 200);
  const box = (await m.req('GET', '/api/me')).json.user.container as string;
  assert.equal((await m.req('POST', '/api/uploads', { dir: '사진', name: 'mv.txt', size: 0 })).status, 201);
  assert.equal((await m.req('POST', '/api/fs/mkdir', { path: '사진', name: '안쪽' })).status, 201);
  // Inside the same folder: fine. Out of it (into their own 컨테이너): that is deleting for everyone else.
  assert.equal((await m.req('POST', '/api/fs/move', { paths: ['사진/mv.txt'], to: '사진/안쪽' })).status, 200);
  assert.equal((await m.req('POST', '/api/fs/move', { paths: ['사진/안쪽/mv.txt'], to: box })).status, 403);
  // The opened folder itself can't be renamed, moved or deleted by the member, even with every permission.
  assert.equal((await m.req('POST', '/api/fs/rename', { path: '사진', name: '사진2' })).status, 403);
  await admin.req('PATCH', `/api/admin/users/${id}`, { folders: [{ path: '사진', perms: ['list', 'open', 'upload', 'edit', 'delete', 'share'] }] });
  assert.equal((await m.req('POST', '/api/fs/move', { paths: ['사진'], to: box })).status, 403);
  assert.equal((await m.req('POST', '/api/fs/delete', { paths: ['사진'] })).status, 403);
  assert.equal((await m.req('GET', '/api/fs/list')).json.entries.some((e: { name: string }) => e.name === '사진'), true);
  // With delete there, taking it out works.
  assert.equal((await m.req('POST', '/api/fs/move', { paths: ['사진/안쪽/mv.txt'], to: box })).status, 200);

  // A suspended member's links stop working, and work again once they are let back in.
  const link = (await m.req('POST', '/api/shares', { path: '사진/안쪽' })).json.share.id as string;
  assert.equal((await fetch(`${base}/api/s/${link}`)).status, 200);
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'disabled' });
  assert.equal((await fetch(`${base}/api/s/${link}`)).status, 404);
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active' });
  assert.equal((await fetch(`${base}/api/s/${link}`)).status, 200);
  assert.equal((await m.req('POST', '/api/auth/login', { username: 'mover1', password: 'mover1-pass' })).status, 200); // suspension logged them out

  // Saving the same limits again doesn't fill the log.
  const limitLines = async () => (await admin.req('GET', '/api/admin/activity?action=member-limits&limit=500')).json.activity.length as number;
  await admin.req('PATCH', `/api/admin/users/${id}`, { downloadDailyGB: 5 });
  const n = await limitLines();
  await admin.req('PATCH', `/api/admin/users/${id}`, { downloadDailyGB: 5, uploadQuotaGB: null, speedDownMBps: null });
  assert.equal(await limitLines(), n);

  // CDN: names with % work; the private 컨테이너 or a NAS system folder can't become the CDN folder.
  fs.writeFileSync(path.join(files, 'CDN', '100% 진짜.txt'), 'ok');
  const pct = await fetch(`${base}/cdn/${encodeURIComponent('100% 진짜.txt')}`);
  assert.equal(pct.status, 200);
  assert.equal(await pct.text(), 'ok');
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { cdnFolder: '컨테이너' })).status, 400);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { cdnFolder: '@eaDir' })).status, 400);

  // A piece that didn't fully arrive is refused, so the browser sends it again.
  const up = await m.req('POST', '/api/uploads', { dir: '사진', name: 'half.bin', size: 10 });
  assert.equal((await m.req('PUT', `/api/uploads/${up.json.id}?offset=0`, undefined, Buffer.alloc(5, 1))).status, 503);
  const fine = await m.req('PUT', `/api/uploads/${up.json.id}?offset=0`, undefined, Buffer.alloc(10, 1));
  assert.equal(fine.json.complete, true);

  // Another admin can't log the 최고관리자 out, one device or all.
  await admin.req('PATCH', `/api/admin/users/${id}`, { role: 'admin' });
  const topSession = (await admin.req('GET', '/api/admin/sessions')).json.sessions.find((s: { username: string; current: boolean }) => s.username === 'boss' && s.current);
  assert.equal((await m.req('DELETE', `/api/admin/sessions/${topSession.id}`)).status, 403);
  assert.equal((await m.req('POST', '/api/admin/sessions/revoke-others')).status, 200);
  assert.equal((await admin.req('GET', '/api/me')).json.user?.username, 'boss');
  await admin.req('PATCH', `/api/admin/users/${id}`, { role: 'user' });
});

test('finer permissions, grants with an end date, and a log line when someone opens the site', async () => {
  const m = new Client();
  const signup = await fetch(base + '/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.161' },
    body: JSON.stringify({ agree: true, username: 'fine1', name: '세부', password: 'fine1-pass' }),
  });
  assert.equal(signup.status, 201);
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'fine1').id;
  const grant = (perms: string[], until?: number | null) => admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active', folders: [{ path: '사진', perms, until }] });
  assert.equal((await grant(['list', 'open', 'upload', 'rename'])).status, 200);
  assert.equal((await m.req('POST', '/api/auth/login', { username: 'fine1', password: 'fine1-pass' })).status, 200);

  // Only 이름 바꾸기: no new folders, no moving.
  assert.equal((await m.req('POST', '/api/uploads', { dir: '사진', name: 'fine.txt', size: 0 })).status, 201);
  assert.equal((await m.req('POST', '/api/fs/mkdir', { path: '사진', name: '새것' })).status, 403);
  assert.equal((await m.req('POST', '/api/fs/rename', { path: '사진/fine.txt', name: 'fine2.txt' })).status, 200);
  assert.equal((await m.req('POST', '/api/fs/move', { paths: ['사진/fine2.txt'], to: '사진/여행' })).status, 403);
  await grant(['list', 'open', 'upload', 'mkdir', 'move']);
  assert.equal((await m.req('POST', '/api/fs/mkdir', { path: '사진', name: '새것' })).status, 201);
  assert.equal((await m.req('POST', '/api/fs/move', { paths: ['사진/fine2.txt'], to: '사진/새것' })).status, 200);
  assert.equal((await m.req('POST', '/api/fs/rename', { path: '사진/새것/fine2.txt', name: 'x.txt' })).status, 403);

  // The old single 'edit' still works and is shown as the three it became.
  await grant(['list', 'edit']);
  const saved = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { id: number }) => u.id === id).folders;
  assert.deepEqual(saved[0].perms, ['list', 'mkdir', 'rename', 'move']);

  // An end date: works until then, and after it the folder is gone for them.
  assert.equal((await grant(['list', 'open'], Date.now() + 86_400_000)).status, 200);
  assert.equal((await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진'))).status, 200);
  await grant(['list', 'open'], Date.now() - 1000);
  assert.notEqual((await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진'))).status, 200);
  assert.equal((await m.req('GET', '/api/fs/list')).json.entries.some((e: { name: string }) => e.name === '사진'), false);
  { const bad = await grant(["list"], -5); assert.equal(bad.status, 400, JSON.stringify(bad.json)); }

  // Opening the site leaves one 'visit' line (not one per page load).
  if (fs.existsSync(path.join(root, 'web', 'dist', 'index.html'))) {
    const visits = async () => (await admin.req('GET', `/api/admin/activity?action=visit&user=${id}&limit=50`)).json.activity.length as number;
    assert.equal(await visits(), 0);
    assert.equal((await m.req('GET', '/files/사진')).status, 200);
    await m.req('GET', '/');
    assert.equal(await visits(), 1);
  }
});

test('review 2: error replies, links follow their maker, log wipe, a resent last chunk, settings in /api/me', async () => {
  // Errors from any route come back in the site's own short words (not the framework's message).
  const bad = await fetch(base + '/api/fs/mkdir', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie: admin.cookie }, body: '{oops' });
  assert.equal(bad.status, 400);
  assert.deepEqual(await bad.json(), { error: '요청이 올바르지 않아요.' });

  const me = await fetch(base + '/api/me').then((x) => x.json());
  assert.equal(typeof me.trashDays, 'number');
  assert.equal(typeof me.legalRequired, 'boolean');

  const join = async (username: string, ip: string) => {
    const r = await fetch(base + '/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': ip },
      body: JSON.stringify({ agree: true, username, name: username, password: `${username}-pass` }),
    });
    assert.equal(r.status, 201);
    return (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === username).id as number;
  };

  // A member's folder link shows only what the member may still share.
  const id = await join('linker', '192.0.2.171');
  const all = ['list', 'open', 'download', 'zip', 'share'];
  const setFolders = (folders: unknown) => admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active', folders });
  assert.equal((await setFolders([{ path: '사진', perms: all }])).status, 200);
  const m = new Client();
  assert.equal((await m.req('POST', '/api/auth/login', { username: 'linker', password: 'linker-pass' })).status, 200);
  const made = await m.req('POST', '/api/shares', { path: '사진' });
  assert.equal(made.status, 201);
  const sid = made.json.share.id;
  const visitor = new Client();
  const names = async () => (await visitor.req('GET', `/api/s/${sid}/list`)).json.entries?.map((e: { name: string }) => e.name) ?? null;
  assert.ok((await names()).includes('여행'));
  // A sub-folder hidden from the maker later: gone from the link too.
  await setFolders([{ path: '사진', perms: all }, { path: '사진/여행', perms: [] }]);
  assert.equal((await names()).includes('여행'), false);
  assert.equal((await visitor.req('GET', `/api/s/${sid}/file?path=${encodeURIComponent('여행/메모.txt')}`)).status, 404);
  // 'share' taken away (or the grant's date passing): the whole link stops.
  await setFolders([{ path: '사진', perms: ['list', 'open'] }]);
  assert.equal((await visitor.req('GET', `/api/s/${sid}`)).status, 404);
  await setFolders([{ path: '사진', perms: all, until: Date.now() - 1000 }]);
  assert.equal((await visitor.req('GET', `/api/s/${sid}`)).status, 404);
  await setFolders([{ path: '사진', perms: all }]);
  assert.equal((await visitor.req('GET', `/api/s/${sid}`)).status, 200);

  // Opening the site on a folder is one 'visit' line; that first folder-open isn't a second line.
  if (fs.existsSync(path.join(root, 'web', 'dist', 'index.html'))) {
    const lines = async (action: string) => (await admin.req('GET', `/api/admin/activity?action=${action}&user=${id}&limit=50`)).json.activity.length as number;
    const browsed = await lines('browse');
    assert.equal((await m.req('GET', '/files/' + encodeURIComponent('사진'))).status, 200);
    assert.equal((await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진'))).status, 200);
    assert.equal(await lines('browse'), browsed);
    assert.equal(await lines('visit'), 1);
    // Opening another folder afterwards is logged as usual.
    assert.equal((await m.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진/여행'))).status, 200);
    assert.equal(await lines('browse'), browsed + 1);
    // The other order: an open page asks for its folder, then the person reloads. Still one line.
    const adminId = (await admin.req('GET', '/api/me')).json.user.id as number;
    const adminLines = async (action: string) => (await admin.req('GET', `/api/admin/activity?action=${action}&user=${adminId}&limit=50`)).json.activity.length as number;
    const [b0, v0] = [await adminLines('browse'), await adminLines('visit')];
    assert.equal((await admin.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진/여행'))).status, 200);
    assert.equal(await adminLines('browse'), b0 + 1);
    assert.equal((await admin.req('GET', '/files/' + encodeURIComponent('사진/여행'))).status, 200);
    assert.equal(await adminLines('browse'), b0);
    assert.equal(await adminLines('visit'), v0 + 1);
    // The page loading again what it already shows (window back in front) isn't a folder-open.
    assert.equal((await admin.req('GET', '/api/fs/list?refresh=1&path=' + encodeURIComponent('사진'))).status, 200);
    assert.equal(await adminLines('browse'), b0);
    assert.equal((await admin.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진'))).status, 200);
    assert.equal(await adminLines('browse'), b0 + 1);
    // Going back to the same folder a moment later is logged again (only a doubled request counts once).
    assert.equal((await admin.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진'))).status, 200);
    assert.equal(await adminLines('browse'), b0 + 1);
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal((await admin.req('GET', '/api/fs/list?path=' + encodeURIComponent('사진'))).status, 200);
    assert.equal(await adminLines('browse'), b0 + 2);
    // Tabs that aren't folders are logged by name; the admin's tabs only for admins, unknown ones never.
    const opened = async (c: Client, page: string) => assert.equal((await c.req('POST', '/api/me/page', { page })).status, 200);
    for (const p of ['/recent', '/admin', '/nowhere', 'constructor']) await opened(admin, p);
    for (const p of ['/trash', '/admin', '/storage']) await opened(m, p);
    const pages = async (user: number) => ((await admin.req('GET', `/api/admin/activity?action=page&user=${user}&limit=50`)).json.activity as { detail: string }[]).map((r) => r.detail);
    assert.deepEqual(await pages(adminId), ['관리', '최근 파일']);
    assert.deepEqual(await pages(id), ['휴지통']);
    assert.equal((await new Client().req('POST', '/api/me/page', { page: '/recent' })).status, 401);
    // Each line carries the person's role (the screen names a 컨테이너 opened by an admin differently).
    const rows = (await admin.req('GET', `/api/admin/activity?action=browse&limit=5`)).json.activity as { userId: number; role: string }[];
    assert.equal(rows.find((r) => r.userId === adminId)?.role, 'admin');
  }

  // A resent last piece (its answer got lost) still hears "done", and so does asking afterwards.
  const up = await m.req('POST', '/api/uploads', { dir: '', name: 'x.txt', size: 3 });
  // (members can't upload to the top; use an admin upload instead)
  assert.equal(up.status, 403);
  const u = await admin.req('POST', '/api/uploads', { dir: '사진', name: 'resend.txt', size: 3 });
  assert.equal(u.status, 201);
  const put = () => admin.req('PUT', `/api/uploads/${u.json.id}?offset=0`, undefined, Buffer.from('abc'));
  const first = await put();
  assert.equal(first.json.complete, true);
  const again = await put();
  assert.equal(again.status, 200);
  assert.equal(again.json.complete, true);
  assert.equal(again.json.entry.name, first.json.entry.name);
  assert.equal((await admin.req('GET', `/api/uploads/${u.json.id}`)).json.complete, true);
  assert.equal(fs.readdirSync(path.join(files, '사진')).filter((n) => n.startsWith('resend')).length, 1);

  // Saving a group's members without a change leaves no log line.
  const g = await admin.req('POST', '/api/admin/groups', { name: '검토2' });
  const gid = g.json.group.id;
  const edits = async () => (await admin.req('GET', '/api/admin/activity?action=group-edit&limit=200')).json.activity.length as number;
  await admin.req('PATCH', `/api/admin/groups/${gid}`, { members: [id] });
  const n = await edits();
  await admin.req('PATCH', `/api/admin/groups/${gid}`, { members: [id] });
  assert.equal(await edits(), n);

  // Only the 최고관리자 wipes the activity log.
  const aid = await join('admin2nd', '192.0.2.172');
  assert.equal((await admin.req('PATCH', `/api/admin/users/${aid}`, { status: 'active', role: 'admin' })).status, 200);
  const a2 = new Client();
  assert.equal((await a2.req('POST', '/api/auth/login', { username: 'admin2nd', password: 'admin2nd-pass' })).status, 200);
  assert.equal((await a2.req('POST', '/api/admin/maintenance', { action: 'activity' })).status, 403);
  assert.ok(n > 0 && (await edits()) > 0);
  // The 최고관리자 can, and that line shows under the '관리' filter.
  assert.equal((await admin.req('POST', '/api/admin/maintenance', { action: 'activity' })).status, 200);
  const adminKind = (await admin.req('GET', '/api/admin/activity?kind=admin&limit=50')).json.activity.map((x: { action: string }) => x.action);
  assert.ok(adminKind.includes('clear-log'), JSON.stringify(adminKind));
});

test('review 3: look-alike usernames, no free text in code mails, ffmpeg reads only real media', async () => {
  // "BOSS" looks like the admin "boss": refused.
  const look = await new Client().req('POST', '/api/auth/signup', { agree: true, username: 'BOSS', name: 'x', password: 'boss-like-1', email: 'look@example.com' });
  assert.equal(look.status, 409);

  // The name typed at signup doesn't go into the mail sent to the typed address.
  await admin.req('PATCH', '/api/admin/settings', { emailVerification: true });
  const mailDir = path.join(tmp, 'mail');
  const before = new Set(fs.existsSync(mailDir) ? fs.readdirSync(mailDir) : []);
  const spam = await new Client().req('POST', '/api/auth/signup', { agree: true, username: 'spam1', name: 'evil.example 에서 확인하세요', password: 'spam-pass1', email: 'victim@example.com' });
  assert.equal(spam.status, 201);
  const sent = fs.readdirSync(mailDir).filter((f) => !before.has(f)).map((f) => JSON.parse(fs.readFileSync(path.join(mailDir, f), 'utf8')) as { to: string; text: string });
  const toVictim = sent.find((m) => m.to === 'victim@example.com');
  assert.ok(toVictim, 'a code mail went out');
  assert.ok(!toVictim.text.includes('evil.example'), toVictim.text);
  await admin.req('PATCH', '/api/admin/settings', { emailVerification: false });

  // A ".mp4" that is really a playlist pointing at another (private) video gets no thumbnail.
  const ff = process.env.FFMPEG_PATH || 'ffmpeg';
  const made = spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10', '-t', '4', '-pix_fmt', 'yuv420p', path.join(files, '비밀', 'private.mp4')]);
  if (made.status === 0) {
    const target = path.join(files, '비밀', 'private.mp4').split(path.sep).join('/');
    fs.writeFileSync(path.join(files, '사진', 'evil.mp4'), `#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:4.0,\nfile:${target}\n#EXT-X-ENDLIST\n`);
    assert.equal((await admin.req('GET', `/api/fs/thumb?path=${encodeURIComponent('사진/evil.mp4')}`)).status, 404);
    // The real video still gets one.
    assert.equal((await admin.req('GET', `/api/fs/thumb?path=${encodeURIComponent('비밀/private.mp4')}`)).status, 200);
  }
});

test('변환해서 재생: a video the browser cannot play comes back as fragmented MP4 (H.264 + AAC)', async () => {
  const ff = process.env.FFMPEG_PATH || 'ffmpeg';
  const src = path.join(files, '사진', '옛날.avi');
  // MPEG-4 Part 2 video with MP2 sound in AVI: no browser plays this.
  const made = spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '3', '-c:v', 'mpeg4', '-c:a', 'mp2', src]);
  if (made.status !== 0) return; // no ffmpeg here
  const res = await fetch(`${base}/api/fs/play?path=${encodeURIComponent('사진/옛날.avi')}`, { headers: { cookie: admin.cookie } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'video/mp4');
  const out = Buffer.from(await res.arrayBuffer());
  assert.ok(out.length > 1000);
  assert.equal(out.subarray(4, 8).toString(), 'ftyp');
  assert.ok(out.includes(Buffer.from('avc1')) && out.includes(Buffer.from('mp4a')));
  // From the middle on, too; and only videos.
  const mid = await fetch(`${base}/api/fs/play?path=${encodeURIComponent('사진/옛날.avi')}&t=1`, { headers: { cookie: admin.cookie } });
  assert.equal(mid.status, 200);
  assert.ok((await mid.arrayBuffer()).byteLength > 1000);
  assert.equal((await admin.req('GET', `/api/fs/play?path=${encodeURIComponent('CDN/a.css')}`)).status, 400);
  assert.equal((await new Client().req('GET', `/api/fs/play?path=${encodeURIComponent('사진/옛날.avi')}`)).status, 401);
  fs.rmSync(src, { maxRetries: 20, retryDelay: 100 }); // ffmpeg may still be letting go of it (Windows)
});

test('per-person caps: zip links and unfinished uploads (oldest dropped first)', async () => {
  const zips: string[] = [];
  for (let i = 0; i < 21; i++) zips.push((await admin.req('POST', '/api/fs/zip', { paths: ['CDN/a.css'] })).json.url);
  assert.equal((await admin.req('GET', zips[0])).status, 404); // the oldest went
  assert.equal((await admin.req('GET', zips[20])).status, 200);

  const ids: string[] = [];
  for (let i = 0; i < 65; i++) ids.push((await admin.req('POST', '/api/uploads', { dir: 'CDN', name: `cap${i}.txt`, size: 10 })).json.id);
  assert.equal((await admin.req('GET', `/api/uploads/${ids[0]}`)).status, 404);
  assert.equal((await admin.req('GET', `/api/uploads/${ids[64]}`)).status, 200);
  for (const id of ids) await admin.req('DELETE', `/api/uploads/${id}`);
});

test('새 버전 알림: newest x.y.z tag, told to the 최고관리자 only, kept a while, can be turned off', async () => {
  const cur = (JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string }).version;
  const [a, b, c] = cur.split('.').map(Number);
  const next = `${a}.${b}.${c + 10}`;
  // Compared as numbers (…+10 beats …+2), and latest / 1 / sha-… / -rc tags are not versions.
  registryTags = ['latest', String(a), 'sha-abc1234', '0.9.99', cur, `${a}.${b}.${c + 2}`, next, `${a}.${b + 1}.0-rc1`];
  const get = async (q = '') => (await admin.req('GET', `/api/admin/update${q}`)).json;
  let r = await get('?fresh=1'); // the server may already have asked by itself at start
  assert.equal(r.enabled, true);
  assert.equal(r.current, cur);
  assert.equal(r.latest, next);
  assert.equal(r.newer, true);
  assert.equal(r.failed, false);
  assert.ok(r.checkedAt > 0);

  // The answer is kept (no new question to the registry) until asked for afresh.
  const hits = registryHits;
  registryTags = [cur];
  assert.equal((await get()).latest, next);
  assert.equal(registryHits, hits);
  r = await get('?fresh=1');
  assert.deepEqual([r.latest, r.newer], [cur, false]);

  // Registry down: says so, keeps what it knew.
  registryDown = true;
  r = await get('?fresh=1');
  assert.deepEqual([r.latest, r.newer, r.failed], [cur, false, true]);
  registryDown = false;

  // Other admins and members are not told (they can't update the server).
  const a2 = new Client();
  assert.equal((await a2.req('POST', '/api/auth/login', { username: 'admin2nd', password: 'admin2nd-pass' })).status, 200);
  assert.equal((await a2.req('GET', '/api/admin/update')).status, 403);

  // Turned off: nothing is asked and nothing is shown.
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { updateCheck: false })).status, 200);
  const hitsOff = registryHits;
  r = await get('?fresh=1');
  assert.deepEqual([r.enabled, r.latest, r.newer], [false, null, false]);
  assert.equal(registryHits, hitsOff);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { updateCheck: 'yes' })).status, 400);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { updateCheck: true })).status, 200);
});

test('하늘 배너: place from the settings, no weather call when it is off, checked input', async () => {
  let r = await admin.req('PATCH', '/api/admin/settings', { skyWeather: false, skyCity: 'gwangju' });
  assert.equal(r.status, 200);
  r = await admin.req('GET', '/api/sky');
  assert.equal(r.status, 200);
  assert.equal(r.json.place.name, '광주');
  assert.equal(r.json.weather, null);
  assert.equal(r.json.pending, false);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { skyCity: 'atlantis' })).status, 400);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { skyLat: 95 })).status, 400);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { skyLon: 'x' })).status, 400);
  r = await admin.req('PATCH', '/api/admin/settings', { skyCity: 'custom', skyName: '우리 집', skyLat: 35.123456, skyLon: 126.9 });
  assert.equal(r.status, 200);
  r = await admin.req('GET', '/api/sky');
  assert.deepEqual(r.json.place, { name: '우리 집', lat: 35.1235, lon: 126.9, tz: null });
  r = await admin.req('GET', '/api/admin/settings');
  assert.ok(r.json.skyCities.some((c: { key: string; name: string }) => c.key === 'gwangju' && c.name === '광주'));
  assert.notEqual((await new Client().req('GET', '/api/sky')).status, 200);
  // The login screen's sky: anyone; the admin's place goes out without its name and only to about 10 km.
  r = await new Client().req('GET', '/api/sky/public');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.place, { name: '', lat: 35.1, lon: 126.9, tz: null });
  assert.equal(r.json.source, 'server');
  // The sky test panel is for test servers only (SKY_TEST=1), never by default.
  assert.equal((await new Client().req('GET', '/api/me')).json.skyTest, undefined);
});

test('하늘 배너: each viewer own place (device, then IP, then the server), place search, weather', async () => {
  await admin.req('PATCH', '/api/admin/settings', { skyWeather: false, skyCity: 'gwangju', skyViewer: true });
  // The server's place.
  let r = await admin.req('GET', '/api/sky');
  assert.equal(r.json.source, 'server');
  assert.equal(r.json.viewer, true);
  assert.deepEqual(r.json.place, { name: '광주', lat: 35.1595, lon: 126.8526, tz: 'Asia/Seoul' });
  // The device's place: rounded to about a kilometre, named from the map, on the device's own clock.
  r = await admin.req('GET', '/api/sky?lat=48.856613&lon=2.352222');
  assert.equal(r.json.source, 'device');
  assert.deepEqual(r.json.place, { name: '파리', lat: 48.86, lon: 2.35, tz: null });
  // No device place: a guess from the internet address.
  r = await admin.req('GET', '/api/sky?ip=1');
  assert.equal(r.json.source, 'ip');
  assert.deepEqual(r.json.place, { name: '레이캬비크', lat: 64.15, lon: -21.94, tz: 'Atlantic/Reykjavik' });
  // Nonsense coordinates are ignored.
  assert.equal((await admin.req('GET', '/api/sky?lat=500&lon=2')).json.source, 'server');
  // The login screen does the same for visitors who aren't logged in.
  r = await new Client().req('GET', '/api/sky/public?lat=48.856613&lon=2.352222');
  assert.equal(r.status, 200);
  assert.equal(r.json.source, 'device');
  assert.deepEqual(r.json.place, { name: '파리', lat: 48.86, lon: 2.35, tz: null });
  assert.equal((await new Client().req('GET', '/api/sky/public?ip=1')).json.source, 'ip');
  // One address gets only so many coordinate asks (20 in ten minutes, counting the ones above); after that the
  // coordinates are ignored and the admin's place is shown.
  const sources: string[] = [];
  for (let i = 0; i < 22; i++) sources.push((await new Client().req('GET', `/api/sky/public?lat=${10 + i}&lon=20`)).json.source);
  assert.equal(sources[0], 'device');
  assert.equal(sources.at(-1), 'server');
  assert.ok(sources.filter((x) => x === 'device').length <= 20);
  // Turned off: everyone gets the server's place.
  await admin.req('PATCH', '/api/admin/settings', { skyViewer: false });
  r = await new Client().req('GET', '/api/sky/public?lat=48.85&lon=2.35');
  assert.equal(r.json.source, 'server');
  assert.equal(r.json.place.name, '');
  r = await admin.req('GET', '/api/sky?lat=48.85&lon=2.35');
  assert.equal(r.json.source, 'server');
  assert.equal(r.json.viewer, false);
  await admin.req('PATCH', '/api/admin/settings', { skyViewer: true });

  // Finding a town anywhere (the admin only).
  r = await admin.req('GET', '/api/admin/sky/search?q=' + encodeURIComponent('담양'));
  assert.deepEqual(r.json.results, [{ name: '담양군', where: '전라남도 · 대한민국', lat: 35.3211, lon: 126.9881, tz: 'Asia/Seoul' }]);
  const m = new Client();
  assert.notEqual((await m.req('GET', '/api/admin/sky/search?q=x')).status, 200);
  // Picking it keeps its time zone; a made-up zone is refused.
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { skyCity: 'custom', skyName: '담양군', skyLat: 35.3211, skyLon: 126.9881, skyTz: 'Asia/Seoul' })).status, 200);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { skyTz: 'Mars/Olympus' })).status, 400);
  assert.equal((await admin.req('GET', '/api/sky')).json.place.tz, 'Asia/Seoul');

  // Weather on: asked once for the place, then served from memory.
  await admin.req('PATCH', '/api/admin/settings', { skyWeather: true });
  skyAsks = [];
  r = await admin.req('GET', '/api/sky');
  assert.equal(r.json.weather.temp, 3);
  assert.equal(r.json.weather.name, '흐림');
  await admin.req('GET', '/api/sky');
  assert.equal(skyAsks.filter((x) => x === '/sky/forecast').length, 1);
  await admin.req('PATCH', '/api/admin/settings', { skyWeather: false, skyCity: 'seoul' });
});

test('저장 공간: disk, folder sizes and biggest files; the admin only', async () => {
  fs.mkdirSync(path.join(files, '용량시험', '큰폴더'), { recursive: true });
  fs.mkdirSync(path.join(files, '용량시험', '작은폴더'), { recursive: true });
  fs.mkdirSync(path.join(files, '용량비밀'), { recursive: true });
  fs.writeFileSync(path.join(files, '용량시험', '큰폴더', 'a.bin'), Buffer.alloc(300_000));
  fs.writeFileSync(path.join(files, '용량시험', '작은폴더', 'b.bin'), Buffer.alloc(10_000));
  fs.writeFileSync(path.join(files, '용량시험', 'c.txt'), Buffer.alloc(1_000));
  fs.writeFileSync(path.join(files, '용량비밀', 'secret.bin'), Buffer.alloc(500_000));
  fs.mkdirSync(path.join(files, '용량시험', '큰폴더', '숨김'), { recursive: true });
  fs.mkdirSync(path.join(files, '용량시험', '큰폴더', '보임'), { recursive: true });
  fs.writeFileSync(path.join(files, '용량시험', '큰폴더', '숨김', 'h.bin'), Buffer.alloc(70_000));
  fs.writeFileSync(path.join(files, '용량시험', '큰폴더', '보임', 'v.bin'), Buffer.alloc(5_000));

  let r = await admin.req('GET', '/api/storage');
  assert.equal(r.status, 200);
  assert.ok(r.json.disk.total > 0 && r.json.disk.free >= 0);
  assert.ok(r.json.byKind);
  const names = r.json.folder.slices.map((s: { name: string }) => s.name);
  assert.ok(names.includes('용량시험') && names.includes('용량비밀'));
  // The admin also sees what Aurora keeps for itself, and each folder's biggest sub-folders.
  assert.ok(r.json.app && r.json.app.db > 0 && r.json.app.trash >= 0);
  const top = r.json.folder.slices.find((s: { name: string }) => s.name === '용량시험');
  assert.deepEqual(top.kids, [{ name: '큰폴더', size: 375_000 }, { name: '작은폴더', size: 10_000 }]);
  assert.ok(r.json.folder.folders >= 3);

  r = await admin.req('GET', '/api/storage?path=' + encodeURIComponent('용량시험'));
  assert.equal(r.status, 200);
  const f = r.json.folder;
  assert.deepEqual(f.slices.map((s: { name: string; size: number }) => [s.name, s.size]), [['큰폴더', 375_000], ['작은폴더', 10_000]]);
  assert.equal(f.loose, 1_000);
  assert.equal(f.size, 386_000);
  assert.equal(f.files, 5);
  assert.equal(f.folders, 4);
  // The files sitting right in the folder, by name.
  assert.deepEqual(f.looseFiles.map((x: { name: string; size: number }) => [x.name, x.size]), [['c.txt', 1_000]]);
  assert.equal(f.largest[0].name, 'a.bin');

  const m = new Client();
  const signup = await fetch(base + '/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.171' },
    body: JSON.stringify({ agree: true, username: 'store1', name: '용량회원', password: 'store1-pass' }),
  });
  assert.equal(signup.status, 201);
  const u = (await admin.req('GET', '/api/admin/users')).json.users.find((x: { username: string }) => x.username === 'store1');
  await admin.req('PATCH', `/api/admin/users/${u.id}`, { status: 'active', folders: [{ path: '용량시험/큰폴더', perms: ['list', 'open'] }, { path: '용량시험/큰폴더/숨김', perms: [] }] });
  await m.req('POST', '/api/auth/login', { username: 'store1', password: 'store1-pass' });

  // 저장 공간 is the admin's only: a member is refused (and doesn't see the tab).
  assert.equal((await m.req('GET', '/api/storage')).status, 403);
  assert.equal((await m.req('GET', '/api/storage?path=' + encodeURIComponent('용량시험/큰폴더'))).status, 403);
  assert.equal((await m.req('POST', '/api/storage/rescan', {})).status, 403);
  assert.equal((await admin.req('GET', '/api/storage?path=' + encodeURIComponent('../x'))).status, 400);
  assert.notEqual((await new Client().req('GET', '/api/storage')).status, 200);
});

test('folder icons: pick by hand, back to automatic, follows rename and move', async () => {
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: '', name: '아이콘시험' })).status, 201);
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: '아이콘시험', name: 'DoctorMoon' })).status, 201);
  const iconOf = async (dir: string, name: string) =>
    (await admin.req('GET', '/api/fs/list?path=' + encodeURIComponent(dir))).json.entries.find((e: { name: string }) => e.name === name)?.icon;
  assert.equal(await iconOf('아이콘시험', 'DoctorMoon'), undefined); // automatic: no icon sent

  assert.equal((await admin.req('POST', '/api/fs/icon', { path: '아이콘시험/DoctorMoon', icon: 'game' })).status, 200);
  assert.equal(await iconOf('아이콘시험', 'DoctorMoon'), 'game');
  assert.equal((await admin.req('POST', '/api/fs/icon', { path: '아이콘시험/DoctorMoon', icon: 'nope' })).status, 400);
  assert.equal((await admin.req('POST', '/api/fs/icon', { path: '아이콘시험/없음', icon: 'game' })).status, 404);
  assert.equal((await admin.req('POST', '/api/fs/icon', { path: '컨테이너', icon: 'game' })).status, 400);

  // Renamed and moved: the icon goes along.
  assert.equal((await admin.req('POST', '/api/fs/rename', { path: '아이콘시험/DoctorMoon', name: '달' })).status, 200);
  assert.equal(await iconOf('아이콘시험', '달'), 'game');
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: '', name: '아이콘옮김' })).status, 201);
  assert.equal((await admin.req('POST', '/api/fs/move', { paths: ['아이콘시험/달'], to: '아이콘옮김' })).status, 200);
  assert.equal(await iconOf('아이콘옮김', '달'), 'game');

  // Back to automatic.
  assert.equal((await admin.req('POST', '/api/fs/icon', { path: '아이콘옮김/달', icon: null })).status, 200);
  assert.equal(await iconOf('아이콘옮김', '달'), undefined);

  // Without the right to rename it, a member can't change it.
  assert.notEqual((await new Client().req('POST', '/api/fs/icon', { path: '아이콘옮김/달', icon: 'star' })).status, 200);
});

test('folder icons: the server accepts exactly the icons the screen can draw', () => {
  const root = path.join(import.meta.dirname, '..');
  const server = fs.readFileSync(path.join(root, 'server/routes/fs.ts'), 'utf8').match(/FOLDER_ICONS = new Set\(\[([\s\S]*?)\]\)/)![1];
  const web = fs.readFileSync(path.join(root, 'web/src/components/FileIcon.tsx'), 'utf8');
  assert.deepEqual([...server.matchAll(/'(\w+)'/g)].map((m) => m[1]), [...web.matchAll(/\{ key: '(\w+)'/g)].map((m) => m[1]));
});

test('link previews: pages carry Open Graph tags, preview bots are not logged as visits, /.well-known is not a page', async () => {
  const bot = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
  const r = await fetch(base + '/files', { headers: { 'user-agent': bot } });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /<meta property="og:title" content="테스트 NAS" \/>/);
  assert.match(html, /<meta property="og:image" content="[^"]+\/icon-512\.png" \/>/);
  assert.match(html, /<meta name="twitter:card" content="summary" \/>/);
  const shared = await (await fetch(base + '/s/AbCdEfGhIj', { headers: { 'user-agent': bot } })).text();
  assert.match(shared, /og:title" content="테스트 NAS · 공유 링크"/);
  // An open link is titled with what it shares; one behind a password says so and gives nothing else away.
  fs.writeFileSync(path.join(files, '사진', '여행', '카드 & 미리보기.txt'), 'x');
  const open = (await admin.req('POST', '/api/shares', { path: '사진/여행/카드 & 미리보기.txt' })).json.share.id;
  const shut = (await admin.req('POST', '/api/shares', { path: '사진/여행', password: 'pw12' })).json.share.id;
  assert.match(await (await fetch(`${base}/s/${open}`, { headers: { 'user-agent': bot } })).text(), /og:title" content="카드 &#38; 미리보기\.txt"/);
  const hidden = await (await fetch(`${base}/s/${shut}`, { headers: { 'user-agent': bot } })).text();
  assert.match(hidden, /og:title" content="비밀번호가 걸린 공유 링크"/);
  assert.doesNotMatch(hidden, /여행/);
  assert.equal((await fetch(base + '/.well-known/discord', { headers: { 'user-agent': bot } })).status, 404);
  assert.equal((await fetch(base + '/icon-512.png')).status, 200);
  const log = (await admin.req('GET', '/api/admin/activity?limit=100')).json.activity as { action: string; ua: string | null }[];
  assert.ok(!log.some((x) => x.action === 'visit' && x.ua?.includes('Discordbot')));
  // Logged apart (no alert), so pretending to be a bot still leaves a line with the address.
  assert.ok(log.some((x) => x.action === 'preview' && x.ua?.includes('Discordbot')));
  // The admin's own lines, kept to one line and escaped.
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { previewText: '우리 집 <NAS>\n"사진" 보관함 $\' $&', previewShareText: '' })).status, 200);
  const mine = await (await fetch(base + '/', { headers: { 'user-agent': bot } })).text();
  assert.match(mine, /og:description" content="우리 집 &#60;NAS&#62; &#34;사진&#34; 보관함 \$' \$&#38;"/);
  // Left empty: no line under the title at all (the title and icon still show).
  const bare = await (await fetch(base + '/s/AbCdEfGhIj')).text();
  assert.match(bare, /og:title/);
  assert.doesNotMatch(bare, /og:description|twitter:description|name="description"/);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { previewText: '' })).status, 200);
});

test('live updates: open pages hear what kind of thing changed, members only about their own folders', async () => {
  /** Opens /api/events and collects the topics of each message until stopped. */
  const listen = async (c: Client) => {
    const ctl = new AbortController();
    const res = await fetch(base + '/api/events', { headers: { cookie: c.cookie }, signal: ctl.signal });
    const got: string[][] = [];
    const hello: string[] = [];
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          buf += value;
          for (const m of buf.matchAll(/^data: (.*)$/gm)) {
            const j = JSON.parse(m[1]) as { topics?: string[]; version?: string };
            // The first message says which version the server runs (a page built for another one reloads).
            if (j.version) hello.push(j.version);
            else got.push(j.topics!);
          }
          buf = buf.slice(buf.lastIndexOf('\n') + 1);
        }
      } catch {
        /* stopped */
      }
    })();
    return { res, got, hello, stop: async () => (ctl.abort(), await pump) };
  };
  assert.equal((await fetch(base + '/api/events')).status, 401);
  {
    const l = await listen(admin);
    for (let i = 0; i < 50 && !l.hello.length; i++) await new Promise((r) => setTimeout(r, 10));
    await l.stop();
    const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string };
    assert.deepEqual(l.hello, [pkg.version]);
  }

  const before = (await admin.req('GET', '/api/admin/settings')).json.settings.emailVerification;
  await admin.req('PATCH', '/api/admin/settings', { emailVerification: false });
  const m = new Client();
  const inv = (await admin.req('POST', '/api/admin/invites', { days: 1, maxUses: 1 })).json.invite;
  // From an address of its own (sign-ups are limited per address, and earlier tests used them up).
  const su = await fetch(base + '/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.150' },
    body: JSON.stringify({ agree: true, username: 'live1', name: '실시간', password: 'live1-pass', inviteCode: inv.code }),
  });
  assert.equal(su.status, 201);
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'live1').id;
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active', folders: [{ path: 'CDN', perms: ['list', 'open'] }] });
  assert.equal((await m.req('POST', '/api/auth/login', { username: 'live1', password: 'live1-pass' })).status, 200);

  const a = await listen(admin);
  const b = await listen(m);
  assert.equal(a.res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: '비밀', name: '실시간' })).status, 201);
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(a.got.some((t) => t.includes('files') && t.includes('activity')));
  // A folder the member can't open: they hear nothing (not even that something happened).
  assert.equal(b.got.length, 0);
  assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: 'CDN', name: '실시간' })).status, 201);
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(b.got, [['files']]);
  // Only kinds go out, never names or paths.
  assert.ok(a.got.flat().every((t) => /^[a-z]+$/.test(t)));
  await a.stop();
  await b.stop();
  await admin.req('PATCH', '/api/admin/settings', { emailVerification: before });
});

test('security headers on every answer; cross-site writes refused even without Origin', async () => {
  const r = await fetch(base + '/files');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  // Files open in the app's own preview frame.
  const f = await fetch(`${base}/api/fs/file?path=${encodeURIComponent('사진/여행/메모 (1).txt')}`, { headers: { cookie: admin.cookie } });
  assert.equal(f.status, 200);
  assert.equal(f.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(r.headers.get('permissions-policy') ?? '', /camera=\(\)/);
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const w = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site', cookie: admin.cookie } });
  assert.equal(w.status, 403);
});

test('아이디·비밀번호 찾기: by mail only, same answer whether or not an account matches', async () => {
  const mailDir = path.join(tmp, 'mail');
  const mailsTo = (to: string) =>
    fs.readdirSync(mailDir).sort().map((f) => JSON.parse(fs.readFileSync(path.join(mailDir, f), 'utf8')) as { to: string; subject: string; text: string }).filter((m) => m.to === to);
  const post = (url: string, body: unknown, ip: string) =>
    fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': ip }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  const wait = () => new Promise((r) => setTimeout(r, 300));
  assert.equal((await fetch(base + '/api/me').then((r) => r.json())).canRecover, true);

  // A member with a confirmed address.
  const before = (await admin.req('GET', '/api/admin/settings')).json.settings.emailVerification;
  await admin.req('PATCH', '/api/admin/settings', { emailVerification: true });
  const inv = (await admin.req('POST', '/api/admin/invites', { days: 1, maxUses: 1 })).json.invite;
  assert.equal((await post('/api/auth/signup', { agree: true, username: 'find1', name: '찾기', password: 'find1-pass', email: 'find1@example.com', inviteCode: inv.code }, '192.0.2.160')).status, 201);
  const signupCode = /: (\d{4}) (\d{4})/.exec(mailsTo('find1@example.com').pop()!.text)!.slice(1).join('');
  assert.equal((await post('/api/auth/verify', { username: 'find1', code: signupCode }, '192.0.2.160')).status, 200);
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'find1').id;
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active' });

  // 아이디 찾기: the id goes to the address; an unknown address gets the very same answer and no mail.
  const known = await post('/api/auth/find-id', { email: 'FIND1@example.com' }, '192.0.2.161');
  const unknown = await post('/api/auth/find-id', { email: 'nobody@example.com' }, '192.0.2.161');
  assert.deepEqual([known.status, known.json], [200, { ok: true }]);
  assert.deepEqual([unknown.status, unknown.json], [200, { ok: true }]);
  await wait();
  assert.match(mailsTo('find1@example.com').pop()!.text, /등록된 아이디예요: find1/);
  assert.equal(mailsTo('nobody@example.com').length, 0);
  assert.equal((await post('/api/auth/find-id', { email: 'not-an-email' }, '192.0.2.161')).status, 400);

  // 비밀번호 찾기: the wrong id for the address sends nothing; the right one sends a code.
  const n = mailsTo('find1@example.com').length;
  assert.equal((await post('/api/auth/reset/start', { username: 'someone', email: 'find1@example.com' }, '192.0.2.162')).status, 200);
  await wait();
  assert.equal(mailsTo('find1@example.com').length, n);
  const logged = new Client();
  assert.equal((await logged.req('POST', '/api/auth/login', { username: 'find1', password: 'find1-pass' })).status, 200);
  assert.equal((await post('/api/auth/reset/start', { username: 'find1', email: 'find1@example.com' }, '192.0.2.162')).status, 200);
  await wait();
  const mail = mailsTo('find1@example.com').pop()!;
  assert.match(mail.text, /비밀번호 찾기 코드/);
  const code = /: (\d{4}) (\d{4})/.exec(mail.text)!.slice(1).join('');
  // The code only works on this screen (not as an e-mail confirmation), and only with a long enough password.
  assert.equal((await post('/api/auth/verify', { username: 'find1', code }, '192.0.2.162')).status, 400);
  assert.equal((await post('/api/auth/reset/finish', { username: 'find1', code, password: 'short' }, '192.0.2.162')).status, 400);
  // A wrong code and an id with no code at all get the very same words (which id goes with which address stays hidden).
  const wrong = await post('/api/auth/reset/finish', { username: 'find1', code: '00000000', password: 'find1-new-pass' }, '192.0.2.162');
  const nobody = await post('/api/auth/reset/finish', { username: 'nobody1', code: '00000000', password: 'find1-new-pass' }, '192.0.2.162');
  assert.deepEqual([wrong.status, wrong.json.error], [nobody.status, nobody.json.error]);
  // Any letter case of the id, as on the first step.
  assert.equal((await post('/api/auth/reset/finish', { username: 'FIND1', code, password: 'find1-new-pass' }, '192.0.2.162')).status, 200);
  // Used once; the old password and the old logins are gone.
  assert.equal((await post('/api/auth/reset/finish', { username: 'find1', code, password: 'find1-other-pass' }, '192.0.2.162')).status, 400);
  assert.equal((await logged.req('GET', '/api/me')).json.user, null);
  assert.equal((await new Client().req('POST', '/api/auth/login', { username: 'find1', password: 'find1-pass' })).status, 401);
  assert.equal((await new Client().req('POST', '/api/auth/login', { username: 'find1', password: 'find1-new-pass' })).status, 200);
  const log = (await admin.req('GET', '/api/admin/activity?limit=50')).json.activity as { action: string }[];
  assert.ok(['find-id', 'password-reset-request', 'password-reset'].every((a) => log.some((x) => x.action === a)));
  await admin.req('PATCH', '/api/admin/settings', { emailVerification: before });
});

test('review 3: a dead link keeps its name out of the card; a refused member change leaves no log line', async () => {
  const bot = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'find1').id;
  await admin.req('PATCH', `/api/admin/users/${id}`, { folders: [{ path: '사진', perms: ['list', 'open', 'share'] }] });
  const m = new Client();
  assert.equal((await m.req('POST', '/api/auth/login', { username: 'find1', password: 'find1-new-pass' })).status, 200);
  const link = (await m.req('POST', '/api/shares', { path: '사진/여행/메모 (1).txt' })).json.share.id;
  const card = async () => (await (await fetch(`${base}/s/${link}`, { headers: { 'user-agent': bot } })).text()).match(/og:title" content="([^"]*)"/)![1];
  assert.equal(await card(), '메모 (1).txt');
  // Its maker suspended: the page says the link is gone, and so does the card.
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'disabled' });
  assert.equal((await fetch(`${base}/api/s/${link}`)).status, 404);
  assert.equal(await card(), '테스트 NAS · 공유 링크');
  await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active' });
  assert.equal(await card(), '메모 (1).txt');

  // A name change and a bad limit in one go: refused as a whole. (Its log line was always undone with it; what this
  // guards is that the line, and so the Discord alert and the live update, is only written after saving.)
  const r = await admin.req('PATCH', `/api/admin/users/${id}`, { name: '바뀌면 안 됨', downloadDailyGB: 'lots' });
  assert.equal(r.status, 400);
  const log = (await admin.req('GET', '/api/admin/activity?limit=20')).json.activity as { action: string; detail: string | null }[];
  assert.ok(!log.some((x) => x.detail?.includes('바뀌면 안 됨')));
  assert.notEqual((await admin.req('GET', '/api/admin/users')).json.users.find((u: { id: number }) => u.id === id).name, '바뀌면 안 됨');
});

test('blocks: a device is blocked wherever it comes from; one id is locked for a while; only the top admin changes the CDN', async () => {
  const s = (await admin.req('GET', '/api/admin/settings')).json.settings;
  const login = (username: string, password: string, ip: string, cookie?: string) =>
    fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({ username, password }),
    });

  // Every browser gets its own device id (a random number in a cookie), the first time it comes.
  const first = await fetch(base + '/login', { headers: { 'x-forwarded-for': '198.51.100.1' } });
  const device = /aurora_device=([^;]+)/.exec(first.headers.get('set-cookie') ?? '')![1];
  assert.match(device, /^[A-Za-z0-9_-]{32}$/);
  const cookie = `aurora_device=${device}`;
  // Wrong passwords from a new address each time: no single IP reaches the limit, the device does.
  for (let i = 0; i < s.loginMaxFailures; i++) await login('nobody2', 'wrong-pass', `198.51.100.${10 + i}`, cookie);
  assert.equal((await login('live1', 'live1-pass', '198.51.100.99', cookie)).status, 403);
  // The same address without that browser's cookie still gets in: it was the device that was blocked.
  assert.equal((await login('live1', 'live1-pass', '198.51.100.99')).status, 200);
  const blocks = (await admin.req('GET', '/api/admin/blocks')).json.blocks as { kind: string; id: string; label: string }[];
  const mine = blocks.find((b) => b.kind === 'device');
  assert.ok(mine && device.startsWith(mine.label) && !JSON.stringify(blocks).includes(device));
  assert.equal((await admin.req('DELETE', `/api/admin/blocks/${encodeURIComponent(mine.id)}`)).status, 200);
  assert.equal((await login('live1', 'live1-pass', '198.51.100.98', cookie)).status, 200);

  // One id guessed from many addresses and no cookies: locked for a while, even for the right password.
  for (let i = 0; i < 10; i++) await login('live1', 'wrong-pass', `203.0.113.${10 + i}`);
  const locked = await login('live1', 'live1-pass', '203.0.113.99');
  assert.equal(locked.status, 429);
  // An id nobody has is locked the same way (the lock says nothing about who exists).
  for (let i = 0; i < 10; i++) await login('ghost99', 'wrong-pass', `203.0.113.${30 + i}`);
  assert.equal((await login('ghost99', 'x-pass', '203.0.113.98')).status, 429);
  // At home it still works.
  assert.equal((await login('live1', 'live1-pass', '192.168.0.77')).status, 200);

  // Another admin may save the settings page, but not make a folder public.
  const inv = (await admin.req('POST', '/api/admin/invites', { days: 1, maxUses: 1 })).json.invite;
  await admin.req('PATCH', '/api/admin/settings', { emailVerification: false });
  await fetch(base + '/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '192.0.2.170' },
    body: JSON.stringify({ agree: true, username: 'sub1admin', name: '부관리자', password: 'sub1-pass', inviteCode: inv.code }),
  });
  const subId = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'sub1admin').id;
  await admin.req('PATCH', `/api/admin/users/${subId}`, { status: 'active', role: 'admin' });
  await admin.req('PATCH', '/api/admin/settings', { emailVerification: s.emailVerification });
  const sub = new Client();
  assert.equal((await sub.req('POST', '/api/auth/login', { username: 'sub1admin', password: 'sub1-pass' })).status, 200);
  const now = (await sub.req('GET', '/api/admin/settings')).json.settings;
  assert.equal((await sub.req('PATCH', '/api/admin/settings', { cdnEnabled: true, cdnFolder: '사진' })).status, 403);
  assert.equal((await sub.req('PATCH', '/api/admin/settings', { cdnDomain: 'https://evil.example' })).status, 403);
  // The whole page saved with the CDN values as they are: fine.
  const same = await sub.req('PATCH', '/api/admin/settings', { ...now, legalVersion: undefined, siteName: now.siteName });
  assert.equal(same.status, 200, JSON.stringify(same.json));
  assert.equal((await admin.req('GET', '/api/admin/settings')).json.settings.cdnFolder, s.cdnFolder);
});

test('permissions follow folders renamed or moved, in the app or on the NAS itself', async () => {
  fs.mkdirSync(path.join(files, '따라갈', '안쪽'), { recursive: true });
  fs.mkdirSync(path.join(files, '옮김'), { recursive: true });
  const g = (await admin.req('POST', '/api/admin/groups', { name: '따라가기' })).json.group;
  await admin.req('PATCH', `/api/admin/groups/${g.id}`, { folders: [{ path: '따라갈', perms: ['list', 'open'] }, { path: '따라갈/안쪽', perms: [] }] });
  const inv = (await admin.req('POST', '/api/admin/invites', { days: 1, maxUses: 1, folders: ['따라갈'] })).json.invite;
  const groupFolders = async () =>
    ((await admin.req('GET', '/api/admin/groups')).json.groups.find((x: { id: number }) => x.id === g.id).folders as { path: string }[]).map((f) => f.path).sort();
  const inviteFolders = async () => (await admin.req('GET', '/api/admin/invites')).json.invites.find((i: { code: string }) => i.code === inv.code).folders;

  // Moved on the NAS (not through the site): found again by the folder's identity on the disk.
  fs.renameSync(path.join(files, '따라갈'), path.join(files, '옮김', '따라온'));
  await admin.req('GET', '/api/admin/folders');
  assert.deepEqual(await groupFolders(), ['옮김/따라온', '옮김/따라온/안쪽']);
  assert.deepEqual(await inviteFolders(), ['옮김/따라온']);

  // Renamed in the app: everything moves at once, the invite too.
  assert.equal((await admin.req('POST', '/api/fs/rename', { path: '옮김/따라온', name: '새이름' })).status, 200);
  assert.deepEqual(await groupFolders(), ['옮김/새이름', '옮김/새이름/안쪽']);
  assert.deepEqual(await inviteFolders(), ['옮김/새이름']);

  // And on the NAS once more after that (what the site remembers moved along with the rename).
  fs.renameSync(path.join(files, '옮김', '새이름'), path.join(files, '다시옮김'));
  await admin.req('GET', '/api/admin/folders');
  assert.deepEqual(await groupFolders(), ['다시옮김', '다시옮김/안쪽']);
});

test('review 4: moving a folder together with something inside it; a lost upload piece; a file that changed while it was being resumed', async () => {
  // Picked in search results: a folder and a file inside it. The file goes along with its folder, once.
  for (const [p, n] of [['', '겹침'], ['겹침', '안'], ['', '겹침도착']]) assert.equal((await admin.req('POST', '/api/fs/mkdir', { path: p, name: n })).status, 201);
  fs.writeFileSync(path.join(files, '겹침', '안', 'a.txt'), 'a');
  const link = (await admin.req('POST', '/api/shares', { path: '겹침/안' })).json.share.id as string;
  const mv = await admin.req('POST', '/api/fs/move', { paths: ['겹침/안/a.txt', '겹침'], to: '겹침도착' });
  assert.equal(mv.status, 200, JSON.stringify(mv.json));
  assert.deepEqual(mv.json.paths, ['겹침도착/겹침']);
  assert.equal((await fetch(`${base}/api/s/${link}`)).status, 200);
  const del = await admin.req('POST', '/api/fs/delete', { paths: ['겹침도착/겹침', '겹침도착/겹침/안/a.txt'] });
  assert.equal(del.status, 200, JSON.stringify(del.json));
  assert.equal(del.json.trashed, 1);

  // The half-received file is gone from the disk: the piece must not count as kept.
  const MB = 1024 * 1024;
  const up = (await admin.req('POST', '/api/uploads', { dir: '겹침도착', name: 'lost.bin', size: 2 * MB })).json;
  fs.rmSync(path.join(files, '.aurora', 'uploads', `${up.id}.part`));
  const put = await admin.req('PUT', `/api/uploads/${up.id}?offset=0`, undefined, Buffer.alloc(MB, 1));
  assert.equal(put.status, 404, JSON.stringify(put.json));

  // Resuming a download: only continued if it is still the same file, else sent from the start.
  const f = path.join(files, '겹침도착', 'resume.txt');
  fs.writeFileSync(f, 'first version');
  const url = `${base}/api/fs/file?path=${encodeURIComponent('겹침도착/resume.txt')}`;
  const get = (headers: Record<string, string>) => fetch(url, { headers: { cookie: admin.cookie, ...headers } });
  const first = await get({});
  const etag = first.headers.get('etag')!;
  const modified = first.headers.get('last-modified')!;
  await first.text();
  for (const tag of [etag, modified]) {
    const more = await get({ range: 'bytes=6-', 'if-range': tag });
    assert.equal(more.status, 206);
    assert.equal(await more.text(), 'version');
  }
  fs.writeFileSync(f, 'a completely new file');
  fs.utimesSync(f, new Date(), new Date(Date.now() + 60_000));
  for (const tag of [etag, modified]) {
    const fresh = await get({ range: 'bytes=6-', 'if-range': tag });
    assert.equal(fresh.status, 200);
    assert.equal(await fresh.text(), 'a completely new file');
  }
});

test('review 4: subtitles named exactly like the video; repeated searches; a locked id on the resend screen; a refused link change', async () => {
  const dir = path.join(files, '겹침도착');
  for (const n of ['Movie.WEB.mkv', 'Movie.WEB.srt', 'Movie.WEB.jpn.srt', 'Movie.srt']) fs.writeFileSync(path.join(dir, n), '');
  const tracks = (await admin.req('GET', `/api/fs/subtitles?path=${encodeURIComponent('겹침도착/Movie.WEB.mkv')}`)).json.tracks as { path: string; label: string }[];
  assert.deepEqual(tracks.map((t) => [t.path.split('/').pop(), t.label]).sort(), [['Movie.WEB.jpn.srt', '日本語'], ['Movie.WEB.srt', '자막']]);

  // The search page asking again for what it already shows isn't another search.
  const searches = async () => ((await admin.req('GET', '/api/admin/activity?action=search&limit=200')).json.activity as unknown[]).length;
  const s0 = await searches();
  await admin.req('GET', '/api/fs/search?q=Movie');
  await admin.req('GET', '/api/fs/search?q=Movie&refresh=1');
  assert.equal(await searches(), s0 + 1);

  // A locked id: the "send the code again" form can't be used to go on guessing.
  const resend = (password: string, ip: string) =>
    fetch(base + '/api/auth/resend', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': ip }, body: JSON.stringify({ username: 'ghost77', password }) });
  for (let i = 0; i < 10; i++) assert.equal((await resend('wrong-pass', `203.0.113.${130 + i}`)).status, 401);
  assert.equal((await resend('wrong-pass', '203.0.113.199')).status, 429);

  // One wrong value in a link change: nothing of it is saved.
  const id = (await admin.req('POST', '/api/shares', { path: '겹침도착', days: 7 })).json.share.id as string;
  const mine = async () => ((await admin.req('GET', '/api/shares')).json.shares as { id: string; expiresAt: number | null; maxDownloads: number | null }[]).find((x) => x.id === id)!;
  const was = await mine();
  assert.equal((await admin.req('PATCH', `/api/shares/${id}`, { days: null, maxDownloads: 5, password: 'x' })).status, 400);
  const now = await mine();
  assert.deepEqual([now.expiresAt, now.maxDownloads], [was.expiresAt, was.maxDownloads]);
});

test('review 4: leaving a converted video while it is being looked at frees its place', async () => {
  const ff = process.env.FFMPEG_PATH || 'ffmpeg';
  fs.mkdirSync(path.join(files, '겹침도착'), { recursive: true });
  const src = path.join(files, '겹침도착', '긴영상.avi');
  const made = spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x480:rate=25', '-t', '120', '-c:v', 'mpeg4', '-q:v', '5', src]);
  if (made.status !== 0) return; // no ffmpeg here
  const url = `${base}/api/fs/play?path=${encodeURIComponent('겹침도착/긴영상.avi')}`;
  // Gone before the answer starts, at one moment or another (reading the video's codec takes a little while).
  for (let i = 0; i < 12; i++) {
    const ctl = new AbortController();
    const r = fetch(url, { headers: { cookie: admin.cookie }, signal: ctl.signal }).catch(() => null);
    setTimeout(() => ctl.abort(), 20 + i * 8);
    await r;
  }
  await new Promise((r) => setTimeout(r, 1500));
  const ctl = new AbortController();
  const ok = await fetch(url, { headers: { cookie: admin.cookie }, signal: ctl.signal });
  assert.equal(ok.status, 200);
  ctl.abort();
  await new Promise((r) => setTimeout(r, 500));
});

test('review 4: a file that disappears while a zip is being made ends that download, not the server', async () => {
  const dir = path.join(files, '겹침도착', '묶음');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, '1.bin'), Buffer.alloc(60 * 1024 * 1024));
  fs.writeFileSync(path.join(dir, '2.bin'), Buffer.alloc(1024));
  const { url } = (await admin.req('POST', '/api/fs/zip', { paths: ['겹침도착/묶음'] })).json;
  const res = await fetch(base + url, { headers: { cookie: admin.cookie } });
  assert.equal(res.status, 200);
  const reader = res.body!.getReader();
  await reader.read();
  await new Promise((r) => setTimeout(r, 300));
  fs.rmSync(path.join(dir, '2.bin'));
  await assert.rejects(async () => {
    for (;;) if ((await reader.read()).done) return;
  });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await fetch(base + '/healthz')).status, 200);
});

test('activity log: one opening is one line, a cached copy still counts, and lines say what was done', async () => {
  const dir = path.join(files, '기록확인');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'v.mp4'), 'x'.repeat(500));
  fs.writeFileSync(path.join(dir, 't.txt'), 'hello');
  const lines = async (action: string) => (await admin.req('GET', `/api/admin/activity?action=${action}&limit=50`)).json.activity as { path: string; detail: string | null; ip: string | null }[];
  const get = (p: string, headers: Record<string, string> = {}) => fetch(`${base}/api/fs/file?path=${encodeURIComponent(p)}`, { headers: { cookie: admin.cookie, ...headers } });
  // Safari asks for two bytes, then for everything.
  for (const range of ['bytes=0-1', 'bytes=0-', 'bytes=0-499']) await (await get('기록확인/v.mp4', { range })).arrayBuffer();
  assert.equal((await lines('view')).filter((l) => l.path === '기록확인/v.mp4').length, 1);
  // The browser has this very file already: nothing is sent, but it was opened.
  const etag = 'W/"' + (5).toString(36) + '-' + Math.floor(fs.statSync(path.join(dir, 't.txt')).mtimeMs).toString(36) + '"';
  assert.equal((await get('기록확인/t.txt', { 'if-none-match': etag })).status, 304);
  assert.equal((await lines('view')).filter((l) => l.path === '기록확인/t.txt').length, 1);

  // A canceled upload names the file, a purge what was purged, a link change what changed.
  const up = (await admin.req('POST', '/api/uploads', { dir: '기록확인', name: '그만.bin', size: 10 })).json;
  await admin.req('DELETE', `/api/uploads/${up.id}`);
  assert.equal((await lines('upload-cancel'))[0].path, '기록확인/그만.bin');
  await admin.req('POST', '/api/fs/delete', { paths: ['기록확인/t.txt'] });
  const item = (await admin.req('GET', '/api/trash')).json.items.find((t: { originalPath: string }) => t.originalPath === '기록확인/t.txt');
  await admin.req('POST', '/api/trash/purge', { ids: [item.id] });
  assert.equal((await lines('purge'))[0].detail, '1개: 기록확인/t.txt');
  const id = (await admin.req('POST', '/api/shares', { path: '기록확인' })).json.share.id as string;
  await admin.req('PATCH', `/api/shares/${id}`, { days: null, maxDownloads: 3 });
  assert.equal((await lines('share-edit'))[0].detail, `/s/${id} · 기한: 없음 · 횟수: 3번까지`);

  // A visitor opening the link belongs to 공유, not 읽기.
  await fetch(`${base}/api/s/${id}`, { headers: { 'x-forwarded-for': '203.0.113.222' } });
  const has = async (kind: string) => ((await admin.req('GET', `/api/admin/activity?kind=${kind}&limit=100`)).json.activity as { path: string }[]).some((l) => l.path === `s/${id}`);
  assert.deepEqual([await has('share'), await has('read')], [true, false]);

  // A wrong password at "send the code again" that gets the address blocked says so in the log.
  const blocked = (await lines('ip-blocked')).length;
  for (let i = 0; i < 4; i++)
    await fetch(base + '/api/auth/resend', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '203.0.113.240' }, body: JSON.stringify({ username: `nobody${i}`, password: 'wrong-pass' }) });
  assert.equal((await lines('ip-blocked')).length, blocked + 1);

  // Settings and 유지보수 in words.
  const days = (await admin.req('GET', '/api/admin/settings')).json.settings.trashDays as number;
  await admin.req('PATCH', '/api/admin/settings', { trashDays: days + 1 });
  assert.equal((await lines('settings'))[0].detail, `휴지통 보관 기간(일): ${days} → ${days + 1}`);
  await admin.req('PATCH', '/api/admin/settings', { trashDays: days });
  await admin.req('POST', '/api/admin/maintenance', { action: 'usage' });
  assert.equal((await lines('maintenance'))[0].detail, '저장 공간 다시 계산');
  // Wiping the log leaves who, when and from where.
  await admin.req('POST', '/api/admin/maintenance', { action: 'activity' });
  const wiped = (await admin.req('GET', '/api/admin/activity?limit=10')).json.activity as { action: string; ip: string | null; detail: string }[];
  assert.deepEqual(wiped.map((l) => l.action), ['clear-log']);
  assert.ok(wiped[0].ip);
});

test('restoring gives a file back to its owner; wiping the log keeps what was downloaded today', async () => {
  const m = new Client();
  const inv = (await admin.req('POST', '/api/admin/invites', { days: 1, maxUses: 1 })).json.invite.code;
  const joined = await fetch(base + '/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': '203.0.113.250' }, // sign-ups are limited per address
    body: JSON.stringify({ agree: true, username: 'owner1', name: '주인', password: 'owner1-pass', inviteCode: inv }),
  });
  assert.equal(joined.status, 201);
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'owner1').id;
  fs.mkdirSync(path.join(files, '되살림'), { recursive: true });
  await admin.req('PATCH', `/api/admin/users/${id}`, {
    status: 'active',
    folders: [{ path: '되살림', perms: ['list', 'open', 'download', 'upload', 'mkdir', 'edit', 'delete'], ownOnly: true }],
    downloadDailyGB: 10 / 1024 / 1024, // 10 KB a day
  });
  assert.equal((await m.req('POST', '/api/auth/login', { username: 'owner1', password: 'owner1-pass' })).status, 200);
  const put = async (c: Client, dir: string, name: string, size: number) => {
    const up = (await c.req('POST', '/api/uploads', { dir, name, size })).json;
    assert.equal((await c.req('PUT', `/api/uploads/${up.id}?offset=0`, undefined, Buffer.alloc(size, 1))).status, 200);
  };
  const uploaded = async () => (await m.req('GET', '/api/me/usage')).json.uploaded as number;
  // A folder of theirs with their file and one of the admin's in it.
  assert.equal((await m.req('POST', '/api/fs/mkdir', { path: '되살림', name: '묶음_1' })).status, 201);
  await put(m, '되살림/묶음_1', '내것.bin', 6 * 1024);
  await put(admin, '되살림/묶음_1', '관리자것.bin', 100);
  assert.equal(await uploaded(), 6 * 1024);

  assert.equal((await admin.req('POST', '/api/fs/delete', { paths: ['되살림/묶음_1'] })).status, 200);
  assert.equal(await uploaded(), 0);
  const item = (await admin.req('GET', '/api/trash')).json.items.find((t: { originalPath: string }) => t.originalPath === '되살림/묶음_1');
  fs.mkdirSync(path.join(files, '되살림', '묶음_1')); // the name is taken meanwhile: it comes back as "묶음_1 (1)"
  const back = (await admin.req('POST', '/api/trash/restore', { ids: [item.id] })).json.paths[0] as string;
  assert.equal(back, '되살림/묶음_1 (1)');
  assert.equal(await uploaded(), 6 * 1024);
  assert.equal((await m.req('POST', '/api/fs/rename', { path: `${back}/관리자것.bin`, name: 'x.bin' })).status, 403);
  assert.equal((await m.req('POST', '/api/fs/rename', { path: `${back}/내것.bin`, name: '바꿈.bin' })).status, 200);

  // 6 KB of the 10 KB used; after the log is wiped another 6 KB is still too much, and no odd line shows.
  const get = () => fetch(`${base}/api/fs/file?dl=1&path=${encodeURIComponent(`${back}/바꿈.bin`)}`, { headers: { cookie: m.cookie } });
  const one = await get();
  assert.equal(one.status, 200);
  await one.arrayBuffer();
  assert.equal((await get()).status, 429);
  for (let i = 0; i < 2; i++) assert.equal((await admin.req('POST', '/api/admin/maintenance', { action: 'activity' })).status, 200);
  assert.equal((await get()).status, 429);
  const log = (await admin.req('GET', '/api/admin/activity?limit=10')).json.activity as { action: string }[];
  assert.deepEqual(log.map((l) => l.action), ['clear-log']);
});
