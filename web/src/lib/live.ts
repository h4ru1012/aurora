// Live updates: while a page is open and on screen it listens to /api/events, where the server says what kind of
// thing just changed (files, members, ...). The lists showing that kind are fetched again, so a new upload, a new
// sign-up or a changed setting shows without reloading. Lists are also checked as each minute turns over, and a page left
// open across a server update reloads itself into the new version. A hidden tab lets go of the connection (a browser allows
// only a few at once per site) and catches up once when it is shown again.
import { useEffect } from 'react';
import { queryClient, refreshFiles } from '@/lib/query';
import { uploads } from '@/lib/upload';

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

/**
 * Lists that are fetched again as every minute turns over (hh:mm:00) anyway, for what never passes through the app (files changed on the
 * NAS itself, last-seen times, download counts). Forms that are being edited (settings, terms, permissions) are
 * left out so a refetch never resets what someone is typing.
 */
const POLLED = new Set(['list', 'recent', 'favorites', 'usage', 'me-usage', 'trash', 'shares', 'me', 'admin-users', 'admin-stats', 'admin-sessions', 'admin-activity', 'admin-blocks', 'my-sessions']);
const POLL_MS = 60_000;

/** Is it safe to reload the page now? Not while uploading, in a dialog or typing. */
function idle(): boolean {
  if (uploads.getSnapshot().some((u) => u.status === 'uploading' || u.status === 'queued')) return false;
  if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return false;
  const a = document.activeElement;
  if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return !a.value;
  return true;
}

let reloading = false;
/**
 * The server runs another version than this page: load it, once nothing is in progress. Only once per server
 * version, so a page that still comes back old (a cache in between) doesn't reload over and over.
 */
function reloadWhenIdle(serverVersion: string): void {
  const KEY = 'aurora:reloadedFor';
  try {
    if (reloading || sessionStorage.getItem(KEY) === serverVersion) return;
    sessionStorage.setItem(KEY, serverVersion);
  } catch {
    return; // no storage: better no reload than a loop
  }
  reloading = true;
  const tryNow = () => (idle() ? window.location.reload() : window.setTimeout(tryNow, 3000));
  tryNow();
}

/** Listen while logged in (call once, in the logged-in shell). */
export function useLiveUpdates(): void {
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let es: EventSource | null = null;
    let wasClosed = false;
    let again = 0;
    let waitMs = 5000;
    const open = () => {
      if (es) return;
      es = new EventSource('/api/events');
      es.addEventListener('hello', (e) => {
        try {
          const { version } = JSON.parse((e as MessageEvent).data) as { version?: string };
          if (version && version !== __APP_VERSION__) reloadWhenIdle(version);
        } catch {
          /* an older server */
        }
      });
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
        waitMs = 5000;
      };
      es.onerror = () => {
        wasClosed = true;
        // A lost connection comes back by itself, but an error answer (502 from a proxy while the server restarts)
        // ends it for good: open a new one after a while, longer each time.
        if (es?.readyState !== EventSource.CLOSED) return;
        es = null;
        window.clearTimeout(again);
        again = window.setTimeout(() => !document.hidden && open(), waitMs);
        waitMs = Math.min(waitMs * 2, 60_000);
      };
    };
    const close = () => {
      window.clearTimeout(again);
      es?.close();
      es = null;
      wasClosed = true;
    };
    const onVisible = () => (document.hidden ? close() : open());
    if (!document.hidden) open();
    else wasClosed = true;
    document.addEventListener('visibilitychange', onVisible);
    // Right as each minute turns over (hh:mm:00), whenever the page was opened.
    let poll = 0;
    const nextMinute = () => {
      poll = window.setTimeout(() => {
        if (!document.hidden) void queryClient.invalidateQueries({ predicate: (q) => POLLED.has(String(q.queryKey[0])), refetchType: 'active' });
        nextMinute();
      }, POLL_MS - (Date.now() % POLL_MS) + 50);
    };
    nextMinute();
    return () => {
      window.clearTimeout(poll);
      window.clearTimeout(again);
      document.removeEventListener('visibilitychange', onVisible);
      es?.close();
      es = null;
    };
  }, []);
}
