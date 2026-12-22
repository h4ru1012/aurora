// Same files, the log as a file, daily copies and the full-disk word (3.34.0).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { startServer, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('upkeep', 3000);
  for (const d of ['가', '나']) fs.mkdirSync(path.join(s.files, d), { recursive: true });
});
after(() => s.stop());
const at = (...p: string[]) => path.join(s.files, ...p);

test('files with the same contents are found whatever their names; one of each always stays', async () => {
  const big = crypto.randomBytes(300_000);
  const almost = Buffer.from(big);
  almost[299_999] ^= 1; // same size, same beginning
  fs.writeFileSync(at('가', '원본.bin'), big);
  fs.utimesSync(at('가', '원본.bin'), 1000, 1000);
  fs.writeFileSync(at('나', '사본.bin'), big);
  fs.writeFileSync(at('나', '비슷.bin'), almost);
  fs.writeFileSync(at('가', '작음'), 'x');
  fs.writeFileSync(at('나', '작음'), 'x');
  const scan = async () => {
    const r = await s.admin.req('POST', '/api/admin/duplicates/scan', {});
    assert.equal(r.json.state, 'done', JSON.stringify(r.json));
    return (await s.admin.req('GET', '/api/admin/duplicates')).json.report as { waste: number; groups: { files: { path: string }[] }[] };
  };
  const r = await scan();
  assert.deepEqual(r.groups.map((g) => g.files.map((f) => f.path)), [['가/원본.bin', '나/사본.bin']]);
  assert.equal(r.waste, 300_000);
  const trash = (paths: string[]) => s.admin.req('POST', '/api/admin/duplicates/trash', { paths });
  assert.equal((await trash(['가/원본.bin', '나/사본.bin'])).status, 409);
  assert.equal((await trash(['나/비슷.bin'])).status, 409); // not one of them
  // The one to stay changed since: then this isn't a spare copy any more.
  fs.writeFileSync(at('가', '원본.bin'), 'changed');
  assert.equal((await trash(['나/사본.bin'])).status, 409);
  fs.writeFileSync(at('가', '원본.bin'), big);
  await scan();
  assert.equal((await trash(['나/사본.bin'])).status, 200);
  assert.ok(!fs.existsSync(at('나', '사본.bin')) && fs.existsSync(at('가', '원본.bin')));
  assert.deepEqual((await s.admin.req('GET', '/api/admin/duplicates')).json.report.groups, []);
  const { c } = await s.member('plain1', []);
  assert.equal((await c.req('GET', '/api/admin/duplicates')).status, 403);
});

test('the log as a file: as filtered, safe to open in Excel', async () => {
  await s.admin.put('가', '=1+1,"x".txt', 'x');
  await s.admin.req('POST', '/api/fs/mkdir', { path: '가', name: '폴더' });
  const get = async (q: string) => (await s.admin.get(`/api/admin/activity.csv${q}`)).text();
  const all = await get('');
  assert.ok(all.startsWith('시각,이름,아이디')); // (fetch takes the UTF-8 mark off)
  assert.match(all, /새 폴더,\/가\/폴더/);
  const only = (await get('?action=mkdir')).trim().split('\r\n');
  assert.equal(only.length, 2);
  await s.admin.req('POST', '/api/auth/login', { username: '=cmd', password: 'nope-nope' });
  assert.equal((await get(`?to=${Date.now() - 86_400_000}`)).trim().split('\r\n').length, 1);
  assert.ok(!/(^|,)[=+@-]/m.test((await get('')).replace(/^[^\r]*\r\n/, '')));
});

test('a copy of the database every day', async () => {
  const dir = path.join(s.tmp, 'db', 'backups');
  const names = fs.readdirSync(dir);
  assert.equal(names.length, 1);
  const copy = new DatabaseSync(path.join(dir, names[0]), { readOnly: true });
  assert.ok((copy.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n >= 0);
  copy.close();
  assert.equal((await s.admin.req('GET', '/api/admin/system')).json.backups[0].name, names[0]);
  assert.equal((await s.admin.req('PATCH', '/api/admin/settings', { backupKeep: 91 })).status, 400);
});
