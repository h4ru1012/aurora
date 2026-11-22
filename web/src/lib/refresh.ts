import { useRef } from 'react';

/**
 * Is this request the page quietly loading again what it already shows (window back in front,
 * reconnect, after an upload)? Then the server doesn't log it as someone opening the folder.
 * The first request after opening the page or moving to another folder (or back) is the opening;
 * every later one for the same folder is a quiet reload.
 */
export function useRefreshMark(key: string): () => boolean {
  const opened = useRef({ key, used: false });
  if (opened.current.key !== key) opened.current = { key, used: false };
  return () => {
    if (opened.current.key !== key) return true;
    if (!opened.current.used) {
      opened.current.used = true;
      return false;
    }
    return true;
  };
}
