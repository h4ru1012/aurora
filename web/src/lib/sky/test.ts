// Test servers only (SKY_TEST=1, the '하늘 시험' panel): try the sky with any weather, time of day and place.
// The choices stay for this browser tab (sessionStorage) and are read by the sky picture and the date lines.
import { useSyncExternalStore } from 'react';
import type { SkyPlace, SkyWeather } from '@/components/SkyBanner';

export interface SkyTest {
  /** Weather to show instead of the real one. */
  weather: SkyWeather | null;
  /** Milliseconds added to the clock (the chosen time of day, which then keeps running). */
  shift: number;
  /** Place to show instead of the real one. */
  place: SkyPlace | null;
}

const KEY = 'aurora:skyTest';
const NONE: SkyTest = { weather: null, shift: 0, place: null };
let state: SkyTest = (() => {
  try {
    return { ...NONE, ...(JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<SkyTest> | null) };
  } catch {
    return NONE;
  }
})();
const subs = new Set<() => void>();

export function getSkyTest(): SkyTest {
  return state;
}
export function setSkyTest(patch: Partial<SkyTest>): void {
  state = { ...state, ...patch };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // storage blocked: kept for this page only
  }
  for (const f of subs) f();
}
export function useSkyTest(): SkyTest {
  return useSyncExternalStore(
    (cb) => (subs.add(cb), () => subs.delete(cb)),
    () => state,
  );
}
/** The clock the sky runs on: the real one, moved by the test panel's time of day. */
export const skyClock = () => Date.now() + state.shift;
