// Light or dark: the device's choice unless the person picked one (kept in this browser).
// Applied as <html data-theme="light|dark">; index.css reads it, and without it follows the device.
import { useSyncExternalStore } from 'react';

export type Theme = 'system' | 'light' | 'dark';
const KEY = 'aurora:theme';
const listeners = new Set<() => void>();

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

let current: Theme = read();

/** Puts the choice on the page (and the phone's status bar colour). */
export function applyTheme(t: Theme = current): void {
  const root = document.documentElement;
  if (t === 'system') delete root.dataset.theme;
  else root.dataset.theme = t;
  // The status bar follows the page: with a fixed choice both of the page's colour tags say the same.
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const own = m.media.includes('dark') ? '#17143d' : '#1e1b4b';
    m.content = t === 'system' ? own : t === 'dark' ? '#17143d' : '#1e1b4b';
  }
}

export function setTheme(t: Theme): void {
  current = t;
  try {
    if (t === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {
    // storage blocked: this page only
  }
  applyTheme(t);
  for (const l of listeners) l();
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
  );
}
