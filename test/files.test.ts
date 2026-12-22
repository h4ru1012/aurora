// Copying, unpacking, editing text and overwriting (3.30.0).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, before, test } from 'node:test';
import { ALL, enc, startServer, type Client, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('files', 3400);
  fs.mkdirSync(path.join(s.files, '문서'), { recursive: true });
});
after(() => s.stop());
const at = (...p: string[]) => path.join(s.files, ...p);
const read = (...p: string[]) => fs.readFileSync(at(...p), 'utf8');

/** A copy or unzip, waited for. */
async function job(c: Client, url: string, body: object) {
  let r = await c.req('POST', url, body);
  while (r.status === 200 && r.json.state === 'run') {
    await new Promise((ok) => setTimeout(ok, 100));
    r = await c.req('GET', `/api/jobs/${r.json.job}`);
  }
  return r;
}

/** A plain zip by hand, so names can be anything. */
function zip(items: { name: Buffer; data: string; flags?: number }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const { name, data, flags = 0 } of items) {
    const body = Buffer.from(data);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0);
    h.writeUInt16LE(flags, 2);
    h.writeUInt16LE((2026 - 1980) * 512 + 33, 8);
    h.writeUInt32LE(zlib.crc32(body), 10);
    h.writeUInt32LE(body.length, 14);
    h.writeUInt32LE(body.length, 18);
    h.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), h, name, body]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), h, tail, name]));
    parts.push(local);
    at += local.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(items.length, 4);
  end.writeUInt16LE(items.length, 6);
  end.writeUInt32LE(dir.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, dir, Buffer.from('PK\x05\x06'), end]);
}

test('copying: files and whole folders, beside the original too, without what is hidden from the member', async () => {
  fs.mkdirSync(at('사진', '여행', '숨김'), { recursive: true });
  fs.writeFileSync(at('사진', '여행', 'a.txt'), 'a');
  fs.writeFileSync(at('사진', '여행', '숨김', 'x.txt'), 'x');
  const twice = await job(s.admin, '/api/fs/copy', { paths: ['사진/여행'], to: '사진' });
  assert.deepEqual(twice.json.result.paths, ['사진/여행 (1)']);
  assert.equal(read('사진', '여행 (1)', '숨김', 'x.txt'), 'x');
  assert.equal((await s.admin.req('POST', '/api/fs/copy', { paths: ['사진'], to: '사진/여행' })).status, 400);

  const { c } = await s.member('copy1', [{ path: '사진', perms: ['list', 'open', 'download', 'zip'] }, { path: '사진/여행/숨김', perms: [] }], {});
  const home = '컨테이너/copy1';
  assert.equal((await c.req('POST', '/api/fs/copy', { paths: ['사진/여행'], to: '사진' })).status, 403);
  assert.equal((await job(c, '/api/fs/copy', { paths: ['사진/여행'], to: home })).json.state, 'done');
  assert.equal(read('컨테이너', 'copy1', '여행', 'a.txt'), 'a');
  assert.ok(!fs.existsSync(at('컨테이너', 'copy1', '여행', '숨김')));
  assert.equal((await c.req('GET', '/api/me/usage')).json.uploaded, 1); // theirs, and counted
  // Only to look at: not to take home.
  const { c: d } = await s.member('copy2', [{ path: '사진', perms: ['list', 'open'] }]);
  assert.equal((await d.req('POST', '/api/fs/copy', { paths: ['사진/여행/a.txt'], to: '컨테이너/copy2' })).status, 403);
  // Someone else's work is not shown.
  assert.equal((await d.req('GET', '/api/jobs/abcdefghijklmnop')).status, 404);
  assert.deepEqual(fs.readdirSync(at('.aurora', 'work')), []);
});

test('unzipping: Korean names from Windows, nothing outside the new folder, broken and locked ones refused', async () => {
  const eucKr = Buffer.concat([Buffer.from([0xbe, 0xc8, 0xb3, 0xe7]), Buffer.from('/a.txt')]); // "안녕/a.txt"
  fs.writeFileSync(
    at('문서', '묶음.zip'),
    zip([
      { name: eucKr, data: 'hello' },
      { name: Buffer.from('한글.txt'), data: 'utf8', flags: 0x800 },
      { name: Buffer.from('../../밖.txt'), data: 'bad', flags: 0x800 },
      { name: Buffer.from('__MACOSX/x'), data: 'x' },
      { name: Buffer.from('a:b.txt'), data: '1' },
    ]),
  );
  const r = await job(s.admin, '/api/fs/unzip', { path: '문서/묶음.zip' });
  assert.equal(r.json.state, 'done', JSON.stringify(r.json));
  assert.deepEqual(r.json.result.paths, ['문서/묶음']);
  assert.equal(read('문서', '묶음', '안녕', 'a.txt'), 'hello');
  assert.deepEqual(fs.readdirSync(at('문서', '묶음')).sort(), ['a_b.txt', '안녕', '한글.txt']);
  assert.ok(!fs.existsSync(at('밖.txt')) && !fs.existsSync(at('..', '밖.txt')));
  assert.deepEqual((await job(s.admin, '/api/fs/unzip', { path: '문서/묶음.zip' })).json.result.paths, ['문서/묶음 (1)']);

  fs.writeFileSync(at('문서', '깨짐.zip'), 'not a zip');
  fs.writeFileSync(at('문서', '잠김.zip'), zip([{ name: Buffer.from('a'), data: 'x', flags: 1 }]));
  for (const f of ['깨짐', '잠김']) assert.equal((await job(s.admin, '/api/fs/unzip', { path: `문서/${f}.zip` })).json.state, 'error', f);
  // Over the member's limit: refused before anything is written.
  const { c, id } = await s.member('unzip1', [{ path: '문서', perms: ALL }]);
  await s.admin.req('PATCH', `/api/admin/users/${id}`, { uploadQuotaGB: 5 / 1024 ** 3 });
  assert.match((await job(c, '/api/fs/unzip', { path: '문서/묶음.zip' })).json.error, /올릴 수 있는 양/);
  assert.ok(!fs.existsSync(at('문서', '묶음 (2)')));
});

test('editing a text file: saved as it was, not over a change made meanwhile, only where allowed', async () => {
  fs.writeFileSync(at('문서', '메모.txt'), '\uFEFF하나\r\n둘\r\n');
  const q = `/api/fs/text?path=${enc('문서/메모.txt')}`;
  const a = (await s.admin.req('GET', q)).json;
  assert.equal(a.text, '하나\n둘\n');
  const save = (c: Client, text: string, version: string) => c.req('PUT', '/api/fs/text', { path: '문서/메모.txt', text, version });
  const saved = await save(s.admin, '하나\n셋\n', a.version);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(read('문서', '메모.txt'), '\uFEFF하나\r\n셋\r\n');
  assert.equal((await save(s.admin, '옛것', a.version)).status, 409);
  assert.equal((await save(s.admin, '넷', saved.json.version)).status, 200);
  // The old Korean encoding is read right, and written as UTF-8.
  fs.writeFileSync(at('문서', '옛.txt'), Buffer.from([0xbe, 0xc8, 0xb3, 0xe7]));
  const old = (await s.admin.req('GET', `/api/fs/text?path=${enc('문서/옛.txt')}`)).json;
  assert.deepEqual([old.text, old.encoding], ['안녕', 'euc-kr']);
  // Something that isn't text under a text name.
  fs.writeFileSync(at('문서', '그림.txt'), Buffer.from([0, 1, 2]));
  assert.equal((await s.admin.req('GET', `/api/fs/text?path=${enc('문서/그림.txt')}`)).status, 400);
  // May upload but not delete: their own files only.
  const { c } = await s.member('edit1', [{ path: '문서', perms: ['list', 'open', 'upload'] }]);
  assert.equal((await c.req('GET', q)).status, 403);
  await c.put('문서', '내것.txt', '1');
  const mine = (await c.req('GET', `/api/fs/text?path=${enc('문서/내것.txt')}`)).json;
  assert.equal((await c.req('PUT', '/api/fs/text', { path: '문서/내것.txt', text: '22', version: mine.version })).status, 200);
  assert.equal((await c.req('GET', '/api/me/usage')).json.uploaded, 2);
});

test('a name that is taken: asked first, overwritten with the old one in the trash, links stay', async () => {
  await s.admin.put('문서', '보고.txt', 'old');
  const link = (await s.admin.req('POST', '/api/shares', { path: '문서/보고.txt' })).json.share.id;
  const same = await s.admin.req('POST', '/api/uploads/check', { dir: '문서', files: [{ name: '새.txt' }, { name: '보고.txt' }, { name: '보고.txt', sub: ['없는폴더'] }] });
  assert.deepEqual(same.json.same, [{ index: 1, replace: true }]);
  await s.admin.put('문서', '보고.txt', 'new', { replace: true });
  assert.equal(read('문서', '보고.txt'), 'new');
  assert.equal(await (await fetch(`${s.base}/api/s/${link}/file`)).text(), 'new');
  assert.ok((await s.admin.req('GET', '/api/trash')).json.items.some((t: { originalPath: string }) => t.originalPath === '문서/보고.txt'));
  // Someone else's file, without the right to delete it.
  const { c } = await s.member('over1', [{ path: '문서', perms: ['list', 'open', 'upload'] }]);
  assert.deepEqual((await c.req('POST', '/api/uploads/check', { dir: '문서', files: [{ name: '보고.txt' }] })).json.same, [{ index: 0, replace: false }]);
  assert.equal((await c.put('문서', '보고.txt', 'mine', { replace: true })).status, 403);
  assert.equal(read('문서', '보고.txt'), 'new');
});
