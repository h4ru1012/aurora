// Share links: changing them, QR, limits on receiving, converted videos and subtitles for visitors (3.32.0).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ALL, Client, enc, startServer, type TestServer } from './helper.ts';

let s: TestServer;
before(async () => {
  s = await startServer('sharing', 3200);
  fs.mkdirSync(path.join(s.files, '영상'), { recursive: true });
  fs.mkdirSync(path.join(s.files, '받는곳'), { recursive: true });
});
after(() => s.stop());
const at = (...p: string[]) => path.join(s.files, ...p);
const share = async (c: Client, body: object) => (await c.req('POST', '/api/shares', body)).json.share;

test('receiving stops at so many files or so many bytes, and can be raised later', async () => {
  const visitor = new Client(s.base, '198.51.100.20');
  const send = async (id: string, name: string, size: number) => {
    const up = await visitor.req('POST', `/api/r/${id}/uploads`, { name, size });
    return up.status !== 201 ? up.status : (await visitor.req('PUT', `/api/r/${id}/uploads/${up.json.id}?offset=0`, undefined, Buffer.alloc(size, 1))).status;
  };
  const two = await share(s.admin, { path: '받는곳', receive: true, maxDownloads: 2 });
  assert.deepEqual([await send(two.id, 'a', 5), await send(two.id, 'b', 5), await send(two.id, 'c', 5)], [200, 200, 507]);
  const info = (await visitor.req('GET', `/api/s/${two.id}`)).json;
  assert.deepEqual([info.full, info.filesLeft, info.bytesLeft], [true, 0, null]);
  const small = await share(s.admin, { path: '받는곳', receive: true, maxGB: 100 / 1024 ** 3 });
  assert.equal(small.maxBytes, 100);
  assert.deepEqual([await send(small.id, 'd', 60), await send(small.id, 'e', 60), await send(small.id, 'f', 40)], [200, 507, 200]);
  // Two that each fit, side by side: the second to finish is turned away.
  const pair = await share(s.admin, { path: '받는곳', receive: true, maxGB: 100 / 1024 ** 3 });
  const ids = await Promise.all(['g', 'h'].map(async (name) => (await visitor.req('POST', `/api/r/${pair.id}/uploads`, { name, size: 60 })).json.id));
  const ends = [];
  for (const id of ids) ends.push((await visitor.req('PUT', `/api/r/${pair.id}/uploads/${id}?offset=0`, undefined, Buffer.alloc(60))).status);
  assert.deepEqual(ends, [200, 507]);
  assert.equal((await s.admin.req('PATCH', `/api/shares/${two.id}`, { maxDownloads: 3 })).json.share.used, false);
  assert.equal(await send(two.id, 'c', 5), 200);
  assert.equal((await s.admin.req('PATCH', `/api/shares/${two.id}`, { maxGB: -1 })).status, 400);
  assert.equal((await s.admin.req('PATCH', `/api/shares/${two.id}`, { days: 'x' })).status, 400);
});

test('who made a link is told to admins only; the QR code only to who manages the link', async () => {
  const { c } = await s.member('maker1', [{ path: '영상', perms: ALL }]);
  const { c: other } = await s.member('maker2', [{ path: '영상', perms: ALL }]);
  const link = await share(c, { path: '영상' });
  assert.equal((await s.admin.req('GET', '/api/shares')).json.shares.find((x: { id: string }) => x.id === link.id).maker, 'maker1');
  assert.equal((await c.req('GET', '/api/shares')).json.shares[0].maker, undefined);
  const qr = await c.get(`/api/shares/${link.id}/qr`);
  assert.match(qr.headers.get('content-type')!, /svg/);
  assert.match(await qr.text(), /^<svg/);
  assert.equal((await other.get(`/api/shares/${link.id}/qr`)).status, 404);
});

test('subtitles: SMI in Korean encoding, the right language, and through share links only what belongs to the video', async () => {
  const smi = '<SAMI><BODY>\r\n<SYNC Start=1000><P Class=ENCC>Hello\r\n<SYNC Start=1000><P Class=KRCC><font color="red">#1</font><br>A &lt; B &amp; <i>C</i>\r\n<SYNC Start=2500><P Class=KRCC>&nbsp;\r\n<SYNC Start=4000><P Class=KRCC>#2\r\n</BODY></SAMI>';
  const [a, b] = [Buffer.from([0xbe, 0xc8, 0xb3, 0xe7]), Buffer.from([0xb3, 0xa1])]; // 안녕, 끝
  const cut = smi.split(/#[12]/);
  fs.writeFileSync(at('영상', '바다.smi'), Buffer.concat([Buffer.from(cut[0]), a, Buffer.from(cut[1]), b, Buffer.from(cut[2])]));
  fs.writeFileSync(at('영상', '바다.mp4'), 'x');
  fs.writeFileSync(at('영상', '남의것.srt'), '1\n00:00:01,000 --> 00:00:02,000\nsecret\n');
  const vtt = await (await s.admin.get(`/api/fs/subtitle?path=${enc('영상/바다.smi')}`)).text();
  assert.equal(vtt, 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n안녕\nA &lt; B &amp; <i>C</i>\n\n00:00:04.000 --> 00:00:09.000\n끝\n');
  // From two seconds on (a converted video after seeking): the first is cut short, times start at 0.
  assert.equal(await (await s.admin.get(`/api/fs/subtitle?path=${enc('영상/바다.smi')}&from=2`)).text(), 'WEBVTT\n\n00:00:00.000 --> 00:00:00.500\n안녕\nA &lt; B &amp; <i>C</i>\n\n00:00:02.000 --> 00:00:07.000\n끝\n');
  const v = new Client(s.base, '198.51.100.21');
  const file = await share(s.admin, { path: '영상/바다.mp4' });
  const tracks = (await v.req('GET', `/api/s/${file.id}/subtitles?path=`)).json.tracks;
  assert.deepEqual(tracks.map((t: { path: string }) => t.path), ['바다.smi']);
  assert.equal(await (await v.get(`/api/s/${file.id}/subtitle?path=${enc('바다.smi')}`)).text(), vtt);
  assert.equal((await v.get(`/api/s/${file.id}/subtitle?path=${enc('남의것.srt')}`)).status, 404);
  const folder = await share(s.admin, { path: '영상', password: 'pass' });
  assert.equal((await v.get(`/api/s/${folder.id}/subtitles?path=${enc('바다.mp4')}`)).status, 401);
});

test('visitors get a converted video too, one at a time', async () => {
  const made = spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x480:rate=25', '-t', '60', '-c:v', 'mpeg4', '-q:v', '5', at('영상', '옛날.avi')]);
  if (made.status !== 0) return; // no ffmpeg here
  const link = await share(s.admin, { path: '영상' });
  const url = `/api/s/${link.id}/play?path=${enc('옛날.avi')}`;
  const stop = new AbortController();
  const first = await fetch(s.base + url, { signal: stop.signal });
  assert.equal(first.headers.get('content-type'), 'video/mp4');
  await first.body!.getReader().read();
  assert.equal((await new Client(s.base, '198.51.100.22').get(url)).status, 503);
  // A member still has a place.
  const mine = new AbortController();
  const member = await fetch(`${s.base}/api/fs/play?path=${enc('영상/옛날.avi')}`, { headers: s.admin.headers(), signal: mine.signal });
  assert.equal(member.status, 200);
  mine.abort();
  stop.abort();
  await new Promise((r) => setTimeout(r, 500));
});
