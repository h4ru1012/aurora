// Speed limits. One pacing "bucket" per person (or per share-link visitor IP) and direction, so
// parallel downloads or upload chunks share the limit instead of each getting the full speed.
import { Transform, type Readable } from 'node:stream';
import type { FastifyRequest } from 'fastify';
import { clientInfo } from './audit.ts';
import type { User } from './db.ts';
import { getSettings } from './settings.ts';

const MB = 1024 * 1024;
const SLICE = 64 * 1024; // pace in small steps so the speed stays even

class Bucket {
  rate: number;
  /** When the next byte may go out (ms). */
  private next = 0;
  lastUsed = Date.now();
  constructor(rate: number) {
    this.rate = rate;
  }
  /** Waits until `n` more bytes fit the rate. */
  async take(n: number): Promise<void> {
    const now = Date.now();
    this.lastUsed = now;
    // Allow a short burst (~0.25 s worth) after being idle.
    const start = Math.max(now - 250, this.next);
    this.next = start + (n / this.rate) * 1000;
    const wait = this.next - now;
    if (wait > 1) await new Promise((r) => setTimeout(r, wait));
  }
}

const buckets = new Map<string, Bucket>();
function bucket(key: string, rate: number): Bucket {
  let b = buckets.get(key);
  if (!b) {
    if (buckets.size > 2000) {
      const old = Date.now() - 10 * 60_000;
      for (const [k, v] of buckets) if (v.lastUsed < old) buckets.delete(k);
    }
    b = new Bucket(rate);
    buckets.set(key, b);
  }
  b.rate = rate; // follows setting changes right away
  return b;
}

/** A stream that lets bytes through at most at the bucket's rate. */
function paced(b: Bucket): Transform {
  return new Transform({
    async transform(chunk: Buffer, _enc, cb) {
      try {
        for (let i = 0; i < chunk.length; i += SLICE) {
          const part = chunk.subarray(i, i + SLICE);
          await b.take(part.length);
          this.push(part);
        }
        cb();
      } catch (err) {
        cb(err as Error);
      }
    },
  });
}

/** Bytes per second this member may use (null = no limit). Admins are never limited. */
export function speedFor(user: User, dir: 'down' | 'up'): number | null {
  if (user.role === 'admin') return null;
  const own = dir === 'down' ? user.speed_down : user.speed_up;
  if (own === 0) return null; // "제한 없음" for this person
  if (own) return own;
  const s = getSettings();
  const mbps = dir === 'down' ? s.speedDownloadMBps : s.speedUploadMBps;
  return mbps > 0 ? Math.round(mbps * MB) : null;
}

/** Throttle for a member's download / upload, or null when unlimited. */
export function memberThrottle(user: User, dir: 'down' | 'up'): Transform | null {
  const rate = speedFor(user, dir);
  return rate ? paced(bucket(`u${user.id}:${dir}`, rate)) : null;
}

/** Throttle for a share-link visitor's download (per visitor IP), or null. */
export function visitorThrottle(req: FastifyRequest): Transform | null {
  const mbps = getSettings().speedShareMBps;
  if (!(mbps > 0)) return null;
  return paced(bucket(`ip${clientInfo(req).ip}:down`, Math.round(mbps * MB)));
}

/** Whether opening/playing files is limited too (off by default so videos don't stutter). */
export const limitViewing = () => getSettings().speedLimitViewing;

/** src piped through the speed limit (if any). Closing either end closes the other, so no file stays open. */
export function through(src: Readable, t: Transform | null | undefined): Readable {
  if (!t) return src;
  src.on('error', (err) => t.destroy(err));
  t.on('close', () => src.destroy());
  return src.pipe(t);
}
