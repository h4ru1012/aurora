// Same permission rules as server/files.ts, so the UI only offers what will work.
import type { Entry, Grant, Perm, User } from './api';

export const PERM_INFO: { perm: Perm; label: string; short: string; hint: string }[] = [
  { perm: 'list', label: '목록 보기', short: '목록', hint: '폴더 안의 파일 이름이 보여요.' },
  { perm: 'open', label: '열어 보기', short: '열기', hint: '미리보기, 재생, 썸네일.' },
  { perm: 'download', label: '내려받기', short: '받기', hint: '파일을 하나씩 내려받아요.' },
  { perm: 'zip', label: '한꺼번에 받기', short: 'zip', hint: '여러 개나 폴더를 통째로 zip 으로 받아요.' },
  { perm: 'upload', label: '올리기', short: '올리기', hint: '파일과 폴더를 올려요.' },
  { perm: 'edit', label: '수정', short: '수정', hint: '새 폴더, 이름 바꾸기, 옮기기.' },
  { perm: 'delete', label: '삭제', short: '삭제', hint: '휴지통으로 보내요. 지운 사람이 휴지통에서 되살릴 수 있어요.' },
  { perm: 'share', label: '공유 링크', short: '공유', hint: '로그인 없이 볼 수 있는 링크를 만들어요.' },
];

/** Quick choices in the permission editor. */
export const PRESETS: { label: string; perms: Perm[] }[] = [
  { label: '보기만', perms: ['list', 'open'] },
  { label: '내려받기까지', perms: ['list', 'open', 'download', 'zip'] },
  { label: '올리기까지', perms: ['list', 'open', 'download', 'zip', 'upload'] },
  { label: '모두', perms: ['list', 'open', 'download', 'zip', 'upload', 'edit', 'delete', 'share'] },
];

export const DEFAULT_PERMS: Perm[] = ['list', 'open', 'download', 'zip'];

export type Caps = Record<Perm, boolean> & { ownOnly: boolean };

const ALL: Caps = { list: true, open: true, download: true, zip: true, upload: true, edit: true, delete: true, share: true, ownOnly: false };
const NONE: Caps = { list: false, open: false, download: false, zip: false, upload: false, edit: false, delete: false, share: false, ownOnly: false };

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

/** Edit/delete an entry: the permission, and for "own files only", that it is theirs. */
export function canChange(user: User, e: Entry, perm: 'edit' | 'delete'): boolean {
  // 컨테이너 itself and each person's container: same rule as the server (an admin may only delete one).
  if (e.locked) return false; // the CDN folder: settings only
  const parts = e.path.split('/');
  if (parts[0] === '컨테이너' && parts.length <= 2 && (perm === 'edit' || user.role !== 'admin' || parts.length === 1)) return false;
  // A folder the admin opened to this member is shared with others: only what is inside it changes.
  if (user.role !== 'admin' && (user.grants ?? user.folders ?? []).some((g) => g.path === e.path)) return false;
  const c = capsAt(user, e.path);
  return c[perm] && (!c.ownOnly || e.mine === true);
}

/** "목록·열기·받기" */
export function permSummary(g: Grant): string {
  if (!g.perms.length) return '숨김';
  if (PRESETS[3].perms.every((p) => g.perms.includes(p))) return g.ownOnly ? '모두 (수정·삭제는 본인 것만)' : '모두';
  const s = PERM_INFO.filter((i) => g.perms.includes(i.perm)).map((i) => i.short).join('·') || '없음';
  return g.ownOnly && (g.perms.includes('edit') || g.perms.includes('delete')) ? `${s} (본인 것만)` : s;
}

/** Does the user have this permission anywhere? (e.g. show "공유 링크" in the menu) */
export const hasAnywhere = (user: User, perm: Perm) => user.role === 'admin' || (user.grants ?? user.folders ?? []).some((g) => g.perms.includes(perm));
