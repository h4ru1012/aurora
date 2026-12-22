// Same permission rules as server/files.ts, so the UI only offers what will work.
import type { Entry, Grant, Perm, User } from './api';

export const PERM_INFO: { perm: Perm; label: string; short: string; hint: string }[] = [
  { perm: 'list', label: '목록 보기', short: '목록', hint: '폴더 안의 파일 이름이 보여요.' },
  { perm: 'open', label: '열어 보기', short: '열기', hint: '미리보기, 재생, 썸네일.' },
  { perm: 'download', label: '내려받기', short: '받기', hint: '파일을 하나씩 내려받아요.' },
  { perm: 'zip', label: '한꺼번에 받기', short: 'zip', hint: '여러 개나 폴더를 통째로 zip 으로 받아요.' },
  { perm: 'upload', label: '올리기', short: '올리기', hint: '파일과 폴더를 올려요.' },
  { perm: 'mkdir', label: '새 폴더', short: '새폴더', hint: '이 안에 폴더를 만들어요.' },
  { perm: 'rename', label: '이름 바꾸기', short: '이름', hint: '파일과 폴더 이름을 바꿔요.' },
  { perm: 'move', label: '옮기기', short: '옮기기', hint: '다른 폴더로 옮겨요. 밖으로 옮기려면 삭제 권한도 필요해요.' },
  { perm: 'delete', label: '삭제', short: '삭제', hint: '휴지통으로 보내요. 지운 사람이 휴지통에서 되살릴 수 있어요.' },
  { perm: 'share', label: '공유 링크', short: '공유', hint: '로그인 없이 볼 수 있는 링크를 만들어요.' },
];

/** Quick choices in the permission editor. */
export const PRESETS: { label: string; perms: Perm[] }[] = [
  { label: '보기만', perms: ['list', 'open'] },
  { label: '내려받기까지', perms: ['list', 'open', 'download', 'zip'] },
  { label: '올리기까지', perms: ['list', 'open', 'download', 'zip', 'upload'] },
  { label: '정리까지', perms: ['list', 'open', 'download', 'zip', 'upload', 'mkdir', 'rename', 'move'] },
  { label: '모두', perms: ['list', 'open', 'download', 'zip', 'upload', 'mkdir', 'rename', 'move', 'delete', 'share'] },
];

export const DEFAULT_PERMS: Perm[] = ['list', 'open', 'download', 'zip'];

export type Caps = Record<Perm, boolean> & { ownOnly: boolean };

const ALL: Caps = { list: true, open: true, download: true, zip: true, upload: true, mkdir: true, rename: true, move: true, delete: true, share: true, ownOnly: false };
const NONE: Caps = { list: false, open: false, download: false, zip: false, upload: false, mkdir: false, rename: false, move: false, delete: false, share: false, ownOnly: false };

export function grantFor(user: User, rel: string): Grant | null {
  let best: Grant | null = null;
  for (const g of user.grants ?? user.folders ?? []) {
    if ((rel === g.path || rel.startsWith(g.path + '/')) && (!best || g.path.length > best.path.length)) best = g;
  }
  return best;
}

/** What this user may do at this path. */
export function capsAt(user: User, rel: string): Caps {
  if (user.role === 'admin') return ALL;
  if (rel === '') return { ...NONE, list: true };
  const g = grantFor(user, rel);
  if (!g) return NONE;
  const c = { ...NONE, ownOnly: g.ownOnly };
  for (const p of g.perms) c[p] = true;
  return c;
}

/** Rename/move/delete an entry: the permission, and for "own files only", that it is theirs. */
export function canChange(user: User, e: Entry, perm: 'rename' | 'move' | 'delete'): boolean {
  // 컨테이너 itself and each person's container: same rule as the server (an admin may only delete one).
  if (e.locked) return false; // the CDN folder: settings only
  const parts = e.path.split('/');
  if (parts[0] === '컨테이너' && parts.length <= 2 && (perm !== 'delete' || user.role !== 'admin' || parts.length === 1)) return false;
  // A folder the admin opened to this member is shared with others: only what is inside it changes.
  if (user.role !== 'admin' && (user.grants ?? user.folders ?? []).some((g) => g.path === e.path)) return false;
  const c = capsAt(user, e.path);
  return c[perm] && (!c.ownOnly || e.mine === true);
}

/** May this person copy it (like taking it home)? */
export const canCopy = (user: User, e: Entry) => capsAt(user, e.path)[e.kind === 'folder' ? 'zip' : 'download'] && !(e.path.startsWith('컨테이너') && e.path.split('/').length <= 1);

/** May this person put other contents into this file? (server: assertReplace) */
export function canReplace(user: User, e: Entry): boolean {
  if (e.kind === 'folder' || !capsAt(user, e.path).open || !capsAt(user, e.path.split('/').slice(0, -1).join('/')).upload) return false;
  return user.role === 'admin' || e.mine === true || canChange(user, e, 'delete');
}

/** "목록·열기·받기" */
export function permSummary(g: Grant): string {
  if (!g.perms.length) return '숨김';
  // A date that has passed: the grant no longer applies, so say so.
  const until = g.until ? (g.until < Date.now() ? ` · ${untilLabel(g.until)}에 끝남` : ` · ${untilLabel(g.until)}까지`) : '';
  if (PRESETS[PRESETS.length - 1].perms.every((p) => g.perms.includes(p))) return (g.ownOnly ? '모두 (바꾸기·지우기는 본인 것만)' : '모두') + until;
  const s = PERM_INFO.filter((i) => g.perms.includes(i.perm)).map((i) => i.short).join('·') || '없음';
  return (g.ownOnly && OWN_ONLY_PERMS.some((p) => g.perms.includes(p)) ? `${s} (본인 것만)` : s) + until;
}

/** The changes "내가 올린 것만" applies to. */
export const OWN_ONLY_PERMS: Perm[] = ['rename', 'move', 'delete'];

/** "11월 30일" (or with the year when it isn't this year). */
export function untilLabel(t: number): string {
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${sameYear ? '' : `${d.getFullYear()}년 `}${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** <input type="date"> value ⇄ the end of that day (local time). */
export const untilToInput = (t: number | null | undefined) => {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const inputToUntil = (v: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).getTime() : null;
};

/** Does the user have this permission anywhere? (e.g. show "공유 링크" in the menu) */
export const hasAnywhere = (user: User, perm: Perm) => user.role === 'admin' || (user.grants ?? user.folders ?? []).some((g) => g.perms.includes(perm));
