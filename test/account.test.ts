// My devices, mails about approval and new devices, passkeys (3.33.0).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client, startServer, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('account', 3100, { MAIL_CAPTURE_DIR: path.join(import.meta.dirname, '..', 'data', `account-${process.pid}`, 'mail') });
});
after(() => s.stop());
type Mail = { to: string; subject: string; text: string };
const mails = async (to: string): Promise<Mail[]> => {
  await new Promise((r) => setTimeout(r, 250));
  const dir = path.join(s.tmp, 'mail');
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Mail).filter((m) => m.to === to) : [];
};

test('a member hears by mail that they were let in, and when someone logs in on a browser they never used', async () => {
  const c = new Client(s.base, '192.0.2.50');
  const login = (x: Client) => x.req('POST', '/api/auth/login', { username: 'mailed1', password: 'member-pass' });
  await c.req('GET', '/api/me'); // the browser gets its device cookie
  assert.equal((await c.req('POST', '/api/auth/signup', { agree: true, username: 'mailed1', name: '메일', password: 'member-pass', email: 'm@example.com' })).status, 201);
  const code = /코드: (\d{4}) (\d{4})/.exec((await mails('m@example.com'))[0].text)!.slice(1).join('');
  await c.req('POST', '/api/auth/verify', { username: 'mailed1', code });
  const id = (await s.admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === 'mailed1').id;
  await s.admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active' });
  const last = async () => (await mails('m@example.com')).map((m) => m.subject);
  assert.match((await last()).at(-1)!, /승인됐어요/);
  assert.equal((await last()).length, 2);
  assert.equal((await login(c)).status, 200);
  assert.equal((await login(c)).status, 200);
  assert.equal((await last()).length, 2); // the first browser, and the same one again: nothing to tell
  const d = new Client(s.base, '192.0.2.51');
  await d.req('GET', '/api/me');
  await login(d);
  const m = (await mails('m@example.com')).at(-1)!;
  assert.match(m.subject, /처음 보는 기기/);
  assert.match(m.text, /192\.0\.2\.51/);
  await login(d);
  assert.equal((await last()).length, 3);
  // Switched off: no more.
  assert.equal((await d.req('POST', '/api/me/login-mail', { on: false })).json.user.loginMail, false);
  const e = new Client(s.base, '192.0.2.52');
  await e.req('GET', '/api/me');
  await login(e);
  assert.equal((await last()).length, 3);

  // Their own devices: seen, ended one by one or all but this one; never someone else's.
  const list = async (x: Client) => (await x.req('GET', '/api/me/sessions')).json.sessions as { id: string; current: boolean }[];
  const mine = await list(e);
  assert.equal(mine.length, 5);
  assert.equal(mine.filter((x) => x.current).length, 1);
  assert.equal((await s.admin.req('DELETE', `/api/me/sessions/${mine[0].id}`)).status, 404);
  const dNow = (await list(d)).find((x) => x.current)!;
  assert.equal((await e.req('DELETE', `/api/me/sessions/${dNow.id}`)).status, 200);
  assert.equal((await d.req('GET', '/api/me/sessions')).status, 401);
  await e.req('POST', '/api/me/sessions/revoke-others');
  assert.equal((await list(e)).length, 1);
  assert.equal((await c.req('GET', '/api/me')).json.user, null);
});

test('passkeys: the password first, nothing made up gets in, and the question works once', async () => {
  assert.equal((await s.admin.req('GET', '/api/me')).json.passkeyHost, 'localhost');
  assert.equal((await s.admin.req('POST', '/api/me/passkeys/start', { password: 'wrong' })).status, 400);
  const o = await s.admin.req('POST', '/api/me/passkeys/start', { password: 'boss-password' });
  assert.equal(o.json.rp.id, 'localhost');
  assert.equal((await s.admin.req('POST', '/api/me/passkeys/finish', { response: { id: 'x', response: {} } })).status, 400);
  assert.deepEqual((await s.admin.req('GET', '/api/me/passkeys')).json.passkeys, []);
  const v = new Client(s.base, '198.51.100.30');
  const { ticket, options } = (await v.req('POST', '/api/auth/passkey/start')).json;
  assert.ok(options.challenge);
  for (const t of [ticket, ticket, 'x']) assert.equal((await v.req('POST', '/api/auth/passkey/finish', { ticket: t, response: { id: 'x' } })).status, 401);
});
