// iPhone photos (HEIC): sharp can't read them (patents), so libheif compiled to WebAssembly does. It takes a second or
// two a photo, so it runs in a thread of its own and the server keeps answering meanwhile. One photo at a time.
import fs from 'node:fs';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';

export interface RawImage {
  data: Uint8Array;
  width: number;
  height: number;
}
type Answer = { id: number; image?: RawImage; error?: string };

const MAX_BYTES = 80 * 1024 * 1024;
const IDLE_MS = 60_000;
const TIMEOUT_MS = 60_000;

let worker: Worker | null = null;
let idle: NodeJS.Timeout | null = null;
let lastId = 0;
const waiting = new Map<number, { ok: (i: RawImage) => void; no: (e: Error) => void }>();

function stop(why: string): void {
  void worker?.terminate();
  worker = null;
  for (const w of waiting.values()) w.no(new Error(why));
  waiting.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL(import.meta.url));
  w.unref();
  w.on('message', (a: Answer) => {
    const p = waiting.get(a.id);
    waiting.delete(a.id);
    if (a.image) p?.ok(a.image);
    else p?.no(new Error(a.error ?? 'heic'));
  });
  w.on('error', (err) => worker === w && stop(String(err)));
  worker = w;
  return w;
}

let last: Promise<unknown> = Promise.resolve();
/** The picture's pixels (RGBA), already turned the right way up. */
export function decodeHeic(abs: string): Promise<RawImage> {
  const run = async () => {
    if (idle) clearTimeout(idle);
    const id = ++lastId;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await new Promise<RawImage>((ok, no) => {
        waiting.set(id, { ok, no });
        timer = setTimeout(() => stop('heic timeout'), TIMEOUT_MS);
        getWorker().postMessage({ id, abs });
      });
    } finally {
      clearTimeout(timer);
      // Its memory grows with the biggest photo so far: let go of it once nobody needs it.
      idle = setTimeout(() => stop('idle'), IDLE_MS);
      idle.unref();
    }
  };
  const p = last.then(run, run);
  last = p.catch(() => {});
  return p;
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  const { default: decode } = await import('heic-decode');
  port.on('message', async ({ id, abs }: { id: number; abs: string }) => {
    try {
      if (fs.statSync(abs).size > MAX_BYTES) throw new Error('too big');
      const { data, width, height } = await decode({ buffer: fs.readFileSync(abs) });
      const bytes = new Uint8Array(data);
      port.postMessage({ id, image: { data: bytes, width, height } } satisfies Answer, [bytes.buffer]);
    } catch (err) {
      port.postMessage({ id, error: String(err) } satisfies Answer);
    }
  });
}
