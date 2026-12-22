// 사진: by the day taken, only what each person may open (3.31.0).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { enc, startServer, type Client, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('photos', 3300);
});
after(() => s.stop());

const photo = async (rel: string, taken?: string, mtime = '2020-01-01T00:00:00') => {
  const abs = path.join(s.files, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  let img = sharp({ create: { width: 40, height: 30, channels: 3, background: '#48c' } });
  if (taken) img = img.withExif({ IFD2: { DateTimeOriginal: taken } });
  await img.jpeg().toFile(abs);
  fs.utimesSync(abs, new Date(mtime), new Date(mtime));
};
const list = async (c: Client, q = '') => (await c.req('GET', `/api/photos${q}`)).json as { photos: { path: string; taken: number }[]; more: boolean; indexing: boolean };
const settled = async (c: Client, q = '') => {
  let r = await list(c, q);
  for (let i = 0; i < 50 && r.indexing; i++) {
    await new Promise((ok) => setTimeout(ok, 100));
    r = await list(c, q);
  }
  return r;
};

test('newest first by the camera, else by the name, else by the file; page by page; by month', async () => {
  await photo('사진/a.jpg', '2024:05:01 10:00:00');
  await photo('사진/KakaoTalk_20250203_111213.jpg');
  await photo('사진/그냥.jpg', undefined, '2023-07-07T09:00:00');
  await photo('비밀/s.jpg', '2026:01:01 10:00:00');
  await photo('컨테이너/someone/mine.jpg', '2026:02:01 10:00:00');
  fs.writeFileSync(path.join(s.files, '사진', '글.txt'), 'x');
  const all = await settled(s.admin);
  assert.deepEqual(all.photos.map((p) => p.path), ['비밀/s.jpg', '사진/KakaoTalk_20250203_111213.jpg', '사진/a.jpg', '사진/그냥.jpg']);
  assert.equal(new Date(all.photos[1].taken).getHours(), 11);
  // The same date in the preview's details.
  const info = (await s.admin.req('GET', `/api/fs/info?path=${enc('사진/a.jpg')}`)).json.media as { takenAt: number; width: number };
  assert.deepEqual([info.width, new Date(info.takenAt).getMonth()], [40, 4]);
  const one = await list(s.admin, '?limit=2');
  assert.equal(one.more, true);
  const last = one.photos[1];
  const two = await list(s.admin, `?limit=2&before=${enc(`${last.taken}|${last.path}`)}`);
  assert.deepEqual([two.photos.map((p) => p.path), two.more], [['사진/a.jpg', '사진/그냥.jpg'], false]);
  const until = new Date(2024, 5, 1).getTime();
  assert.equal((await list(s.admin, `?until=${until}`)).photos[0].path, '사진/a.jpg');
  assert.deepEqual((await s.admin.req('GET', '/api/photos/months')).json.months.map((m: { month: string }) => m.month), ['2026-01', '2025-02', '2024-05', '2023-07']);
});

test('a member sees only what they may open; a renamed folder and a deleted photo are right at once', async () => {
  const { c } = await s.member('photo1', [{ path: '사진', perms: ['list', 'open'] }]);
  const { c: d } = await s.member('photo2', [{ path: '사진', perms: ['list'] }]);
  assert.equal((await settled(c)).photos.length, 3);
  assert.equal((await list(d)).photos.length, 0);
  assert.deepEqual((await d.req('GET', '/api/photos/months')).json.months, []);
  await s.admin.req('POST', '/api/fs/mkdir', { path: '사진', name: '모음' });
  await s.admin.req('POST', '/api/fs/move', { paths: ['사진/a.jpg'], to: '사진/모음' });
  await s.admin.req('POST', '/api/fs/delete', { paths: ['사진/그냥.jpg'] });
  assert.deepEqual((await list(c)).photos.map((p) => p.path).sort(), ['사진/KakaoTalk_20250203_111213.jpg', '사진/모음/a.jpg']);
});
