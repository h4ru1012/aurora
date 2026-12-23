// 디스코드 연결: members link their Discord account before using the site (against a fake Discord).
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'data', `discord-${process.pid}`);
const PORT = 3700 + (process.pid % 90);
const FAKE = PORT + 100;
const base = `http://localhost:${PORT}`;
let server: ChildProcess;
let fake: http.Server;

// The fake Discord: a code gives a token, a token gives an account.
const accounts: Record<string, { id: string; username: string; global_name: string | null }> = {
  tokA: { id: '111111111111', username: 'alice_dc', global_name: '앨리스' },
  tokB: { id: '222222222222', username: 'bob_dc', global_name: null },
  tokC: { id: '333333333333', username: 'erin_dc', global_name: null },
  tokD: { id: '444444444444', username: 'fran_dc', global_name: null },
  tokE: { id: '555555555555', username: 'dave_dc', global_name: '데이브' },
};
const codes: Record<string, string> = { codeA: 'tokA', codeA2: 'tokA', codeB: 'tokB', codeC: 'tokC', codeD: 'tokD', codeE: 'tokE', codeE2: 'tokE' };
let lastTokenBody = '';

let visitors = 0;
class Client {
  cookie = '';
  /** Each visitor comes from its own address (signing up is limited per address). */
  ip = `10.0.0.${++visitors}`;
  async req(method: string, url: string, body?: unknown) {
    const headers: Record<string, string> = { origin: base, 'x-forwarded-for': this.ip };
    if (this.cookie) headers.cookie = this.cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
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
    return { status: res.status, json, location: res.headers.get('location') ?? '' };
  }
  /** Start linking, then come back from Discord with this code (or an error). */
  async link(code: string | null, opts: { error?: string; state?: string } = {}) {
    const start = await this.req('GET', '/api/me/discord/start');
    assert.equal(start.status, 302);
    const url = new URL(start.location);
    assert.equal(url.origin + url.pathname, 'https://discord.com/oauth2/authorize');
    assert.equal(url.searchParams.get('client_id'), 'test-client');
    assert.equal(url.searchParams.get('scope'), 'identify');
    assert.equal(url.searchParams.get('redirect_uri'), `${base}/api/auth/discord/callback`);
    const q = new URLSearchParams({ state: opts.state ?? url.searchParams.get('state')! });
    if (code) q.set('code', code);
    if (opts.error) q.set('error', opts.error);
    const back = await this.req('GET', `/api/auth/discord/callback?${q}`);
    assert.equal(back.status, 302);
    return back.location;
  }
}

const admin = new Client();

before(async () => {
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(path.join(tmp, 'files', '사진'), { recursive: true });
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (status: number, j: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(j));
      };
      if (req.method === 'POST' && req.url === '/oauth2/token') {
        lastTokenBody = body;
        const tok = codes[new URLSearchParams(body).get('code') ?? ''];
        return tok ? send(200, { access_token: tok, token_type: 'Bearer' }) : send(400, { error: 'invalid_grant' });
      }
      if (req.method === 'GET' && req.url === '/users/@me') {
        const acc = accounts[(req.headers.authorization ?? '').replace(/^Bearer /, '')];
        return acc ? send(200, { ...acc, discriminator: '0' }) : send(401, { message: '401: Unauthorized' });
      }
      send(404, {});
    });
  });
  await new Promise<void>((r) => fake.listen(FAKE, r));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      PUBLIC_URL: base,
      DATA_DIR: path.join(tmp, 'db'),
      FILES_ROOT: path.join(tmp, 'files'),
      LOG_LEVEL: 'error',
      SKY_SERVICES_URL: 'http://127.0.0.1:9', // (nothing outside is asked)
      UPDATE_REGISTRY_URL: 'http://127.0.0.1:9',
      TRUST_PROXY: '127.0.0.1',
      MAIL_CAPTURE_DIR: path.join(tmp, 'mail'),
      DISCORD_CLIENT_ID: 'test-client',
      DISCORD_CLIENT_SECRET: 'test-secret',
      DISCORD_API_URL: `http://localhost:${FAKE}`,
    },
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
  assert.equal((await admin.req('POST', '/api/setup', { siteName: 't', username: 'boss', name: 'boss', password: 'boss-password', folders: ['사진'], signupOpen: true })).status, 200);
  assert.equal((await admin.req('POST', '/api/auth/login', { username: 'boss', password: 'boss-password' })).status, 200);
  // Mail is captured to files; the e-mail step is switched on only where a test needs it.
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { emailVerification: false })).status, 200);
});

after(async () => {
  fake?.close();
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

/** A member from before the rule: approved while linking wasn't asked yet. */
async function member(username: string): Promise<{ c: Client; id: number }> {
  const c = new Client();
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { discordLinkRequired: false })).status, 200);
  const s = await c.req('POST', '/api/auth/signup', { username, name: username, password: 'member-pass', agree: true });
  assert.ok(s.status < 300, JSON.stringify(s.json));
  const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === username).id as number;
  assert.equal((await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active', folders: [{ path: '사진', perms: ['list', 'open'] }] })).status, 200);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { discordLinkRequired: true })).status, 200);
  assert.equal((await c.req('POST', '/api/auth/login', { username, password: 'member-pass' })).status, 200);
  return { c, id };
}

const idOf = async (username: string) => (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === username) as { id: number; needsDiscord: boolean; discord: { username: string } | null; status: string };

/** Follow a signup pass to Discord and back (not logged in), answering with this code or an error. */
async function signupLink(c: Client, pass: string, code: string | null, error?: string) {
  const start = await c.req('GET', `/api/auth/signup/discord?pass=${encodeURIComponent(pass)}`);
  assert.equal(start.status, 302);
  const url = new URL(start.location);
  assert.equal(url.origin + url.pathname, 'https://discord.com/oauth2/authorize');
  const q = new URLSearchParams({ state: url.searchParams.get('state')! });
  if (code) q.set('code', code);
  if (error) q.set('error', error);
  return (await c.req('GET', `/api/auth/discord/callback?${q}`)).location;
}

test('signing up: e-mail, then Discord, and only then can the admin approve', async () => {
  // Without a mail step the signup answer itself carries the Discord pass.
  const c = new Client();
  const s = await c.req('POST', '/api/auth/signup', { username: 'dave0001', name: 'dave', password: 'member-pass', agree: true });
  assert.equal(s.status, 201);
  assert.equal(typeof s.json.discordPass, 'string');
  const dave = await idOf('dave0001');
  assert.equal(dave.needsDiscord, true);
  // Not approvable yet.
  const early = await admin.req('PATCH', `/api/admin/users/${dave.id}`, { status: 'active' });
  assert.equal(early.status, 400);
  assert.match(early.json.error, /디스코드/);
  // A half-finished link sent to someone else's browser doesn't work there (the cookie of the starting browser is missing).
  const started = await c.req('GET', `/api/auth/signup/discord?pass=${encodeURIComponent(s.json.discordPass)}`);
  const sentState = new URL(started.location).searchParams.get('state')!;
  const victim = new Client();
  assert.equal((await victim.req('GET', `/api/auth/discord/callback?code=codeB&state=${sentState}`)).location, '/login?signup-discord=expired');
  assert.equal((await idOf('dave0001')).discord, null);
  // A made-up pass, a cancel: back to the login screen with the reason, nothing saved.
  assert.equal((await c.req('GET', '/api/auth/signup/discord?pass=made-up')).location, '/login?signup-discord=expired');
  assert.equal(await signupLink(c, s.json.discordPass, null, 'access_denied'), '/login?signup-discord=cancelled');
  // Linked; another applicant can't use the same Discord account.
  assert.equal(await signupLink(c, s.json.discordPass, 'codeE'), '/login?signup-discord=linked');
  const e = new Client();
  const se = await e.req('POST', '/api/auth/signup', { username: 'erin0001', name: 'erin', password: 'member-pass', agree: true });
  assert.equal(await signupLink(e, se.json.discordPass, 'codeE2'), '/login?signup-discord=taken');
  // Coming back later: logging in shows the Discord step again, with a new pass.
  const back = await e.req('POST', '/api/auth/login', { username: 'erin0001', password: 'member-pass' });
  assert.equal(back.status, 403);
  assert.equal(back.json.discordUnlinked, true);
  assert.equal(await signupLink(e, back.json.discordPass, 'codeC'), '/login?signup-discord=linked');
  // Both linked: still waiting for the admin, then approved and in.
  assert.equal((await e.req('POST', '/api/auth/login', { username: 'erin0001', password: 'member-pass' })).json.error, '아직 관리자 승인을 기다리고 있어요.');
  assert.equal((await idOf('dave0001')).discord?.username, 'dave_dc');
  assert.equal((await idOf('dave0001')).needsDiscord, false);
  assert.equal((await admin.req('PATCH', `/api/admin/users/${dave.id}`, { status: 'active', folders: [{ path: '사진', perms: ['list', 'open'] }] })).status, 200);
  assert.equal((await c.req('POST', '/api/auth/login', { username: 'dave0001', password: 'member-pass' })).status, 200);
  assert.equal((await c.req('GET', photos)).status, 200);
  // A pass is no use once the account is approved.
  assert.equal((await c.req('GET', `/api/auth/signup/discord?pass=${encodeURIComponent(s.json.discordPass)}`)).location, '/login?signup-discord=expired');

  // With e-mail verification on: the code step hands over the Discord pass.
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { emailVerification: true })).status, 200);
  const f = new Client();
  const sf = await f.req('POST', '/api/auth/signup', { username: 'fran0001', name: 'fran', password: 'member-pass', agree: true, email: 'fran@example.com' });
  assert.equal(sf.json.emailSent, true);
  assert.equal(sf.json.discordPass, null);
  const mails = fs.readdirSync(path.join(tmp, 'mail')).map((n) => JSON.parse(fs.readFileSync(path.join(tmp, 'mail', n), 'utf8')) as { to: string; text: string });
  const code = /인증 코드: (\d{4}) (\d{4})/.exec(mails.filter((m) => m.to === 'fran@example.com').pop()!.text)!.slice(1).join('');
  const v = await f.req('POST', '/api/auth/verify', { username: 'fran0001', code });
  assert.equal(v.status, 200);
  assert.equal(typeof v.json.discordPass, 'string');
  assert.equal((await admin.req('PATCH', `/api/admin/users/${(await idOf('fran0001')).id}`, { status: 'active' })).status, 400);
  assert.equal(await signupLink(f, v.json.discordPass, 'codeD'), '/login?signup-discord=linked');
  assert.equal((await admin.req('PATCH', `/api/admin/users/${(await idOf('fran0001')).id}`, { status: 'active' })).status, 200);
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { emailVerification: false })).status, 200);
});

const photos = '/api/fs/list?path=' + encodeURIComponent('사진');

test('members link Discord before using the site; one account per member; admin can unlink', async () => {
  // The 최고관리자 is never asked.
  const boss = (await admin.req('GET', '/api/me')).json.user;
  assert.equal(boss.discordOn, true);
  assert.equal(boss.needsDiscord, false);
  // The settings page tells the admin which values arrived (never the values) and the redirect to register.
  const setup = (await admin.req('GET', '/api/admin/settings')).json.discord;
  assert.deepEqual(setup, { clientId: true, clientSecret: true, redirectUri: `${base}/api/auth/discord/callback`, publicUrlSet: true });
  assert.ok(!JSON.stringify((await admin.req('GET', '/api/admin/settings')).json).includes('test-secret'));
  assert.equal((await admin.req('GET', '/api/fs/list?path=')).status, 200);

  const a = await member('alice01');
  assert.equal((await a.c.req('GET', '/api/me')).json.user.needsDiscord, true);
  const blocked = await a.c.req('GET', photos);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.discordRequired, true);

  // Pressed cancel on Discord, a made-up state, a code Discord doesn't know: nothing saved.
  assert.equal(await a.c.link(null, { error: 'access_denied' }), '/me?discord=cancelled');
  assert.equal(await a.c.link('codeA', { state: 'made-up' }), '/me?discord=expired');
  assert.equal(await a.c.link('nope'), '/me?discord=failed');
  assert.equal((await a.c.req('GET', '/api/me')).json.user.discord, null);

  // Linked: the site opens, and the secret went only to Discord's token endpoint.
  assert.equal(await a.c.link('codeA'), '/me?discord=linked');
  assert.match(lastTokenBody, /client_secret=test-secret/);
  const me = (await a.c.req('GET', '/api/me')).json.user;
  assert.deepEqual([me.needsDiscord, me.discord.id, me.discord.username, me.discord.displayName], [false, '111111111111', 'alice_dc', '앨리스']);
  assert.equal((await a.c.req('GET', photos)).status, 200);
  // A state works once only.
  const state = new URL((await a.c.req('GET', '/api/me/discord/start')).location).searchParams.get('state')!;
  assert.equal((await a.c.req('GET', `/api/auth/discord/callback?code=codeA&state=${state}`)).location, '/me?discord=linked');
  assert.equal((await a.c.req('GET', `/api/auth/discord/callback?code=codeA&state=${state}`)).location, '/me?discord=expired');

  // Someone else can't use another member's state, nor link the same Discord account.
  const b = await member('bobby01');
  const aliceState = new URL((await a.c.req('GET', '/api/me/discord/start')).location).searchParams.get('state')!;
  assert.equal((await b.c.req('GET', `/api/auth/discord/callback?code=codeB&state=${aliceState}`)).location, '/me?discord=expired');
  assert.equal(await b.c.link('codeA2'), '/me?discord=taken');
  assert.equal((await b.c.req('GET', '/api/me')).json.user.needsDiscord, true);
  assert.equal(await b.c.link('codeB'), '/me?discord=linked');
  assert.equal((await b.c.req('GET', '/api/me')).json.user.discord.displayName, null);

  // The admin sees who is who, can unlink, and then the member has to link again.
  const list = (await admin.req('GET', '/api/admin/users')).json.users as { id: number; discord: { username: string } | null }[];
  assert.equal(list.find((u) => u.id === a.id)?.discord?.username, 'alice_dc');
  assert.equal((await admin.req('DELETE', `/api/admin/users/${a.id}/discord`)).status, 200);
  assert.equal((await a.c.req('GET', photos)).status, 403);
  assert.equal((await b.c.req('GET', photos)).status, 200);
  // Members can't unlink anyone.
  assert.equal((await b.c.req('DELETE', `/api/admin/users/${a.id}/discord`)).status, 403);

  // Other admins link too: only the 최고관리자 is exempt.
  const c = await member('carol01');
  assert.equal((await admin.req('PATCH', `/api/admin/users/${c.id}`, { role: 'admin' })).status, 200);
  assert.equal((await c.c.req('GET', '/api/me')).json.user.needsDiscord, true);
  assert.equal((await c.c.req('GET', '/api/admin/users')).status, 403);

  // The admin can turn the rule off: then nobody is stopped (linking still works from 내 정보).
  assert.equal((await admin.req('PATCH', '/api/admin/settings', { discordLinkRequired: false })).status, 200);
  assert.equal((await a.c.req('GET', photos)).status, 200);
  assert.equal((await a.c.req('GET', '/api/me')).json.user.needsDiscord, false);

  // The activity log has the link and unlink lines.
  const acts = (await admin.req('GET', '/api/admin/activity?limit=100')).json.activity as { action: string }[];
  assert.ok(acts.some((r) => r.action === 'discord-link'));
  assert.ok(acts.some((r) => r.action === 'member-discord'));
});
