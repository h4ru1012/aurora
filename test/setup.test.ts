// First-run wizard: a fresh server with no admin.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'data', `setup-${process.pid}`);
const PORT = 3800 + (process.pid % 90);
const base = `http://localhost:${PORT}`;
let server: ChildProcess;
let log = '';

const post = (url: string, body: unknown) =>
  fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) });

before(async () => {
  fs.rmSync(tmp, { recursive: true, force: true });
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(PORT), DATA_DIR: path.join(tmp, 'db'), FILES_ROOT: path.join(tmp, 'files'), LOG_LEVEL: 'warn', SKY_SERVICES_URL: 'http://127.0.0.1:9', UPDATE_REGISTRY_URL: 'http://127.0.0.1:9' };
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  server.stdout!.on('data', (c: Buffer) => (log += c.toString()));
  for (let i = 0; i < 50 && !/처음 실행이에요/.test(log); i++) await new Promise((r) => setTimeout(r, 200));
});

after(async () => {
  const exited = new Promise((r) => server.once('exit', r));
  server.kill();
  await exited;
  for (let i = 0; i < 10; i++) {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
});

test('before setup only the local network gets in; wizard creates the admin once', async () => {
  assert.match(log, /처음 실행이에요/);
  assert.equal((await (await fetch(base + '/api/me')).json()).setupRequired, true);

  // Same machine, but relayed for an internet visitor (nginx / Cloudflare headers): blocked.
  for (const h of [{ 'x-forwarded-for': '8.8.8.8' } as Record<string, string>, { 'x-real-ip': '1.2.3.4' }, { 'cf-connecting-ip': '203.0.113.9' }, { forwarded: 'for=198.51.100.7' }]) {
    const r = await fetch(base + '/setup', { headers: h });
    assert.equal(r.status, 403, JSON.stringify(h));
  }
  // Relayed for a LAN visitor: fine.
  assert.equal((await fetch(base + '/api/setup', { headers: { 'x-forwarded-for': '192.168.0.20' } })).status, 200);

  const body = { siteName: '우리집', username: 'owner1', name: '주인', password: 'owner-pass', folders: ['사진'], signupOpen: false, cdnEnabled: true, cdnFolder: 'pub' };
  const outside = await fetch(base + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '8.8.8.8' }, body: JSON.stringify(body) });
  assert.equal(outside.status, 403);

  const ok = await post('/api/setup', body);
  assert.equal(ok.status, 200);
  const cookie = ok.headers.getSetCookie().find((c) => c.startsWith('aurora_session='))!.split(';')[0];
  const me = await (await fetch(base + '/api/me', { headers: { cookie } })).json();
  assert.equal(me.user.role, 'admin');
  assert.equal(me.siteName, '우리집');
  assert.equal(me.setupRequired, false);
  assert.ok(fs.existsSync(path.join(tmp, 'files', '사진')));
  assert.ok(fs.existsSync(path.join(tmp, 'files', 'pub')));

  // After setup the site is open to everyone again (login page), and the wizard is closed.
  assert.equal((await fetch(base + '/login', { headers: { 'x-forwarded-for': '8.8.8.8' } })).status, 200);
  assert.equal((await post('/api/setup', { ...body, username: 'thief1' })).status, 409);
  assert.equal((await post('/api/auth/signup', { agree: true, username: 'guest1', name: 'g', password: 'guest-pass' })).status, 403);
});
