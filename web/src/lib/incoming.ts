// Files another app shared to this one (web/public/sw.js puts them there).
export interface Incoming {
  files: File[];
  text: string;
  at: number;
}

const db = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('aurora-incoming', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((ok, no) => {
      const r = f(d.transaction('files', mode).objectStore('files'));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  } finally {
    d.close();
  }
}
/** What is waiting (an hour at most: forgotten things shouldn't turn up days later). */
export async function readIncoming(): Promise<Incoming | null> {
  const got = (await run('readonly', (s) => s.get('now')).catch(() => null)) as Incoming | null | undefined;
  return got && Date.now() - got.at < 3_600_000 ? got : null;
}
export const clearIncoming = () => run('readwrite', (s) => s.delete('now')).catch(() => {});

export function startShareTarget(): void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) void navigator.serviceWorker.register('/sw.js').catch(() => {});
}
