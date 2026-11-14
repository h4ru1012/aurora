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
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(PORT), DATA_DIR: path.join(tmp, 'db'), FILES_ROOT: path.join(tmp, 'files'), LOG_LEVEL: 'warn' };
  delete env.ADMIN_PASSWORD;
  delete env.ADMIN_USERNAME;
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  server.stdout!.on('data', (c: Buffer) => (log += c.toString()));
  for (let i = 0; i < 50 && !/설치 코드:/.test(log); i++) await new Promise((r) => setTimeout(r, 200));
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

test('wizard needs the code from the log, creates the admin once', async () => {
  const code = /설치 코드:\s+(\S+)/.exec(log)?.[1];
  assert.ok(code, 'code printed in the log');
  assert.equal((await (await fetch(base + '/api/me')).json()).setupRequired, true);

  const body = { code: 'WRONG-1', siteName: '우리집', username: 'owner1', name: '주인', password: 'owner-pass', folders: ['사진'], signupOpen: false, cdnEnabled: true, cdnFolder: 'pub' };
  assert.equal((await post('/api/setup', body)).status, 403);
  assert.equal((await post('/api/setup/check', { code: code!.toLowerCase() })).status, 200);

  const ok = await post('/api/setup', { ...body, code });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.getSetCookie()[0].split(';')[0];
  const me = await (await fetch(base + '/api/me', { headers: { cookie } })).json();
  assert.equal(me.user.role, 'admin');
  assert.equal(me.siteName, '우리집');
  assert.equal(me.setupRequired, false);
  assert.ok(fs.existsSync(path.join(tmp, 'files', '사진')));
  assert.ok(fs.existsSync(path.join(tmp, 'files', 'pub')));

  // Can't run it again, even with the old code.
  assert.equal((await post('/api/setup', { ...body, code, username: 'thief1' })).status, 409);
  // Signup was closed in the wizard.
  assert.equal((await post('/api/auth/signup', { username: 'guest1', name: 'g', password: 'guest-pass' })).status, 403);
});
