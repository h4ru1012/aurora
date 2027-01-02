// Sends a file from disk with Range support, caching headers and safe inline types.
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { contentDisposition } from './util.ts';
import { through } from './throttle.ts';

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', svg: 'image/svg+xml', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff',
  ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', ts: 'video/mp2t', mts: 'video/mp2t', m2ts: 'video/mp2t', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg',
  opus: 'audio/ogg', pdf: 'application/pdf', zip: 'application/zip', json: 'application/json',
  vtt: 'text/vtt; charset=utf-8', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};

/** Shown as plain text so uploaded HTML/JS can never run on our origin. */
const TEXT = new Set('txt md log csv xml yml yaml ini conf srt js ts tsx jsx css html htm py sh json'.split(' '));

/** What web pages elsewhere load from the CDN. A script only from an address of its own, where it can't touch this site. */
const PAGE_PARTS: Record<string, string> = { css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', xml: 'application/xml; charset=utf-8' };
const SCRIPTS: Record<string, string> = { js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', wasm: 'application/wasm' };

export function mimeOf(name: string, cdn: 'site' | 'own' | null = null): string {
  const ext = path.extname(name).slice(1).toLowerCase();
  if (cdn && PAGE_PARTS[ext]) return PAGE_PARTS[ext];
  if (cdn === 'own' && SCRIPTS[ext]) return SCRIPTS[ext];
  if (TEXT.has(ext)) return 'text/plain; charset=utf-8';
  return MIME[ext] ?? 'application/octet-stream';
}

interface SendOptions {
  download: boolean;
  /** Name in Content-Disposition (defaults to the file's name). */
  name?: string;
  /** Called for the whole file or any range of it: the file's size when it starts at the beginning, else the bytes of this piece. */
  onDownload?: (bytes: number, start: number) => void;
  /** Called first with the bytes this response would send (the whole file or one range); may throw to refuse. */
  beforeSend?: (bytes: number) => void;
  /** Called for every response that sends bytes: how many, and where in the file they start. */
  onSent?: (bytes: number, start: number) => void;
  /** Called when the browser already has this very file and shows its own copy (nothing is sent). */
  onCached?: () => void;
  cacheSeconds?: number;
  /** Public CDN files: shared cache + any site may load them. */
  publicCache?: boolean;
  cors?: boolean;
  /** Served as CDN file: on the site's address or on the CDN's own (see mimeOf). */
  cdn?: 'site' | 'own';
  /** Speed limit for this response (see throttle.ts). */
  throttle?: import('node:stream').Transform | null;
}

/** The answer to HEAD for something made on the spot (a zip, a converted video): what it would be, without making it. */
export const headOnly = (reply: FastifyReply, type: string): FastifyReply => reply.header('cache-control', 'no-store').type(type).send();

function parseRange(header: string, size: number): { start: number; end: number } | null | 'invalid' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null; // multi-range etc.: send the whole file
  let start: number;
  let end: number;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (!suffix) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}

export function sendFile(req: FastifyRequest, reply: FastifyReply, abs: string, opts: SendOptions): FastifyReply {
  const st = fs.statSync(abs);
  if (!st.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
  const name = opts.name ?? path.basename(abs);
  const type = mimeOf(name, opts.cdn);
  const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;

  // Resuming a download ("only if it is still the same file"): a changed file is sent whole, or the pieces won't fit.
  const same = req.headers['if-range'];
  const rangeHeader = !same || same === etag || same === st.mtime.toUTCString() ? req.headers.range : undefined;

  // Refused (e.g. over the daily download amount) before any file header is set, so the error is plain JSON.
  if (opts.beforeSend && req.method !== 'HEAD' && req.headers['if-none-match'] !== etag) {
    const r = rangeHeader && st.size > 0 ? parseRange(rangeHeader, st.size) : null;
    if (r !== 'invalid') opts.beforeSend(r ? r.end - r.start + 1 : st.size);
  }

  reply.header('accept-ranges', 'bytes');
  reply.header('etag', etag);
  reply.header('last-modified', st.mtime.toUTCString());
  reply.header('cache-control', `${opts.publicCache ? 'public' : 'private'}, max-age=${opts.cacheSeconds ?? 0}`);
  reply.header('x-content-type-options', 'nosniff');
  reply.header('content-disposition', contentDisposition(opts.download ? 'attachment' : 'inline', name));
  // Opened directly, a file can't script our pages (Chrome's PDF viewer refuses sandboxed frames).
  reply.header(
    'content-security-policy',
    type.startsWith('application/pdf')
      ? "frame-ancestors 'self'"
      : "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
  );
  // The app shows files in a frame of its own (PDF, text): the site-wide DENY would stop that.
  reply.header('x-frame-options', 'SAMEORIGIN');
  if (opts.cors) reply.header('access-control-allow-origin', '*');

  if (req.headers['if-none-match'] === etag) {
    opts.onCached?.();
    return reply.code(304).send();
  }

  const range = rangeHeader && st.size > 0 ? parseRange(rangeHeader, st.size) : null;
  if (range === 'invalid') {
    reply.header('content-range', `bytes */${st.size}`);
    return reply.code(416).send();
  }
  reply.type(type);
  if (req.method === 'HEAD') {
    reply.header('content-length', st.size);
    return reply.send();
  }
  if (range) {
    const length = range.end - range.start + 1;
    opts.onDownload?.(range.start === 0 ? st.size : length, range.start);
    opts.onSent?.(length, range.start);
    reply.code(206);
    reply.header('content-range', `bytes ${range.start}-${range.end}/${st.size}`);
    reply.header('content-length', range.end - range.start + 1);
    const part = fs.createReadStream(abs, { start: range.start, end: range.end, highWaterMark: 1024 * 1024 });
    return reply.send(through(part, opts.throttle));
  }
  opts.onDownload?.(st.size, 0);
  opts.onSent?.(st.size, 0);
  reply.header('content-length', st.size);
  const whole = fs.createReadStream(abs, { highWaterMark: 1024 * 1024 });
  return reply.send(through(whole, opts.throttle));
}
