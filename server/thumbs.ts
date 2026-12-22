// Thumbnails (images via sharp, videos via an ffmpeg frame) and media info, cached on disk.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import exifr from 'exifr';
import sharp from 'sharp';
import { config } from './config.ts';
import { kindOf } from './files.ts';
import { decodeHeic } from './heic.ts';
import { sha256 } from './util.ts';

const THUMB_DIR = path.join(config.dataDir, 'thumbs');
fs.mkdirSync(THUMB_DIR, { recursive: true });
sharp.cache(false);
sharp.concurrency(2);

/** Tiny semaphore so a folder of 500 photos doesn't start 500 decoders. */
class Gate {
  private active = 0;
  private queue: (() => void)[] = [];
  private max: number;
  constructor(max: number) {
    this.max = max;
  }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}
const imageGate = new Gate(3);
const videoGate = new Gate(2);
const probeGate = new Gate(3);
const inflight = new Map<string, Promise<string | null>>();

export const THUMB_SIZES = [240, 480, 960] as const;

function run(cmd: string, args: string[], timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (c: Buffer) => chunks.push(c));
    p.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`${path.basename(cmd)} exited ${code}`));
    });
  });
}

/**
 * The only containers ffmpeg/ffprobe may read. Without this, a file named .mp4 that is really a playlist
 * (HLS, concat…) could make ffmpeg open other files on the server and show them in a thumbnail.
 */
export const FORMATS = ['-format_whitelist', 'mov,matroska,avi,asf,flv,mpegts,mpeg,mp3,aac,flac,wav,ogg'];

const ffprobePath = () =>
  config.ffmpegPath === 'ffmpeg' ? 'ffprobe' : config.ffmpegPath.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');

async function videoFrame(abs: string): Promise<Buffer> {
  // A frame a little in (the very first one is often black); fall back to the start for short clips.
  for (const at of ['3', '0']) {
    const buf = await run(
      config.ffmpegPath,
      ['-v', 'error', ...FORMATS, '-ss', at, '-i', abs, '-frames:v', '1', '-vf', 'scale=960:-2', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'],
      30_000,
    ).catch(() => Buffer.alloc(0));
    if (buf.length > 0) return buf;
  }
  throw new Error('no frame');
}

/**
 * Thumbnails are kept by a fingerprint of the file, so ones for deleted or changed files are never asked for again.
 * Removes those not looked at in `days` days; failed attempts are retried after a week.
 */
export function pruneThumbs(days = 90): number {
  const cutoff = Date.now() - days * 86_400_000;
  const failCutoff = Date.now() - 7 * 86_400_000;
  let n = 0;
  let dirs: string[];
  try {
    dirs = fs.readdirSync(THUMB_DIR);
  } catch {
    return 0;
  }
  for (const d of dirs) {
    const dir = path.join(THUMB_DIR, d);
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const p = path.join(dir, name);
      try {
        const m = fs.statSync(p).mtimeMs;
        if (m < (name.endsWith('.webp') ? cutoff : failCutoff)) {
          fs.rmSync(p, { force: true });
          if (name.endsWith('.webp')) n++;
        }
      } catch {
        // ignore
      }
    }
  }
  return n;
}

export const isHeic = (name: string) => /\.hei[cf]$/i.test(name);

/** Path of a cached WebP thumbnail, generating it when needed; null if this file can't have one. */
export function thumbnail(abs: string, size: number): Promise<string | null> {
  const st = fs.statSync(abs);
  const kind = kindOf(abs, false);
  if (kind !== 'image' && kind !== 'video') return Promise.resolve(null);
  // ("|2": HEIC photos couldn't be read before, and that was remembered.)
  const key = sha256(`${abs}|${st.size}|${st.mtimeMs}|${size}${isHeic(abs) ? '|2' : ''}`);
  const out = path.join(THUMB_DIR, key.slice(0, 2), `${key}.webp`);
  const seen = fs.statSync(out, { throwIfNoEntry: false });
  if (seen) {
    // Mark it as used (at most once a day), so the clean-up below keeps it.
    if (Date.now() - seen.mtimeMs > 86_400_000) {
      try {
        const now = new Date();
        fs.utimesSync(out, now, now);
      } catch {
        // ignore
      }
    }
    return Promise.resolve(out);
  }
  const failed = `${out}.fail`;
  if (fs.existsSync(failed)) return Promise.resolve(null);
  const existing = inflight.get(out);
  if (existing) return existing;

  const job = (kind === 'image' ? imageGate : videoGate)
    .run(async () => {
      const raw = isHeic(abs) ? await decodeHeic(abs) : null;
      const input = kind === 'image' ? abs : await videoFrame(abs);
      const pic = raw
        ? sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 4 } }).removeAlpha()
        : sharp(input, { failOn: 'none', limitInputPixels: 268_402_689 }).rotate(); // honour EXIF orientation
      const buf = await pic
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer();
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(`${out}.tmp`, buf);
      fs.renameSync(`${out}.tmp`, out);
      return out;
    })
    .catch(() => {
      // Remember the failure so we don't retry on every listing.
      try {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(failed, '');
      } catch {
        // ignore
      }
      return null;
    })
    .finally(() => inflight.delete(out));
  inflight.set(out, job);
  return job;
}

export interface MediaInfo {
  width?: number;
  height?: number;
  duration?: number;
  takenAt?: number;
  camera?: string;
  lens?: string;
  exposure?: string;
  gps?: { lat: number; lon: number };
  codec?: string;
}

const EXIF_HEAD = 1024 * 1024;
const EXIF_WHOLE = 100 * 1024 * 1024;
/**
 * What a photo says about itself. The file is read here and only its contents are handed over: given a path, exifr
 * leaves the file open, which Node 26 takes for an error that can end the whole server. The start of the file is
 * enough, except for the kinds that may keep it further back.
 */
async function exifOf(abs: string, options: Parameters<typeof exifr.parse>[1]): Promise<Record<string, unknown> | null> {
  const h = await fs.promises.open(abs, 'r');
  try {
    const { size } = await h.stat();
    const whole = size <= EXIF_WHOLE && /\.(heic|heif|avif|tiff?)$/i.test(abs);
    const buf = Buffer.alloc(whole ? size : Math.min(size, EXIF_HEAD));
    let got = 0;
    while (got < buf.length) {
      const { bytesRead } = await h.read(buf, got, buf.length - got, got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    return ((await exifr.parse(buf.subarray(0, got), options)) as Record<string, unknown> | undefined) ?? null;
  } finally {
    await h.close();
  }
}

/** When a photo or video says it was taken (null: it doesn't). */
export async function takenAt(abs: string): Promise<number | null> {
  if (kindOf(abs, false) === 'video') return (await mediaInfo(abs)).takenAt ?? null;
  const ex = await exifOf(abs, ['DateTimeOriginal', 'CreateDate']).catch(() => null);
  const when = ex?.DateTimeOriginal ?? ex?.CreateDate;
  return when instanceof Date && !Number.isNaN(when.getTime()) ? when.getTime() : null;
}

export async function mediaInfo(abs: string): Promise<MediaInfo> {
  const kind = kindOf(abs, false);
  const info: MediaInfo = {};
  if (kind === 'image') {
    try {
      const meta = await sharp(abs, { failOn: 'none' }).metadata();
      const rotated = (meta.orientation ?? 1) >= 5;
      info.width = rotated ? meta.height : meta.width;
      info.height = rotated ? meta.width : meta.height;
    } catch {
      // unsupported format
    }
    try {
      const ex = await exifOf(abs, {
        pick: ['Make', 'Model', 'LensModel', 'DateTimeOriginal', 'CreateDate', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'latitude', 'longitude'],
        gps: true,
      });
      if (ex) {
        const when = ex.DateTimeOriginal ?? ex.CreateDate;
        if (when instanceof Date && !Number.isNaN(when.getTime())) info.takenAt = when.getTime();
        const make = typeof ex.Make === 'string' ? ex.Make.trim() : '';
        const model = typeof ex.Model === 'string' ? ex.Model.trim() : '';
        if (model) info.camera = model.toLowerCase().startsWith(make.toLowerCase()) || !make ? model : `${make} ${model}`;
        if (typeof ex.LensModel === 'string') info.lens = ex.LensModel.trim();
        const parts: string[] = [];
        if (typeof ex.FNumber === 'number') parts.push(`f/${ex.FNumber}`);
        if (typeof ex.ExposureTime === 'number') parts.push(ex.ExposureTime >= 1 ? `${ex.ExposureTime}s` : `1/${Math.round(1 / ex.ExposureTime)}s`);
        if (typeof ex.ISO === 'number') parts.push(`ISO ${ex.ISO}`);
        if (typeof ex.FocalLength === 'number') parts.push(`${Math.round(ex.FocalLength)}mm`);
        if (parts.length) info.exposure = parts.join(' · ');
        if (typeof ex.latitude === 'number' && typeof ex.longitude === 'number') info.gps = { lat: ex.latitude, lon: ex.longitude };
      }
    } catch {
      // no EXIF
    }
  } else if (kind === 'video' || kind === 'audio') {
    try {
      const out = await probeGate.run(() =>
        run(
          ffprobePath(),
          ['-v', 'error', ...FORMATS, '-print_format', 'json', '-show_entries', 'format=duration:format_tags=creation_time:stream=codec_type,codec_name,width,height', abs],
          15_000,
        ),
      );
      const j = JSON.parse(out.toString('utf8')) as {
        format?: { duration?: string; tags?: { creation_time?: string } };
        streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number }[];
      };
      const v = j.streams?.find((s) => s.codec_type === 'video');
      const a = j.streams?.find((s) => s.codec_type === 'audio');
      if (v?.width && kind === 'video') {
        info.width = v.width;
        info.height = v.height;
      }
      info.codec = [v?.codec_name, a?.codec_name].filter(Boolean).join(' / ') || undefined;
      const d = Number(j.format?.duration);
      if (Number.isFinite(d)) info.duration = d;
      const c = j.format?.tags?.creation_time ? Date.parse(j.format.tags.creation_time) : NaN;
      if (Number.isFinite(c)) info.takenAt = c;
    } catch {
      // ffprobe missing or unreadable file
    }
  }
  return info;
}
