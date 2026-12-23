// 화면 권한 (3.37.0): which pages members get, for everyone, a group or one member.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ALL, enc, startServer, type Client, type TestServer } from './helper.ts';

let s: TestServer;
let m: { c: Client; id: number };
before(async () => {
  s = await startServer('screens', 4500);
  fs.mkdirSync(path.join(s.files, '사진'), { recursive: true });
  m = await s.member('viewer1', [{ path: '사진', perms: ALL }]);
});
after(() => s.stop());

const DATA: Record<string, string> = { recent: '/api/fs/recent', photos: '/api/photos', search: '/api/fs/search?q=a', shares: '/api/shares', trash: '/api/trash' };
/** The pages this member can really get, as the server answers. */
async function open(c: Client): Promise<string[]> {
  const out: string[] = [];
  for (const [k, url] of Object.entries(DATA)) {
    const { status } = await c.req('GET', url);
    assert.ok(status === 200 || status === 403, `${k} ${status}`);
    if (status === 200) out.push(k);
  }
  return out;
}
const hidden = async (c: Client) => (await c.req('GET', '/api/me')).json.user.hiddenScreens;
const forAll = (h: unknown) => s.admin.req('PATCH', '/api/admin/settings', { hiddenScreens: h });
const forOne = (h: unknown) => s.admin.req('PATCH', `/api/admin/users/${m.id}`, { hiddenScreens: h });

test('everyone sees every page until something is chosen; then the member, their groups, everyone, in that order', async () => {
  assert.deepEqual(await open(m.c), Object.keys(DATA));
  assert.deepEqual(await hidden(m.c), []);

  assert.equal((await forAll(['photos', 'trash'])).status, 200);
  assert.deepEqual(await open(m.c), ['recent', 'search', 'shares']);
  assert.equal((await m.c.req('GET', '/api/photos/months')).status, 403);
  assert.equal((await m.c.req('POST', '/api/trash/purge', { all: true })).status, 403);
  // Never an admin.
  assert.deepEqual(await open(s.admin), Object.keys(DATA));

  // Two groups with a choice: shown if either shows it. A group without one doesn't count.
  const ids: number[] = [];
  for (const [name, h] of [['가', ['recent', 'search']], ['나', ['recent', 'shares']], ['다', undefined]] as const) {
    const g = (await s.admin.req('POST', '/api/admin/groups', { name })).json.group;
    ids.push(g.id);
    if (h) assert.deepEqual((await s.admin.req('PATCH', `/api/admin/groups/${g.id}`, { hiddenScreens: h })).json.group.hiddenScreens, h);
  }
  await s.admin.req('PATCH', `/api/admin/users/${m.id}`, { groups: ids });
  assert.deepEqual(await hidden(m.c), ['recent']);

  await forOne(['search']);
  assert.deepEqual(await hidden(m.c), ['search']);
  assert.deepEqual(await open(m.c), ['recent', 'photos', 'shares', 'trash']);
  await forOne([]);
  assert.deepEqual(await hidden(m.c), []);
  await forOne(null);
  assert.deepEqual(await hidden(m.c), ['recent']);
  await s.admin.req('PATCH', `/api/admin/users/${m.id}`, { groups: [] });
  assert.deepEqual(await hidden(m.c), ['photos', 'trash']);
  await forAll([]);
});

test('without the 컨테이너 page it cannot be used by any way in; its files come back with it', async () => {
  const box = (await m.c.req('GET', '/api/me')).json.user.container as string;
  fs.writeFileSync(path.join(s.files, box, 'mine.txt'), 'x');
  const list = async () => (await m.c.req('GET', `/api/fs/list?path=${enc(box)}`)).status;
  assert.equal(await list(), 200);
  for (const [off, on] of [[() => forAll(['container']), () => forAll([])], [() => forOne(['container']), () => forOne(null)]]) {
    await off();
    assert.equal((await m.c.req('GET', '/api/me')).json.user.container, null);
    assert.equal((await m.c.req('GET', '/api/me/usage')).json.container, null);
    assert.notEqual(await list(), 200);
    assert.notEqual((await m.c.req('GET', `/api/fs/file?path=${enc(box + '/mine.txt')}`)).status, 200);
    assert.equal((await m.c.req('POST', '/api/uploads', { dir: box, name: 'a.txt', size: 0 })).status >= 400, true);
    await on();
    assert.equal(await list(), 200);
  }
  assert.ok(fs.existsSync(path.join(s.files, box, 'mine.txt')));
});

test('only known pages, only by an admin, and written in the log', async () => {
  for (const bad of ['photos', ['files'], [1], {}]) {
    assert.equal((await forAll(bad)).status, 400);
    assert.equal((await forOne(bad)).status, 400);
  }
  const g = (await s.admin.req('POST', '/api/admin/groups', { name: '라' })).json.group;
  assert.equal((await s.admin.req('PATCH', `/api/admin/groups/${g.id}`, { hiddenScreens: ['nope'] })).status, 400);
  assert.equal((await m.c.req('PATCH', `/api/admin/users/${m.id}`, { hiddenScreens: [] })).status, 403);
  await forOne(['photos']);
  await forAll(['trash']);
  const log = (await s.admin.req('GET', '/api/admin/activity?limit=50')).json.activity as { action: string; detail: string }[];
  assert.match(log.find((l) => l.action === 'member-screens')!.detail, /@viewer1.*숨김: 갤러리/);
  assert.match(log.find((l) => l.action === 'settings')!.detail, /화면 권한\(모든 회원\): 모두 보임 → 숨김: 휴지통/);
});
