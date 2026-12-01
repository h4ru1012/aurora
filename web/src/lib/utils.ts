import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "1.0.0" → "Aurora V1", "1.2.0" → "Aurora V1.2", "1.2.3" → "Aurora V1.2.3" (same rule as the server). */
export function versionLabel(version: string): string {
  return `Aurora V${version.replace(/(\.0)+$/, '')}`;
}

export function formatBytes(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(digits)} ${units[i]}`;
}

const dateFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit' });

export function formatDate(ms: number | null | undefined, withTime = false): string {
  if (!ms) return '—';
  return (withTime ? dateTimeFmt : dateFmt).format(ms);
}

/** "방금", "5분 전", "어제 14:02", "3일 전", else a date. */
export function relativeTime(ms: number | null | undefined): string {
  if (!ms) return '—';
  const diff = Date.now() - ms;
  if (diff < 60_000) return '방금';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}분 전`;
  const d = new Date(ms);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return `오늘 ${timeFmt.format(ms)}`;
  if (d.toDateString() === yesterday.toDateString()) return `어제 ${timeFmt.format(ms)}`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}일 전`;
  return dateFmt.format(ms);
}

export function formatDuration(sec: number | undefined): string {
  if (sec === undefined || !Number.isFinite(sec)) return '—';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** URL path segment for a relative file path (each part encoded, slashes kept). */
export const encodePath = (rel: string) => rel.split('/').map(encodeURIComponent).join('/');

/**
 * 컨테이너 is its own place, apart from 스토리지: its own menu, its own address (/container/...).
 * On the server its files happen to be kept under this name; nothing on screen treats it as a 스토리지 folder.
 */
export const BOX = '컨테이너';
export const inBox = (rel: string) => rel === BOX || rel.startsWith(BOX + '/');

/** The page that shows this path. */
export function hrefOf(rel: string): string {
  if (rel === BOX) return '/container';
  if (inBox(rel)) return `/container/${encodePath(rel.slice(BOX.length + 1))}`;
  return rel ? `/files/${encodePath(rel)}` : '/files';
}

/** "스토리지 › 사진 › 여행" / "컨테이너 › 자료". A member's own 컨테이너 doesn't show their id. */
export function whereLabel(rel: string, ownBox: boolean): string {
  const parts = rel.split('/').filter(Boolean);
  return (inBox(rel) ? [BOX, ...parts.slice(ownBox ? 2 : 1)] : ['스토리지', ...parts]).join(' › ');
}

/** 최고관리자 / 관리자 / 회원 */
export const roleLabel = (u: { role: string; top?: boolean }) => (u.top ? '최고관리자' : u.role === 'admin' ? '관리자' : '회원');

export const parentOf = (rel: string) => rel.split('/').slice(0, -1).join('/');
export const baseName = (rel: string) => rel.split('/').pop() ?? rel;

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}
