import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The version in package.json (shown in the sidebar, the 관리 page and the start/stop alerts). */
export const appVersion = (JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')) as { version: string }).version;

/** What people see: "1.0.0" → "Aurora V1", "1.2.0" → "Aurora V1.2", "1.2.3" → "Aurora V1.2.3". */
export function versionLabel(version: string): string {
  return `Aurora V${version.replace(/(\.0)+$/, '')}`;
}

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
  // The next four are only first-run defaults: 관리 → 설정 keeps the real values in the database (see settings.ts).
  siteName: 'Aurora',
  /** App data: database, thumbnails. */
  dataDir: path.resolve(env.DATA_DIR || path.join(appRoot, 'data')),
  /** The NAS folders the app shows (each top-level folder is a "shared folder"). */
  filesRoot: path.resolve(env.FILES_ROOT || path.join(appRoot, 'data', 'files')),
  trustProxy: trustProxy(env.TRUST_PROXY),
  maxUploadSize: 50 * 1024 ** 3,
  // Cloudflare (free) rejects request bodies over 100 MB, so chunks stay well below that.
  chunkSize: Math.min(64 * 1024 ** 2, Math.max(1024 ** 2, size(env.UPLOAD_CHUNK_SIZE, 16 * 1024 ** 2))),
  uploadParallel: Math.min(16, Math.max(1, int(env.UPLOAD_PARALLEL, 3))),
  trashDays: 30,
  ffmpegPath: env.FFMPEG_PATH || 'ffmpeg',
  /** Top-level folder whose files anyone can load at /cdn/<path> (CDN). Empty = off. */
  cdnFolder: 'CDN',
  /**
   * Separate address for the CDN (e.g. https://cdn.example.com, '' = none): its links become <cdnDomain>/<path>,
   * and that host serves only CDN files. Set in 관리 → 설정; CDN_URL is only the first-run default.
   */
  cdnDomain: '',
  /** cdnDomain's host name, lowercased ('' = none); requests for it get CDN files only. */
  cdnHost: '',
  /** Whether <PUBLIC_URL>/cdn/<path> also serves CDN files (always true without a cdnDomain). */
  cdnSitePath: true,
  /**
   * Discord app for "디스코드 연결" (discord.com/developers → OAuth2). Both empty = the feature is off.
   * Its redirect must be <PUBLIC_URL>/api/auth/discord/callback. DISCORD_API_URL is only for tests.
   */
  discordClientId: (env.DISCORD_CLIENT_ID || '').trim(),
  discordClientSecret: (env.DISCORD_CLIENT_SECRET || '').trim(),
  discordApi: (env.DISCORD_API_URL || 'https://discord.com/api').replace(/\/+$/, ''),
  /** Where 새 버전 확인 looks for released versions (UPDATE_REGISTRY_URL is only for tests). */
  updateRegistry: (env.UPDATE_REGISTRY_URL || 'https://ghcr.io').replace(/\/+$/, ''),
  /** Tests only: one local server standing in for the weather, place search, map and IP lookup services. */
  skyServices: (env.SKY_SERVICES_URL || '').replace(/\/+$/, '') || null,
  /** Test servers only (SKY_TEST=1): a '하늘 시험' panel to try any weather, time of day and place on the sky. */
  skyTest: env.SKY_TEST === '1',
  updateImage: 'h4ru1012/aurora',
  /** Built web app (Vite output). */
  webDist: path.join(appRoot, 'web', 'dist'),
};
