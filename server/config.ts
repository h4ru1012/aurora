import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const env = process.env;

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

const UNITS: Record<string, number> = {
  '': 1, b: 1, k: 1024, kb: 1024, m: 1024 ** 2, mb: 1024 ** 2, g: 1024 ** 3, gb: 1024 ** 3, t: 1024 ** 4, tb: 1024 ** 4,
};

/** "20G", "500MB", "1048576" → bytes */
function size(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const m = /^\s*(\d+(?:\.\d+)?)\s*([a-z]*)\s*$/i.exec(value);
  if (!m) return fallback;
  const unit = UNITS[m[2].toLowerCase()];
  return unit === undefined ? fallback : Math.floor(Number(m[1]) * unit);
}

function trustProxy(value: string | undefined): boolean | string {
  const v = value?.trim() ?? '';
  if (v === '' || v.toLowerCase() === 'false') return false;
  if (v.toLowerCase() === 'true') return true;
  return v;
}

const port = int(env.PORT, 3000);
const publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');

export const config = {
  port,
  host: env.HOST || '0.0.0.0',
  publicUrl,
  secureCookies: publicUrl.startsWith('https://'),
  siteName: env.SITE_NAME || 'aurora',
  /** App data: database, thumbnails. */
  dataDir: path.resolve(env.DATA_DIR || path.join(appRoot, 'data')),
  /** The NAS folders the app shows (each top-level folder is a "shared folder"). */
  filesRoot: path.resolve(env.FILES_ROOT || path.join(appRoot, 'data', 'files')),
  adminUsername: (env.ADMIN_USERNAME || 'admin').trim(),
  adminPassword: env.ADMIN_PASSWORD ?? '',
  trustProxy: trustProxy(env.TRUST_PROXY),
  maxUploadSize: size(env.MAX_UPLOAD_SIZE, 50 * 1024 ** 3),
  // Cloudflare (free) rejects request bodies over 100 MB, so chunks stay well below that.
  chunkSize: Math.min(64 * 1024 ** 2, Math.max(1024 ** 2, size(env.UPLOAD_CHUNK_SIZE, 16 * 1024 ** 2))),
  uploadParallel: Math.min(16, Math.max(1, int(env.UPLOAD_PARALLEL, 3))),
  trashDays: Math.max(1, int(env.TRASH_DAYS, 30)),
  ffmpegPath: env.FFMPEG_PATH || 'ffmpeg',
  /** Top-level folder whose files anyone can load at /c/<path> (CDN). Empty = off. */
  cdnFolder: (env.CDN_FOLDER ?? 'CDN').replace(/^\/+|\/+$/g, ''),
  /** Optional separate host for CDN links (e.g. https://cdn.example.com, DNS-only so big files skip Cloudflare). */
  cdnUrl: (env.CDN_URL || publicUrl).replace(/\/+$/, ''),
  /** Built web app (Vite output). */
  webDist: path.join(appRoot, 'web', 'dist'),
};

if (config.adminPassword.length > 0 && config.adminPassword.length < 8) {
  console.error('[aurora] ADMIN_PASSWORD 는 8자 이상이어야 해요.');
  process.exit(1);
}
