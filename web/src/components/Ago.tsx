// "5분 전" that keeps itself true: every relative time on screen shares one clock that ticks while the tab is
// shown (and once more when it comes back), so the words change without a reload.
import { useSyncExternalStore } from 'react';
import { relativeTime } from '@/lib/utils';

let now = Date.now();
const subs = new Set<() => void>();
let timer = 0;
const tick = () => {
  if (document.hidden) return;
  now = Date.now();
  for (const f of subs) f();
};

function subscribe(cb: () => void): () => void {
  subs.add(cb);
  if (subs.size === 1) {
    timer = window.setInterval(tick, 20_000);
    document.addEventListener('visibilitychange', tick);
  }
  return () => {
    subs.delete(cb);
    if (!subs.size) {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    }
  };
}

/** The current time, updated every 20 seconds while the page is shown. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now);
}

/** relativeTime(ms), kept up to date. */
export function Ago({ ms }: { ms: number | null | undefined }) {
  useNow();
  return <>{relativeTime(ms)}</>;
}
