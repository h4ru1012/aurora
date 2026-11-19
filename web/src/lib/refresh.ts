import { useRef } from 'react';

/**
 * Is this request the page quietly loading again what it already shows (window back in front,
 * reconnect, after an upload)? Then the server doesn't log it as someone opening the folder.
 * Anything within 3 seconds of opening the page or moving to another folder counts as opening it.
 */
export function useRefreshMark(key: string): () => boolean {
  const opened = useRef({ key, at: Date.now() });
  if (opened.current.key !== key) opened.current = { key, at: Date.now() };
  return () => opened.current.key === key && Date.now() - opened.current.at > 3000;
}
