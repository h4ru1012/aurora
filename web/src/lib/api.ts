// Typed client for the aurora server API.

export type Role = 'admin' | 'user';

export const PERMS = ['list', 'open', 'download', 'zip', 'upload', 'mkdir', 'rename', 'move', 'delete', 'share'] as const;
export type Perm = (typeof PERMS)[number];
/** A folder a member was given and what they may do there; ownOnly = rename/move/delete only their own files; until = ends then (ms). */
export interface Grant {
  path: string;
  perms: Perm[];
  ownOnly: boolean;
  until?: number | null;
}
export type Kind = 'folder' | 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'archive' | 'doc' | 'other';

/** Pages an admin can keep from members (server/screens.ts). */
export type Screen = 'recent' | 'photos' | 'search' | 'container' | 'shares' | 'trash';

export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
  /** 최고관리자: the one admin who owns the site. */
  top?: boolean;
  status: 'pending' | 'active' | 'disabled';
  createdAt: number;
  lastSeenAt: number | null;
  inviteCode?: string | null;
  /** Folders set for this person directly. */
  folders: Grant[] | null;
  groups?: { id: number; name: string }[];
  /** What they may actually do (groups + own, combined); null for admins. */
  grants?: Grant[] | null;
  downloadDaily?: number | null;
  uploadQuota?: number | null;
  /** My own folder ("컨테이너/<아이디>"), its size cap in bytes (null = no limit), and what the admin chose (null = default, 0 = no limit). */
  container?: string | null;
  containerQuota?: number | null;
  containerQuotaSet?: number | null;
  /** 화면 권한: pages this person doesn't get, and what was chosen for them alone (null = nothing). */
  hiddenScreens?: Screen[];
  hiddenScreensSet?: Screen[] | null;
  /** bytes/s: null = site default, 0 = no limit */
  speedDown?: number | null;
  speedUp?: number | null;
  /** Must agree to the current terms before using the site. */
  needsConsent?: boolean;
  email?: string | null;
  emailVerified?: boolean;
  /** Admin list only: accounts that left or were deleted and used this e-mail. */
  pastAccounts?: { username: string; how: 'withdraw' | 'deleted'; at: number }[];
  /** Must add / confirm an e-mail before using the site. */
  needsEmail?: boolean;
  termsAgreedAt?: number | null;
  /** 2단계 인증: when it was turned on (null = off), and recovery codes left. */
  twoFactorAt?: number | null;
  recoveryLeft?: number;
  /** How many passkeys they have (only in the admin's list of members). */
  passkeys?: number;
  termsVersion?: number | null;
  /** Wants a mail when someone logs in on a new device. */
  loginMail?: boolean;
  /** Linked Discord account (null = not linked). */
  discord?: { id: string; username: string; displayName: string | null; linkedAt: number | null } | null;
  /** The site has a Discord app set up (DISCORD_CLIENT_ID/SECRET), so members can link. */
  discordOn?: boolean;
  /** Must link Discord before using the site. */
  needsDiscord?: boolean;
}

export interface Entry {
  name: string;
  path: string;
  kind: Kind;
  size: number;
  mtime: number;
  count?: number;
  cdn?: string | null;
  /** The CDN folder itself: changed only from the settings. */
  locked?: boolean;
  /** For members: whether they uploaded/created it. */
  mine?: boolean;
  /** A member's top level: each granted folder's permissions. */
  perms?: Perm[];
  ownOnly?: boolean;
  /** A folder's hand-picked icon (none = guessed from its name). */
  icon?: string;
}

export interface MediaInfo {
  width?: number;
  height?: number;
  duration?: number;
  takenAt?: number;
  camera?: string;
  lens?: string;
  exposure?: string;
  gps?: { lat: number; lon: number };
  codec?: string;
}

export interface Share {
  id: string;
  path: string;
  name: string;
  kind: Kind;
  createdAt: number;
  expiresAt: number | null;
  hasPassword: boolean;
  downloads: number;
  /** Stops after this many downloads (null = no limit); used = it has reached it. */
  maxDownloads: number | null;
  used: boolean;
  /** What it shares is in the trash: works again once that is put back. */
  trashed: boolean;
  /** 받기 링크: the most it takes in all (null = no limit), and what came so far. */
  maxBytes: number | null;
  gotBytes: number;
  /** Who made it (admins only see this). */
  maker?: string | null;
  /** 받기 링크: visitors send files in; downloads = files received. */
  receive: boolean;
  url: string;
}

export interface Invite {
  code: string;
  createdAt: number;
  expiresAt: number | null;
  maxUses: number;
  uses: number;
  folders: string[];
  groups?: { id: number; name: string }[];
  /** Who signed up with it; status 'rejected' (signup refused) or 'deleted' (removed after approval) once the account is gone. */
  usedBy: { id: number | null; username: string; name: string; usedAt: number; status: string }[];
}

export interface TrashItem {
  id: string;
  name: string;
  originalPath: string;
  kind: Kind;
  size: number;
  deletedAt: number;
  expiresAt: number;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

type Json = Record<string, unknown> | unknown[];

export async function request<T>(method: string, url: string, body?: Json): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.');
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // not JSON (e.g. a proxy error page)
  }
  if (!res.ok) {
    const message = typeof data.error === 'string' ? data.error : res.status === 413 ? '파일이 너무 커요.' : `문제가 생겼어요 (${res.status}).`;
    if (res.status === 401 && !url.startsWith('/api/auth/') && !url.startsWith('/api/s/')) window.dispatchEvent(new Event('aurora:logged-out'));
    throw new ApiError(res.status, message, data);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body: Json = {}) => request<T>('POST', url, body),
  put: <T>(url: string, body: Json) => request<T>('PUT', url, body),
  patch: <T>(url: string, body: Json) => request<T>('PATCH', url, body),
  del: <T>(url: string) => request<T>('DELETE', url),
};

const PART = 500;
/** A long list a part at a time: on a slow disk one request for thousands of files would run into a proxy's time limit. */
export async function inParts<T>(list: string[], send: (part: string[]) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < list.length; i += PART) out.push(await send(list.slice(i, i + PART)));
  return out;
}
/** Moving or trashing what was picked. What is inside a folder that was picked too (search results) goes along with it. */
export async function eachPath(url: '/api/fs/move' | '/api/fs/delete', paths: string[], more: Record<string, string> = {}): Promise<void> {
  const picked = new Set(paths);
  const inPicked = (p: string) => {
    for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) if (picked.has(p.slice(0, i))) return true;
    return false;
  };
  await inParts([...picked].filter((p) => !inPicked(p)), (part) => api.post(url, { ...more, paths: part }));
}

const q = (rel: string) => `path=${encodeURIComponent(rel)}`;

export const urls = {
  file: (rel: string, download = false) => `/api/fs/file?${q(rel)}${download ? '&dl=1' : ''}`,
  thumb: (rel: string, size = 240) => `/api/fs/thumb?${q(rel)}&size=${size}`,
  shareFile: (id: string, rel: string, download = false) => `/api/s/${id}/file?${q(rel)}${download ? '&dl=1' : ''}`,
  shareThumb: (id: string, rel: string, size = 240) => `/api/s/${id}/thumb?${q(rel)}&size=${size}`,
};

/** Starts a browser download without leaving the page. */
export function startDownload(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function downloadZip(paths: string[]) {
  const { url } = await api.post<{ url: string }>('/api/fs/zip', { paths });
  startDownload(url);
}

export interface ActivityRow {
  id: number;
  action: string;
  path: string;
  bytes: number;
  at: number;
  ip: string | null;
  country: string | null;
  ua: string | null;
  detail: string | null;
  userId: number | null;
  username: string | null;
  name: string | null;
  /** The person's role now (null for visitors and deleted members). */
  role?: string | null;
}

export interface GroupInfo {
  id: number;
  name: string;
  members: number[];
  folders: Grant[];
  hiddenScreens: Screen[] | null;
}

export interface Usage {
  container: { path: string; used: number; quota: number | null } | null;
  downloadToday: number;
  downloadLimit: number | null;
  uploaded: number;
  uploadQuota: number | null;
  /** Speeds that apply to me in bytes/s (null = no limit). */
  speedDown: number | null;
  speedUp: number | null;
}
