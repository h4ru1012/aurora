// "5분 전" that keeps itself true: every relative time and clock on screen shares one clock that ticks on the
// wall clock's 0/20/40 seconds while the tab is shown (and once more when it comes back), so the words change
// without a reload and the minute turns over on time.
import { useSyncExternalStore } from 'react';
import { relativeTime } from '@/lib/utils';

let now = Date.now();
const subs = new Set<() => void>();
let timer = 0;
const STEP = 20_000;
const tick = () => {
  now = Date.now();
  for (const f of subs) f();
};
/** Wakes on the wall clock's 0, 20 and 40 seconds, so a clock on screen turns over right as the minute does. */
const schedule = () => {
  timer = window.setTimeout(() => {
    if (!document.hidden) tick();
    schedule();
  }, STEP - (Date.now() % STEP) + 30);
};
const onVisible = () => !document.hidden && tick();

function subscribe(cb: () => void): () => void {
  subs.add(cb);
  if (subs.size === 1) {
    schedule();
    document.addEventListener('visibilitychange', onVisible);
  }
  return () => {
    subs.delete(cb);
    if (!subs.size) {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
}

/** The current time, updated at :00, :20 and :40 of every minute while the page is shown. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now);
}

/** relativeTime(ms), kept up to date. */
export function Ago({ ms }: { ms: number | null | undefined }) {
  useNow();
  return <>{relativeTime(ms)}</>;
}
