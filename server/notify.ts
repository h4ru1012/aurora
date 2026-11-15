// Discord webhook alerts for activity-log events (chosen by group in 관리 → 설정).
import { config } from './config.ts';
import { getSettings, WEBHOOK_RE } from './settings.ts';

export const NOTIFY_GROUPS: Record<string, string[]> = {
  login: ['login', 'logout', 'consent', 'withdraw', 'email-change'],
  fail: ['login-fail', 'share-unlock-fail'],
  block: ['ip-blocked'],
  signup: ['signup', 'email-verified'],
  read: ['browse', 'view', 'download', 'zip', 'search'],
  write: ['upload', 'upload-cancel', 'mkdir', 'rename', 'move', 'delete', 'restore', 'purge'],
  share: ['share', 'share-edit', 'share-delete', 'share-view', 'share-download', 'share-zip', 'share-unlock'],
  admin: [
    'member-approve', 'member-reject', 'member-role', 'member-status', 'member-edit', 'member-folders', 'member-password',
    'member-delete', 'member-groups', 'member-limits', 'group-create', 'group-edit', 'group-delete', 'invite-create', 'invite-delete', 'settings', 'session-end', 'session-end-all', 'maintenance', 'setup', 'ip-unblock',
  ],
};

const LABEL: Record<string, string> = {
  login: '로그인', 'email-verified': '메일 인증 완료', 'email-change': '이메일 변경', consent: '약관 동의', withdraw: '회원 탈퇴', 'login-fail': '로그인 실패', logout: '로그아웃', signup: '가입 신청', password: '비밀번호 변경', profile: '이름 변경',
  browse: '폴더 열기', view: '열어 보기', download: '내려받기', zip: 'zip 내려받기', search: '검색',
  upload: '올리기', 'upload-cancel': '올리기 취소', mkdir: '새 폴더', rename: '이름 바꾸기', move: '옮기기', delete: '휴지통으로', restore: '되살리기', purge: '완전히 삭제',
  share: '공유 링크 만들기', 'share-edit': '공유 링크 수정', 'share-delete': '공유 링크 끄기', 'share-view': '공유 링크로 열어 보기',
  'share-download': '공유 링크로 내려받기', 'share-zip': '공유 링크 zip', 'share-unlock': '공유 링크 비밀번호 통과', 'share-unlock-fail': '공유 링크 비밀번호 틀림',
  'member-approve': '가입 승인', 'member-reject': '가입 거절', 'member-role': '권한 변경', 'member-status': '정지/해제', 'member-edit': '회원 정보 변경',
  'member-folders': '볼 수 있는 폴더 변경', 'member-password': '비밀번호 새로 정함', 'member-delete': '계정 삭제',
  'member-groups': '그룹 변경', 'member-limits': '용량 제한 변경', 'group-create': '그룹 만들기', 'group-edit': '그룹 수정', 'group-delete': '그룹 지우기', 'invite-create': '초대 코드 만들기', 'invite-delete': '초대 코드 지우기', settings: '설정 변경', 'session-end': '기기 로그아웃시킴',
  'session-end-all': '모든 기기 로그아웃', maintenance: '유지보수 실행', setup: '설치 마법사 완료', 'ip-blocked': 'IP 차단', 'ip-unblock': 'IP 차단 풀기',
};

// One hue per group so a glance at the channel tells them apart; a few actions inside a group get their own shade.
const COLOR: Record<string, number> = {
  login: 0x22c55e, // green
  fail: 0xf97316, // orange
  block: 0xdc2626, // red
  signup: 0xfacc15, // yellow
  read: 0x38bdf8, // sky blue
  write: 0x8b5cf6, // violet
  share: 0x14b8a6, // teal
  admin: 0xec4899, // pink
};
const ACTION_COLOR: Record<string, number> = {
  logout: 0x94a3b8, // gray
  withdraw: 0x64748b, // dark gray
  delete: 0xb45309, // brown
  purge: 0x7f1d1d, // dark red
};

const groupOf = (action: string) => Object.keys(NOTIFY_GROUPS).find((g) => NOTIFY_GROUPS[g].includes(action));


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
}

function shortUA(ua: string | null): string {
  if (!ua) return '알 수 없음';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const app = /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /Whale/.test(ua) ? '웨일' : /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return [os, app].filter(Boolean).join(' · ') || ua.slice(0, 60);
}

const fmtBytes = (n: number) => (n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);

function embed(e: NotifyEvent) {
  const group = groupOf(e.action) ?? 'admin';
  const lines = [e.path ? `\`/${e.path}\`` : '', e.detail ?? '', e.bytes ? fmtBytes(e.bytes) : ''].filter(Boolean);
  return {
    title: LABEL[e.action] ?? e.action,
    description: lines.join('\n').slice(0, 1000) || undefined,
    color: ACTION_COLOR[e.action] ?? COLOR[group],
    fields: [
      { name: '누가', value: e.who ?? '방문자', inline: true },
      { name: '어디서', value: e.ip ? `${e.ip}${e.country ? ` (${e.country})` : ''}` : '—', inline: true },
      { name: '기기', value: shortUA(e.ua), inline: true },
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

const queue: object[] = [];
let timer: NodeJS.Timeout | null = null;

async function flush(): Promise<void> {
  timer = null;
  const url = getSettings().discordWebhook;
  if (!url || !queue.length) {
    queue.length = 0;
    return;
  }
  const batch = queue.splice(0, 10); // Discord allows 10 embeds per message
  try {
    const r = await post(url, { username: config.siteName.slice(0, 80), embeds: batch });
    if (r.status === 429) {
      queue.unshift(...batch);
      timer = setTimeout(() => void flush(), r.retryAfter ?? 2000);
      return;
    }
  } catch {
    // Discord unreachable: drop this batch rather than piling up.
  }
  if (queue.length) timer = setTimeout(() => void flush(), 1000);
}

/** Queues an alert if this kind of event is switched on. Never throws. */
export function notify(e: NotifyEvent): void {
  try {
    const s = getSettings();
    if (!s.discordWebhook) return;
    const g = groupOf(e.action);
    if (!g || !s.discordEvents.includes(g)) return;
    if (queue.length >= 200) return; // something is flooding; the log still has everything
    queue.push(embed(e));
    timer ??= setTimeout(() => void flush(), 2000);
  } catch {
    // ignore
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
