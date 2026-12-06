// Live updates: while a page is open and on screen it listens to /api/events, where the server says what kind of
// thing just changed (files, members, ...). The lists showing that kind are fetched again, so a new upload, a new
// sign-up or a changed setting shows without reloading. A hidden tab lets go of the connection (a browser allows
// only a few at once per site) and catches up once when it is shown again.
import { useEffect } from 'react';
import { queryClient, refreshFiles } from '@/lib/query';

type Topic = 'files' | 'trash' | 'shares' | 'members' | 'admin' | 'settings' | 'activity' | 'sessions' | 'blocks';

const KEYS: Record<Exclude<Topic, 'files'>, string[]> = {
  trash: ['trash'],
  shares: ['shares'],
  members: ['admin-users', 'admin-stats'],
  admin: ['admin-groups', 'admin-invites', 'admin-folders'],
  settings: ['me', 'admin-settings', 'legal'],
  activity: ['admin-activity'],
  sessions: ['admin-sessions'],
  blocks: ['admin-blocks'],
};

function refresh(topics: Topic[]): void {
  for (const t of topics) {
    if (t === 'files') {
      refreshFiles();
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
      void queryClient.invalidateQueries({ queryKey: ['favorites'] });
    } else for (const k of KEYS[t] ?? []) void queryClient.invalidateQueries({ queryKey: [k] });
  }
}

const ALL = ['files', ...Object.keys(KEYS)] as Topic[];

/** Listen while logged in (call once, in the logged-in shell). */
export function useLiveUpdates(): void {
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let es: EventSource | null = null;
    let wasClosed = false;
    const open = () => {
      if (es) return;
      es = new EventSource('/api/events');
      es.onmessage = (e) => {
        try {
          const { topics } = JSON.parse(e.data) as { topics: Topic[] };
          refresh(topics);
        } catch {
          /* not ours */
        }
      };
      // Back after being away (hidden tab, dropped connection): what changed meanwhile was not heard, so fetch once.
      es.onopen = () => {
        if (wasClosed) refresh(ALL);
        wasClosed = false;
      };
      es.onerror = () => {
        wasClosed = true;
      };
    };
    const close = () => {
      es?.close();
      es = null;
      wasClosed = true;
    };
    const onVisible = () => (document.hidden ? close() : open());
    if (!document.hidden) open();
    else wasClosed = true;
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      es?.close();
      es = null;
    };
  }, []);
}
