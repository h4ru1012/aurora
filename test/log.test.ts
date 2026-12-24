// The activity log and Discord alerts, folder following and mail codes, tried directly (no server running).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'data', `log-${process.pid}`);
const files = path.join(tmp, 'files');
fs.mkdirSync(files, { recursive: true });
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'db'), FILES_ROOT: files, NODE_ENV: 'test' });

const { db } = await import('../server/db.ts');
const { updateSettings, SETTING_KEYS, NOTIFY_GROUP_KEYS } = await import('../server/settings.ts');
const { SETTING_LABEL, GROUP_LABEL, settingChange } = await import('../server/settinglabels.ts');
const { embed, fitting, notify, NOTIFY_GROUPS, retract, serverAlert } = await import('../server/notify.ts');
const { followMovedFolders, rememberFolders } = await import('../server/follow.ts');
const { purgeOldCodes } = await import('../server/email.ts');

after(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

let posted = 0;
type Sent = { embeds: { title: string; description?: string; fields: { value: string }[] }[] };
let sent: Sent[] = [];
/** What the pretend Discord answers, one after another (then 204). */
let answers: (number | 'down')[] = [];
globalThis.fetch = (async (_url: string, init: { body: string }) => {
  posted++;
  const body = JSON.parse(init.body) as Sent;
  if (!body.embeds.length) return new Response(null, { status: 400 }); // Discord refuses a message with nothing in it
  const a = answers.shift() ?? 204;
  if (a === 'down') throw new TypeError('fetch failed');
  if (a === 429) return new Response(JSON.stringify({ retry_after: 0.3 }), { status: 429 });
  if (a < 300) sent.push(JSON.parse(init.body) as Sent);
  return new Response(null, { status: a });
}) as unknown as typeof fetch;
beforeEach(() => {
  sent = [];
  answers = [];
});
const until = async (ok: () => boolean, ms = 6000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20));
};
const base = { who: '홍길동 (@hong)', ip: '203.0.113.5', country: 'KR', ua: 'curl/8', at: Date.now() };

test('every action in the log has a name on the page, a name in Discord, a filter and an alert group', () => {
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  const routes = fs.readdirSync(path.join(root, 'server/routes')).map((n) => read(`server/routes/${n}`)).join('\n');
  const used = new Set<string>();
  for (const line of (routes + read('server/audit.ts')).split('\n')) {
    const call = /\baudit\(req, (.*)/.exec(line);
    if (call) for (const m of call[1].split(/, \{/)[0].matchAll(/'([a-z0-9-]+)'/g)) used.add(m[1]);
  }
  for (const m of read('server/routes/admin.ts').matchAll(/\blog\('([a-z-]+)'/g)) used.add(m[1]);
  assert.ok(used.size > 50, `${used.size}`);
  const page = read('web/src/components/ActivityLog.tsx');
  const notifyTs = read('server/notify.ts');
  const labels = notifyTs.slice(notifyTs.indexOf('const ACTION_NAMES'), notifyTs.indexOf('const COLOR'));
  const adminTs = read('server/routes/admin.ts');
  const kinds = adminTs.slice(adminTs.indexOf('const kinds'), adminTs.indexOf('// One exact action'));
  const named = (src: string, a: string) => new RegExp(`(?:'${a}'|\\b${a}): ['{]`).test(src);
  const quiet = new Set(['preview']); // drawing a link card is never an alert
  for (const a of used) {
    if (a === 'download-part' || a === 'view-part' || a === 'share-part' || a === 'pending') continue; // no line of its own; a member's status, not an action
    assert.ok(named(page, a), `${a}: 활동 기록 이름`);
    assert.ok(kinds.includes(`'${a}'`), `${a}: 거르기`);
    if (quiet.has(a)) continue;
    assert.ok(named(labels, a), `${a}: 디스코드 이름`);
    assert.ok(Object.values(NOTIFY_GROUPS).some((g) => g.includes(a)), `${a}: 알림 종류`);
  }
});

test('changed settings are written in words, without the webhook address', () => {
  for (const k of SETTING_KEYS) assert.ok(SETTING_LABEL[k], k);
  for (const g of NOTIFY_GROUP_KEYS) assert.ok(GROUP_LABEL[g], g);
  assert.equal(settingChange('trashDays', 30, 60), '휴지통 보관 기간(일): 30 → 60');
  assert.equal(settingChange('signupOpen', true, false), '누구나 가입 신청: 켬 → 끔');
  assert.equal(settingChange('discordEvents', ['visit'], []), '알림 보낼 일: 사이트 접속 → 없음');
  assert.ok(!settingChange('discordWebhook', '', 'https://discord.com/api/webhooks/1/secret').includes('secret'));
});

test('alerts show typed text as it is, and a visitor at a share link is not "reading folders"', () => {
  const e = embed({ ...base, who: null, action: 'login-fail', detail: '아이디: [관리자](https://evil.example) a_b_c\n# x' });
  assert.equal(e.description, '아이디: \\[관리자\\](https://evil.example) a\\_b\\_c \\# x');
  assert.equal(embed({ ...base, who: null, action: 'browse', path: 's/abcdefghij' }).title, '공유 링크 열기');
  assert.equal(embed({ ...base, action: 'upload', path: 'a`b_c.txt' }).description, '`/aˋb_c.txt`');
});

test('a burst of long alerts all arrive, split into messages Discord accepts, in order', async () => {
  const long = Array.from({ length: 10 }, () => embed({ ...base, action: 'upload', path: '가'.repeat(290), detail: '나'.repeat(490) }));
  const n = fitting(long);
  assert.ok(n >= 5 && n < 10, `${n}`);
  updateSettings({ discordWebhook: 'https://discord.com/api/webhooks/1/abc', discordEvents: ['write', 'login', 'share', 'server'] });
  for (let i = 0; i < 25; i++) notify({ ...base, action: 'upload', path: `${i}-${'가'.repeat(280)}`, detail: '나'.repeat(490) });
  const got = () => sent.flatMap((m) => m.embeds);
  await until(() => got().length >= 25);
  assert.equal(got().length, 25);
  assert.deepEqual(got().map((m) => Number(/\/(\d+)-/.exec(m.description!)![1])), Array.from({ length: 25 }, (_, i) => i));
  for (const m of sent) {
    const text = m.embeds.reduce((a, x) => a + x.title.length + (x.description?.length ?? 0) + x.fields.reduce((b, f) => b + 3 + f.value.length, 0), 0);
    assert.ok(m.embeds.length <= 10 && text <= 6000, `${text}`);
  }
});

test('told to slow down, or not reachable: the alert comes later instead of getting lost; a password change is one too', async () => {
  answers = [429, 'down'];
  notify({ ...base, action: 'password' });
  notify({ ...base, who: null, action: 'browse', path: 's/abcdefghij' });
  await until(() => sent.length > 0);
  assert.deepEqual(sent.flatMap((m) => m.embeds).map((m) => m.title), ['비밀번호 변경', '공유 링크 열기']);
  // The site coming up waits its turn in the same way.
  sent = [];
  answers = [502];
  await serverAlert('start', { version: '1.2.3', lastAlive: null });
  await until(() => sent.length > 0);
  assert.equal(sent[0].embeds[0].title, '사이트 켜짐');
});

test('a new folder that got the disk number of a deleted one does not inherit its permissions', async () => {
  const at = (p: string) => path.join(files, p);
  const caps = () => Object.keys(JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'folderQuotas'").get() as { value: string }).value));
  fs.mkdirSync(at('옛폴더'));
  await new Promise((r) => setTimeout(r, 50));
  fs.mkdirSync(at('새폴더'));
  updateSettings({ folderQuotas: { 옛폴더: 5 } });
  await new Promise((r) => setTimeout(r, 50));
  for (const p of ['옛폴더', '새폴더']) fs.utimesSync(at(p), 1, 1); // changed since it was made, as any folder in use
  rememberFolders();
  const old = db.prepare('SELECT * FROM folder_ids WHERE path = ?').get('옛폴더') as { birth: string | null };
  fs.rmSync(at('옛폴더'), { recursive: true });
  const st = fs.statSync(at('새폴더'), { bigint: true });
  db.prepare('UPDATE folder_ids SET dev = ?, ino = ? WHERE path = ?').run(String(st.dev), String(st.ino), '옛폴더');
  if (old.birth) {
    // (Only where the disk knows when a folder was made.)
    assert.deepEqual(await followMovedFolders(), []);
    assert.deepEqual(caps(), ['옛폴더']);
  }
});

test('an address waiting to be confirmed is kept until it is', () => {
  const add = (name: string, verified: number | null) =>
    Number(db.prepare("INSERT INTO users (username, name, password_hash, role, status, created_at, email_verified_at) VALUES (?, ?, 'x', 'member', 'pending', 0, ?)").run(name, name, verified).lastInsertRowid);
  const waiting = add('waiting1', null);
  const done = add('done1', 1);
  for (const id of [waiting, done]) db.prepare("INSERT INTO email_codes (user_id, email, purpose, code_hash, created_at, expires_at) VALUES (?, 'a@example.com', 'signup', 'x', 0, 0)").run(id);
  purgeOldCodes();
  assert.deepEqual((db.prepare('SELECT user_id FROM email_codes').all() as { user_id: number }[]).map((r) => r.user_id), [waiting]);
});

test('an alert taken back before it went out sends nothing at all', async () => {
  updateSettings({ discordWebhook: 'https://discord.com/api/webhooks/1/abc', discordEvents: ['read'] });
  const before = posted;
  // The page's own first folder-open, taken back by the visit line right after it.
  retract(notify({ ...base, action: 'browse', path: '사진' }));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(posted, before);
});

test('daily copies: one a day, the oldest go; a full disk is told once, and again only after there was room', async () => {
  const { autoBackups, BACKUPS, checkDisk, dailyBackup } = await import('../server/upkeep.ts');
  fs.mkdirSync(BACKUPS, { recursive: true });
  for (const d of ['01', '02', '03']) fs.writeFileSync(path.join(BACKUPS, `aurora-2026-01-${d}.db`), 'old');
  updateSettings({ backupKeep: 3, diskAlertPercent: 90 });
  assert.ok(dailyBackup());
  assert.equal(dailyBackup(), null);
  assert.deepEqual(autoBackups().map((b) => b.name).slice(1), ['aurora-2026-01-03.db', 'aurora-2026-01-02.db']);
  const disk = (used: number) => ({ blocks: 1000, bsize: 1024 ** 3, bavail: 1000 - used * 10 }) as fs.StatsFs;
  assert.deepEqual([checkDisk(disk(80)), checkDisk(disk(95)), checkDisk(disk(96)), checkDisk(disk(89.5)), checkDisk(disk(95)), checkDisk(disk(50)), checkDisk(disk(95))], [false, true, false, false, false, false, true]);
  updateSettings({ diskAlertPercent: 0 });
  assert.equal(checkDisk(disk(99)), false);
});
