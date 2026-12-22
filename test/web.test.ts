// Screen tests: a real browser opens the built pages (web/dist) on a fresh server.
// Needs `npm run build` first and an installed Chrome or Edge (playwright-core drives it); skipped without them.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'data', `web-${process.pid}`);
const files = path.join(tmp, 'files');
const PORT = 3600 + (process.pid % 90);
const base = `http://localhost:${PORT}`;
const built = fs.existsSync(path.join(root, 'web', 'dist', 'index.html'));
let server: ChildProcess;
let browser: Browser | null = null;

const post = (url: string, body: unknown, cookie = '') =>
  fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

/** The installed browser: Edge on Windows, Chrome elsewhere (GitHub's Ubuntu runners have it). */
async function launch(): Promise<Browser | null> {
  for (const channel of process.platform === 'win32' ? ['msedge', 'chrome'] : ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // not installed: try the next one
    }
  }
  return null;
}

before(async () => {
  if (!built) return;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(path.join(files, '사진'), { recursive: true });
  fs.writeFileSync(path.join(files, '사진', '메모.txt'), '화면 테스트');
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.ts'], {
    cwd: root,
    // The sky's outside services point nowhere: no real weather or map calls from a test.
    env: { ...process.env, PORT: String(PORT), DATA_DIR: path.join(tmp, 'db'), FILES_ROOT: files, LOG_LEVEL: 'warn', SKY_SERVICES_URL: 'http://127.0.0.1:9', UPDATE_REGISTRY_URL: 'http://127.0.0.1:9' },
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
  assert.equal((await post('/api/setup', { siteName: '화면 시험', username: 'boss', name: '대장', password: 'boss-password', folders: [], signupOpen: true })).status, 200);
  browser = await launch();
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    const exited = new Promise((r) => server.once('exit', r));
    server.kill();
    await exited;
  }
  for (let i = 0; i < 10; i++) {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
});

/** A page that records script errors; reduced motion so nothing waits on an animation. */
async function open(width = 1400, height = 900): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const ctx = await browser!.newContext({ viewport: { width, height }, locale: 'ko-KR', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    // A refused request shows up as a console error too; those are checked by the API tests, not here.
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  return { page, errors, close: () => ctx.close() };
}

async function logIn(page: Page, username: string, password: string) {
  await page.goto(base + '/login');
  // (The sign-up form sits hidden next to it with the same labels.)
  await page.locator('#login-id').fill(username);
  await page.locator('#login-pw').fill(password);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.waitForURL(/\/files/);
}

test('screens: log in, files, a preview, 관리 and the license list open without script errors', async (t) => {
  if (!built) return t.skip('web/dist is not built (npm run build)');
  if (!browser) return t.skip('no Chrome or Edge to drive');
  const { page, errors, close } = await open();
  try {
    await page.goto(base + '/files');
    await page.waitForURL(/\/login/);
    await page.getByRole('heading', { name: /어디서든/ }).waitFor();
    assert.ok(await page.getByRole('link', { name: '라이선스' }).isVisible());

    await logIn(page, 'boss', 'boss-password');
    // (The folder in the list, not the 사진 page in the menu.)
    await page.locator('main').getByText('사진', { exact: true }).first().click();
    await page.waitForURL(/\/files\/%EC%82%AC%EC%A7%84|\/files\/사진/);
    await page.getByText('메모.txt').first().click();
    await page.getByText('화면 테스트').waitFor();
    await page.keyboard.press('Escape');

    // 관리 is loaded on first use (its own file): it must still open.
    await page.goto(base + '/admin');
    await page.getByRole('heading', { name: '관리' }).first().waitFor();

    const lic = await page.request.get(base + '/licenses.txt');
    assert.equal(lic.status(), 200);
    assert.match(await lic.text(), /PolyForm Strict License 1\.0\.0/);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test('screens: a member on a phone sees no 저장 공간 tab and cannot open it', async (t) => {
  if (!built) return t.skip('web/dist is not built (npm run build)');
  if (!browser) return t.skip('no Chrome or Edge to drive');
  // A member: signs up, the admin lets them in with one folder.
  assert.equal((await post('/api/auth/signup', { agree: true, username: 'mem1', name: '회원', password: 'mem1-pass' })).status, 201);
  const login = await post('/api/auth/login', { username: 'boss', password: 'boss-password' });
  const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const list = (await (await fetch(base + '/api/admin/users', { headers: { cookie } })).json()) as { users: { id: number; username: string }[] };
  const id = list.users.find((u) => u.username === 'mem1')!.id;
  const ok = await fetch(`${base}/api/admin/users/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: base, cookie },
    body: JSON.stringify({ status: 'active', folders: [{ path: '사진', perms: ['list', 'open'] }] }),
  });
  assert.equal(ok.status, 200);

  const { page, errors, close } = await open(390, 844);
  try {
    await logIn(page, 'mem1', 'mem1-pass');
    await page.getByRole('button', { name: '메뉴', exact: true }).click();
    await page.getByRole('link', { name: '최근 파일' }).first().waitFor();
    assert.equal(await page.getByRole('link', { name: '저장 공간' }).count(), 0);
    // Of the server only how long it has been up.
    await page.getByText('켜진 지').last().waitFor({ timeout: 10_000 });
    for (const gone of ['저장 공간', 'CPU', '메모리', '비어 있어요']) assert.equal(await page.getByText(gone).count(), 0, gone);
    await page.goto(base + '/storage');
    await page.waitForURL(/\/files/);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});
