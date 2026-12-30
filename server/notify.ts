// Discord webhook alerts for activity-log events (chosen by group in 관리 → 설정).
import { config, versionLabel } from './config.ts';
import { getSettings, WEBHOOK_RE } from './settings.ts';
import { shortUA } from './ua.ts';

export const NOTIFY_GROUPS: Record<string, string[]> = {
  visit: ['visit'],
  login: ['login', 'logout', 'password', 'profile', 'consent', 'withdraw', 'email-change', 'discord-link', '2fa-on', '2fa-off', '2fa-recovery', 'passkey-add', 'passkey-delete', 'app-password-add', 'app-password-delete', 'find-id', 'password-reset-request', 'password-reset'],
  fail: ['login-fail', 'share-unlock-fail'],
  block: ['ip-blocked'],
  server: ['server-start', 'server-stop', 'server-crash', 'disk-low', 'disk-ok'],
  signup: ['signup', 'email-verified'],
  read: ['browse', 'page', 'view', 'download', 'zip', 'search'],
  write: ['upload', 'upload-cancel', 'mkdir', 'rename', 'move', 'copy', 'unzip', 'edit', 'delete', 'restore', 'purge'],
  share: ['share', 'share-edit', 'share-delete', 'share-view', 'share-download', 'share-zip', 'share-unlock', 'share-upload'],
  cdn: ['cdn'],
  admin: [
    'member-approve', 'member-reject', 'member-role', 'member-status', 'member-edit', 'member-folders', 'member-password', 'member-discord',
    'member-delete', 'member-groups', 'member-limits', 'member-screens', 'group-create', 'group-edit', 'group-delete', 'invite-create', 'invite-delete', 'settings', 'session-end', 'session-end-all', 'maintenance', 'backup', 'export-log', '2fa-reset', 'setup', 'ip-unblock', 'clear-log',
  ],
};

/** Every kind of line in the log, in words (Discord, and the file for Excel). */
export const ACTION_NAMES: Record<string, string> = {
  visit: '사이트 접속', preview: '링크 미리보기',
  login: '로그인', 'email-verified': '메일 인증 완료', 'email-change': '이메일 변경', 'discord-link': '디스코드 연결', '2fa-on': '2단계 인증 켬', '2fa-off': '2단계 인증 끔', '2fa-recovery': '복구 코드 새로 받음', '2fa-reset': '2단계 인증 풀어 줌', 'passkey-add': '패스키 만듦', 'passkey-delete': '패스키 지움', 'app-password-add': '앱 비밀번호 만듦', 'app-password-delete': '앱 비밀번호 지움', consent: '약관 동의', withdraw: '회원 탈퇴', 'login-fail': '로그인 실패', logout: '로그아웃', signup: '가입 신청', password: '비밀번호 변경', 'find-id': '아이디 찾기', 'password-reset-request': '비밀번호 찾기 코드 보냄', 'password-reset': '비밀번호 찾기로 새로 정함', profile: '이름 변경',
  browse: '폴더 열기', page: '화면 열기', view: '열어 보기', download: '내려받기', zip: 'zip 내려받기', search: '검색',
  upload: '올리기', 'upload-cancel': '올리기 취소', mkdir: '새 폴더', rename: '이름 바꾸기', move: '옮기기', copy: '복사', unzip: '압축 풀기', edit: '글 고치기', delete: '휴지통으로', restore: '되살리기', purge: '완전히 삭제',
  share: '공유 링크 만들기', 'share-edit': '공유 링크 수정', 'share-delete': '공유 링크 끄기', 'share-view': '공유 링크로 열어 보기',
  'share-download': '공유 링크로 내려받기', 'share-upload': '받기 링크로 받음', 'share-zip': '공유 링크 zip', 'share-unlock': '공유 링크 비밀번호 통과', 'share-unlock-fail': '공유 링크 비밀번호 틀림', cdn: 'CDN 으로 가져감',
  'member-approve': '가입 승인', 'member-reject': '가입 거절', 'member-role': '권한 변경', 'member-status': '정지/해제', 'member-edit': '회원 정보 변경',
  'member-folders': '볼 수 있는 폴더 변경', 'member-password': '비밀번호 새로 정함', 'member-discord': '디스코드 연결 끊음', 'member-delete': '계정 삭제',
  'member-groups': '회원의 그룹 변경', 'member-limits': '용량·속도 제한 변경', 'member-screens': '볼 수 있는 화면 변경', 'group-create': '그룹 만들기', 'group-edit': '그룹 수정', 'group-delete': '그룹 지우기', 'invite-create': '초대 코드 만들기', 'invite-delete': '초대 코드 지우기', settings: '설정 변경', 'session-end': '기기 로그아웃시킴',
  'session-end-all': '모든 기기 로그아웃', backup: '백업 내려받기', 'export-log': '활동 기록 저장', 'disk-low': '디스크가 거의 찼어요', 'disk-ok': '디스크에 여유가 생겼어요', 'server-start': '사이트 켜짐', 'server-stop': '사이트 꺼짐', 'server-crash': '사이트가 제대로 꺼지지 않았어요', maintenance: '유지보수 실행', setup: '설치 마법사 완료', 'ip-blocked': 'IP 차단', 'ip-unblock': 'IP 차단 풀기', 'clear-log': '활동 기록 지움',
};

// One hue per group so a glance at the channel tells them apart; a few actions inside a group get their own shade.
const COLOR: Record<string, number> = {
  visit: 0x6366f1, // indigo
  login: 0x22c55e, // green
  fail: 0xf97316, // orange
  block: 0xdc2626, // red
  signup: 0xfacc15, // yellow
  read: 0x38bdf8, // sky blue
  write: 0x8b5cf6, // violet
  share: 0x14b8a6, // teal
  cdn: 0x0ea5e9, // light blue
  admin: 0xec4899, // pink
  server: 0x64748b, // slate
};
const ACTION_COLOR: Record<string, number> = {
  logout: 0x94a3b8, // gray
  withdraw: 0x64748b, // dark gray
  delete: 0xb45309, // brown
  purge: 0x7f1d1d, // dark red
  'server-start': 0x22c55e, // green
  'server-stop': 0x94a3b8, // gray
  'server-crash': 0xdc2626, // red
  'disk-low': 0xf97316, // orange
  'disk-ok': 0x22c55e, // green
};

const groupOf = (action: string) => Object.keys(NOTIFY_GROUPS).find((g) => NOTIFY_GROUPS[g].includes(action));
/** A visitor (not logged in) can only open a 공유 링크: that is about sharing, not about someone reading folders. */
const groupFor = (e: NotifyEvent) => (e.action === 'browse' && e.who === null ? 'share' : groupOf(e.action));


export interface NotifyEvent {
  action: string;
  who: string | null;
  path?: string;
  detail?: string;
  bytes?: number;
  ip: string | null;
  country: string | null;
  ua: string | null;
  at: number;
  /** The person is an admin (for placeLabel). */
  admin?: boolean;
}

/**
 * Text people type (ids, file names, search words) shown as it is: without this "a_b_c" turns italic, and a
 * visitor could put a link that looks like something else into the channel by "logging in" as "[…](https://…)".
 */
const plain = (v: string) => v.replace(/\s+/g, ' ').replace(/[\\*_~|`[\]<>#]/g, '\\$&');

const fmtBytes = (n: number) => (n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);

/**
 * Opening a place rather than a folder (same rule in web ActivityLog):
 *  - 스토리지 itself → 스토리지 접속
 *  - the 컨테이너 tab → 컨테이너 접속 (an admin lands on everyone's list, a member on their own 컨테이너)
 *  - an admin opening one 컨테이너 from that list (their own or someone else's) → 컨테이너 열기
 */
export const placeLabel = (path: string, admin: boolean): string | null =>
  path === '' ? '스토리지 접속' : path === '컨테이너' ? '컨테이너 접속' : /^컨테이너\/[^/]+$/.test(path) ? (admin ? '컨테이너 열기' : '컨테이너 접속') : null;

interface Embed {
  title: string;
  description?: string;
  color: number;
  fields: { name: string; value: string; inline: boolean }[];
  timestamp: string;
}

/** Discord refuses a whole message when the text of its embeds adds up to more than 6000 characters. */
const EMBED_TEXT_MAX = 5800;
const embedText = (m: Embed) => m.title.length + (m.description?.length ?? 0) + m.fields.reduce((n, f) => n + f.name.length + f.value.length, 0);

/** How many of these (in order) fit in one message: at most 10, and within the text limit. */
export function fitting(items: Embed[]): number {
  let n = 0;
  for (let text = 0; n < items.length && n < 10; n++) {
    text += embedText(items[n]);
    if (n > 0 && text > EMBED_TEXT_MAX) break;
  }
  return n;
}

export function embed(e: NotifyEvent): Embed {
  const group = groupFor(e) ?? 'admin';
  const lines = [e.path ? `\`/${e.path.replaceAll('`', 'ˋ').slice(0, 300)}\`` : '', e.action === 'page' ? '' : plain((e.detail ?? '').slice(0, 500)), e.bytes ? fmtBytes(e.bytes) : ''].filter(Boolean);
  return {
    title: (e.action === 'page' && e.detail && `${e.detail} 접속`) || (e.action === 'browse' && (e.who === null ? '공유 링크 열기' : placeLabel(e.path ?? '', e.admin === true))) || (ACTION_NAMES[e.action] ?? e.action),
    description: lines.join('\n') || undefined,
    color: ACTION_COLOR[e.action] ?? COLOR[group],
    // What the site noticed by itself has no "who".
    fields: e.action.startsWith('disk-') ? [] : [
      { name: '누가', value: e.who ? plain(e.who) : '방문자', inline: true },
      { name: '어디서', value: e.ip ? `${e.ip}${e.country ? ` (${e.country})` : ''}` : '—', inline: true },
      { name: '기기', value: plain(shortUA(e.ua)), inline: true },
    ],
    timestamp: new Date(e.at).toISOString(),
  };
}

async function post(url: string, body: unknown): Promise<{ ok: boolean; status: number; retryAfter?: number }> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  if (res.status === 429) {
    const j = (await res.json().catch(() => ({}))) as { retry_after?: number };
    return { ok: false, status: 429, retryAfter: Math.ceil((j.retry_after ?? 2) * 1000) };
  }
  return { ok: res.ok, status: res.status };
}

/**
 * Alerts waiting to go out. Each goes at once; ones that come in while a message is being sent go
 * together in the next message. While Discord asks us to slow down, or can't be reached, everything waits (in order).
 */
const queue: { item: Embed; tries: number }[] = [];
let holdUntil = 0;
/** Not reachable (the internet at home was out, Discord had trouble): again after these waits (seconds), then dropped. */
const RETRY_AFTER = [3, 15, 60, 180, 600];
let timer: NodeJS.Timeout | null = null;
let sending = false;

function schedule(): void {
  if (sending || !queue.length) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flush(), Math.max(0, holdUntil - Date.now()));
}

async function flush(): Promise<void> {
  timer = null;
  const url = getSettings().discordWebhook;
  if (!url) {
    queue.length = 0;
    return;
  }
  const batch = queue.splice(0, fitting(queue.map((q) => q.item)));
  if (!batch.length) return; // all taken back (retract) while waiting
  sending = true;
  try {
    const r = await post(url, { username: config.siteName.slice(0, 80), embeds: batch.map((q) => q.item) });
    if (r.status === 429) {
      // Too many at once: put them back in front and wait as long as Discord says.
      holdUntil = Date.now() + (r.retryAfter ?? 2000);
      queue.unshift(...batch);
    } else if (r.status >= 500) later(batch);
    // Refused (a deleted webhook, say): trying again won't help.
    else if (!r.ok) console.warn(`[Aurora] 디스코드가 알림을 받지 않았어요 (${r.status}). 관리 → 설정에서 웹훅 주소를 확인해 주세요.`);
  } catch {
    later(batch);
  } finally {
    sending = false;
  }
  schedule();
}

function later(batch: typeof queue): void {
  const again = batch.filter((q) => q.tries < RETRY_AFTER.length);
  if (!again.length) return;
  holdUntil = Date.now() + RETRY_AFTER[Math.max(...again.map((q) => q.tries))] * 1000;
  for (const q of again) q.tries++;
  queue.unshift(...again);
}

/** Queues an alert if this kind of event is switched on. Returns the queued alert (for retract). Never throws. */
export function notify(e: NotifyEvent): object | null {
  try {
    const s = getSettings();
    if (!s.discordWebhook) return null;
    const g = groupFor(e);
    if (!g || !s.discordEvents.includes(g)) return null;
    if (queue.length >= 200) return null; // something is flooding; the log still has everything
    const item = embed(e);
    queue.push({ item, tries: 0 });
    schedule();
    return item;
  } catch {
    return null;
  }
}

/** Takes back an alert that hasn't gone out yet (only while it is still waiting in the queue). */
export function retract(item: object | null): void {
  const i = item ? queue.findIndex((q) => q.item === item) : -1;
  if (i >= 0) queue.splice(i, 1);
}

const ago = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m}분` : m < 1440 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${Math.floor(m / 1440)}일 ${Math.floor((m % 1440) / 60)}시간`;
};
const when = (t: number) => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });

/**
 * The site itself went up or down ('server' alerts). "Up" waits in the queue like the others (after a power cut
 * the NAS is often back before the internet is). "Down" is sent at once, because there is no time left for the
 * queue, and waits at most `waitMs` so stopping never hangs on Discord.
 *  - start: just came up. `lastAlive` is set when the previous run ended without a proper stop
 *    (power cut, crash, killed): then the alert says so and when it was last seen running.
 *  - stop: got the stop signal (Container Manager stop/restart, NAS shutdown, update).
 */
export async function serverAlert(
  kind: 'start' | 'stop',
  info: { version: string; uptimeMs?: number; lastAlive?: number | null; signal?: string },
  waitMs = 4000,
): Promise<void> {
  try {
    const s = getSettings();
    if (!s.discordWebhook || !s.discordEvents.includes('server')) return;
    const action = kind === 'stop' ? 'server-stop' : info.lastAlive ? 'server-crash' : 'server-start';
    const fields = [{ name: '버전', value: `${versionLabel(info.version)} (${info.version})`, inline: true }];
    let description: string | undefined;
    if (kind === 'stop') {
      fields.push({ name: '켜져 있던 시간', value: ago(info.uptimeMs ?? 0), inline: true });
      description = info.signal === 'SIGINT' ? '직접 멈췄어요.' : '컨테이너를 멈추거나 다시 시작하거나 NAS 를 껐어요.';
    } else if (info.lastAlive) {
      fields.push({ name: '마지막으로 켜져 있던 때', value: `${when(info.lastAlive)} 무렵`, inline: true });
      description = '지난번에 종료 신호 없이 꺼졌다가(정전, 강제 종료, 오류 등) 다시 켜졌어요.';
    } else {
      description = '정상적으로 켜졌어요.';
    }
    const item: Embed = { title: ACTION_NAMES[action], description, color: ACTION_COLOR[action], fields, timestamp: new Date().toISOString() };
    if (kind === 'start') {
      queue.push({ item, tries: 0 });
      return schedule();
    }
    await Promise.race([
      post(s.discordWebhook, { username: config.siteName.slice(0, 80), embeds: [item] }),
      new Promise((r) => setTimeout(r, waitMs).unref()),
    ]);
  } catch {
    // Discord unreachable: nothing to do.
  }
}

/** "테스트 보내기": sends right away and says whether Discord accepted it. */
export async function sendTest(url: string, by: string): Promise<{ ok: boolean; message: string }> {
  if (!WEBHOOK_RE.test(url)) return { ok: false, message: '디스코드 웹훅 주소가 아니에요.' };
  try {
    const r = await post(url, {
      username: config.siteName.slice(0, 80),
      embeds: [{ title: '알림 테스트', description: `${config.siteName} 활동 알림이 이 채널로 와요.`, color: 0x5a4fcf, fields: [{ name: '보낸 사람', value: by, inline: true }], timestamp: new Date().toISOString() }],
    });
    if (r.ok) return { ok: true, message: '보냈어요. 디스코드를 확인해 보세요.' };
    if (r.status === 401 || r.status === 404) return { ok: false, message: '디스코드가 이 웹훅을 모른대요. 주소를 다시 복사해 주세요.' };
    return { ok: false, message: `디스코드가 받지 않았어요 (${r.status}).` };
  } catch {
    return { ok: false, message: 'NAS 에서 디스코드에 연결하지 못했어요.' };
  }
}
