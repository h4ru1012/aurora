import { QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ApiError, api, type Screen, type User } from './api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
    },
  },
});

export interface MeResponse {
  user: User | null;
  siteName: string;
  signupOpen?: boolean;
  emailRequired?: boolean;
  loginTitle?: string;
  setupRequired?: boolean;
  loginNotice?: string;
  shareDefaultDays?: number;
  trashDays?: number;
  legalRequired?: boolean;
  /** 아이디·비밀번호 찾기 works (a mail server is connected). */
  canRecover?: boolean;
  /** The address passkeys work at (null: none on this site). */
  passkeyHost?: string | null;
  /** 드라이브 연결 (WebDAV) is on. */
  webdav?: boolean;
  /** A test server (SKY_TEST=1): show the '하늘 시험' panel. */
  skyTest?: boolean;
}

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: () => api.get<MeResponse>('/api/me'), staleTime: 60_000,
    // The server is away: ask until it is back.
    refetchInterval: (q) => (q.state.status === 'error' ? 5000 : false) });
}

/** Where logging in leads: the page that was asked for (?next=), only ever one of this site. */
export function afterLogin(search: string): string {
  const next = new URLSearchParams(search).get('next');
  return next && /^\/(?![/\\])/.test(next) && !next.startsWith('/login') ? next : '/files';
}

/** Logs out and forgets what was on screen, but not what the login page shows (the site's name, what works here). */
export async function logOut(): Promise<void> {
  await api.post('/api/auth/logout').catch(() => {});
  const me = queryClient.getQueryData<MeResponse>(['me']);
  queryClient.clear();
  if (me) queryClient.setQueryData<MeResponse>(['me'], { ...me, user: null });
}

/** The logged-in user (only use inside the logged-in part of the app). */
export function useUser(): User {
  const { data } = useMe();
  if (!data?.user) throw new Error('useUser outside a logged-in route');
  return data.user;
}

/** May I see this page? (관리 → 화면 권한; admins see all of them.) */
export const seesScreen = (u: User, s: Screen) => !u.hiddenScreens?.includes(s);

window.addEventListener('aurora:logged-out', () => {
  queryClient.setQueryData<MeResponse>(['me'], (old) => (old ? { ...old, user: null } : old));
});

/** Refresh every folder listing (after uploads, moves, deletes). */
export function refreshFiles() {
  void queryClient.invalidateQueries({ queryKey: ['list'] });
  void queryClient.invalidateQueries({ queryKey: ['recent'] });
  void queryClient.invalidateQueries({ queryKey: ['search'] });
  void queryClient.invalidateQueries({ queryKey: ['usage'] });
}

/** Tab title: "page · site name" (the name the admin chose), or just the site name. */
export function usePageTitle(page?: string) {
  const site = useMe().data?.siteName;
  useEffect(() => {
    if (site) document.title = page ? `${page} · ${site}` : site;
  }, [page, site]);
}
