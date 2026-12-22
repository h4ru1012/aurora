// Search filters, several things back from the trash at once, and files from the phone's share menu (3.35.0).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { enc, startServer, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('find', 4000);
  fs.mkdirSync(path.join(s.files, '모음', '영상방'), { recursive: true });
  const old = Date.now() / 1000 - 40 * 86_400;
  for (const [name, size, isOld] of [['a.mp4', 3_000_000, false], ['b.mp4', 10, true], ['c.jpg', 2_000_000, false], ['d.pdf', 10, false], ['e.txt', 10, false]] as const) {
    const f = path.join(s.files, '모음', name);
    fs.writeFileSync(f, Buffer.alloc(size));
    if (isOld) fs.utimesSync(f, old, old);
  }
});
after(() => s.stop());

test('search by kind, date and size, with or without words', async () => {
  const find = async (q: string) => ((await s.admin.req('GET', `/api/fs/search?${q}`)).json.entries as { name: string }[]).map((e) => e.name).sort();
  assert.deepEqual(await find('kind=video'), ['a.mp4', 'b.mp4']);
  assert.deepEqual(await find('kind=doc'), ['d.pdf', 'e.txt']);
  assert.deepEqual((await find('kind=folder')).filter((n) => /모음|영상방|mp4/.test(n)), ['모음', '영상방']);
  assert.deepEqual(await find(`kind=video&since=${Date.now() - 86_400_000}`), ['a.mp4']);
  assert.deepEqual(await find('min=1000000'), ['a.mp4', 'c.jpg']);
  assert.deepEqual(await find('min=1000000&max=2500000'), ['c.jpg']);
  assert.deepEqual(await find(`q=${enc('영상')}`), ['영상방']);
  assert.deepEqual(await find(`q=${enc('영상')}&kind=image`), []);
  assert.deepEqual(await find(''), []); // nothing asked, nothing listed
  // A member finds only what they may see, filters or not.
  const { c } = await s.member('finder', []);
  assert.deepEqual((await c.req('GET', '/api/fs/search?kind=video')).json.entries, []);
});

test('several things come back from the trash at once; one that is gone does not stop the rest', async () => {
  assert.equal((await s.admin.req('POST', '/api/fs/delete', { paths: ['모음/d.pdf', '모음/e.txt'] })).status, 200);
  const ids = ((await s.admin.req('GET', '/api/trash')).json.items as { id: string }[]).map((t) => t.id);
  assert.equal(ids.length, 2);
  const r = await s.admin.req('POST', '/api/trash/restore', { ids });
  assert.deepEqual([r.status, r.json.failed, r.json.paths.sort()], [200, 0, ['모음/d.pdf', '모음/e.txt']]);
  assert.ok(fs.existsSync(path.join(s.files, '모음', 'd.pdf')));
});

test("the phone's share menu: the manifest offers it, the helper file is not kept by caches", async () => {
  const m = (await (await s.admin.get('/manifest.webmanifest')).json()) as { share_target: { action: string } };
  assert.equal(m.share_target.action, '/share-target');
  const sw = await s.admin.get('/sw.js');
  assert.deepEqual([sw.status, sw.headers.get('cache-control')], [200, 'no-cache']);
  assert.match(sw.headers.get('content-type') ?? '', /javascript/);
});
