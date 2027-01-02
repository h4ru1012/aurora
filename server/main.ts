import fs from 'node:fs';
import path from 'node:path';
import Fastify, { LogController } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { purgeExpiredSessions } from './auth.ts';
import { appVersion, config } from './config.ts';
import { db } from './db.ts';
import { purgeOldTrash } from './ops.ts';
import { pruneThumbs } from './thumbs.ts';
import { adminRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { cdnHostOnly, cdnRoutes } from './routes/cdn.ts';
import { fsRoutes } from './routes/fs.ts';
import { liveShare, shareRoutes } from './routes/share.ts';
import { systemRoutes } from './routes/system.ts';
import { skyRoutes } from './sky.ts';
import { storageRoutes } from './storage.ts';
import { localOnlyUntilSetup, needsSetup, setupRoutes } from './routes/setup.ts';
import { getSettings } from './settings.ts';
import { purgeStaleUploads, uploadRoutes } from './routes/upload.ts';
import { webdavRoutes } from './routes/webdav.ts';
import { fail, fsErrorMessage, sendStatus } from './util.ts';
import { PathError } from './files.ts';
import { auditVisit } from './audit.ts';
import { eventRoutes } from './events.ts';
import { photoRoutes, refreshPhotos } from './photos.ts';
import { followMovedFolders } from './follow.ts';
import { blockWholeSite, deviceCookie, purgeOldFailures } from './blocks.ts';
import { purgeOldCodes } from './email.ts';
import { serverAlert } from './notify.ts';
import { startUpdateChecks } from './update.ts';
import { checkDisk, dailyBackup } from './upkeep.ts';

export async function buildApp() {
  const app = Fastify({
    logger: process.env.NODE_ENV === 'test' ? false : { level: process.env.LOG_LEVEL || 'info' },
    trustProxy: config.trustProxy,
    // No log line per request (too noisy on a NAS); errors are still logged.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 1024 * 1024,
  });

  const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'strict-origin-when-cross-origin');
    reply.header('content-security-policy', CSP);
    // Older browsers that don't know frame-ancestors: no framing either.
    reply.header('x-frame-options', 'DENY');
    // Only the sky asks for the location; nothing here uses the camera, microphone, payments or USB.
    reply.header('permissions-policy', 'geolocation=(self), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()');
    // A page opened from here (or that opened this one) can't reach back into it.
    reply.header('cross-origin-opener-policy', 'same-origin');
    // Over HTTPS (through the reverse proxy): browsers keep using HTTPS for this site for half a year.
    if (req.protocol === 'https') reply.header('strict-transport-security', 'max-age=15552000');
    // Shared from another app before the page could set up its helper (sw.js): nothing is taken in here.
    if (req.method === 'POST' && req.url === '/share-target') return reply.redirect('/incoming?failed=1', 303);
    // Cross-site writes (CSRF) are refused: browsers always send Origin on these.
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      // A browser that marks the request as coming from another site is refused even without Origin.
      if (req.headers['sec-fetch-site'] === 'cross-site') return reply.code(403).send({ error: '다른 사이트에서 온 요청은 받지 않아요.' });
      const origin = req.headers.origin;
      if (origin !== undefined) {
        let host: string | null = null;
        try {
          host = new URL(origin).host;
        } catch {
          // "null" or garbage
        }
        if (host !== req.headers.host) return reply.code(403).send({ error: '다른 사이트에서 온 요청은 받지 않아요.' });
      }
    }
  });

  // Must come before the route plugins: a plugin keeps the error handler that was set when it was registered.
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof PathError) return fail(reply, err.code, err.message);
    const e = err as NodeJS.ErrnoException & { statusCode?: number };
    if (typeof e.syscall === 'string') {
      // A file system error nobody caught: say it in words, never the server's own paths.
      const { code, message } = fsErrorMessage(e);
      if (code >= 500) req.log.error(err);
      return fail(reply, code, message);
    }
    const status = typeof e.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500;
    if (status >= 500) req.log.error(err);
    const message =
      status === 413
        ? '보낸 데이터가 너무 커요.'
        : status === 415
          ? '보낸 데이터의 형식을 받을 수 없어요.'
          : status === 429
            ? '요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.'
            : status >= 500
              ? '서버에서 문제가 생겼어요.'
              : '요청이 올바르지 않아요.';
    return fail(reply, status, message);
  });

  app.addHook('onRequest', localOnlyUntilSetup);
  app.addHook('onRequest', cdnHostOnly);
  await app.register(fastifyCookie);
  // After the cookie plugin (hooks run in the order they are added): both need the browser's cookies.
  app.addHook('onRequest', deviceCookie);
  app.addHook('onRequest', blockWholeSite);
  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(fsRoutes);
  await app.register(uploadRoutes);
  await app.register(shareRoutes);
  await app.register(cdnRoutes);
  await app.register(systemRoutes);
  await app.register(skyRoutes);
  await app.register(storageRoutes);
  await app.register(setupRoutes);
  await app.register(eventRoutes);
  await app.register(photoRoutes);
  await app.register(webdavRoutes);

  app.get('/healthz', async () => ({ ok: true }));
  // Lets phones and computers install the site like an app (home screen icon, its own window), under the site's name.
  app.get('/manifest.webmanifest', async (_req, reply) =>
    reply
      .type('application/manifest+json; charset=utf-8')
      .header('cache-control', 'no-cache')
      .send({
        name: config.siteName,
        short_name: config.siteName.slice(0, 12),
        lang: 'ko',
        start_url: '/files',
        scope: '/',
        display: 'standalone',
        background_color: '#0e0f16',
        theme_color: '#1e1b4b',
        // Android: the installed site shows up in other apps' share menus (web/public/sw.js takes the files).
        share_target: { action: '/share-target', method: 'POST', enctype: 'multipart/form-data', params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'files', accept: ['*/*'] }] } },
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        ],
      }),
  );
  // The static plugin answers "/" (a folder) with 403; the app decides where to go.
  app.get('/', async (_req, reply) => reply.redirect('/files'));

  // Files are looked up per request, so a rebuild (new hashed names) works without a restart.
  fs.mkdirSync(config.webDist, { recursive: true });
  {
    await app.register(fastifyStatic, {
      root: config.webDist,
      prefix: '/',
      index: false,
      setHeaders(res, filePath) {
        // Vite puts a content hash in every asset name.
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.header('cache-control', 'public, max-age=31536000, immutable');
        else if (filePath.endsWith('sw.js')) res.header('cache-control', 'no-cache');
      },
    });
  }
  const indexPath = path.join(config.webDist, 'index.html');
  let indexCache: { mtime: number; html: string } | null = null;
  const indexHtml = (): string | null => {
    try {
      const mtime = fs.statSync(indexPath).mtimeMs;
      if (indexCache?.mtime !== mtime) indexCache = { mtime, html: fs.readFileSync(indexPath, 'utf8') };
      return indexCache.html;
    } catch {
      return null;
    }
  };

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: '없는 주소예요.' });
    // /.well-known/... (Discord, Apple, ACME and others look there) are files that don't exist here, not app pages.
    const html = req.method === 'GET' && !req.url.startsWith('/c/') && !req.url.startsWith('/cdn/') && !req.url.startsWith('/.well-known/') && (req.url.startsWith('/files/') || req.url.startsWith('/container/') || !/\.[a-z0-9]{2,5}$/i.test(req.url.split('?')[0])) ? indexHtml() : null;
    // The site name chosen by the admin, so the tab and link previews show it before the app loads.
    const page = html && withPreview(html, req.url);
    if (page) {
      // Client-side routes (/files/..., /admin, /s/<id>) all load the app. Link-preview bots (Discord, KakaoTalk...)
      // fetching the page to draw a card are logged apart from visitors.
      auditVisit(req, isPreviewBot(req.headers['user-agent']));
      return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(page);
    }
    return sendStatus(reply, 404);
  });

  return app;
}

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A share link's card is titled with the shared file's or folder's name, but only when the link is open to anyone
 * who has it. Behind a password the card only says that a password is needed (nothing about what is shared shows,
 * same rule as /api/s/:id), and a link that is gone or expired keeps the plain title.
 */
function sharedTitle(pathOnly: string): string | null {
  const id = /^\/s\/([A-Za-z0-9]{10})(?:\/|$)/.exec(pathOnly)?.[1];
  if (!id) return null;
  // Exactly what a visitor would get: a link the page itself would answer "없거나 만료된 링크예요" to (expired, its
  // maker suspended or no longer allowed to share it) gives its name away in the card neither.
  const s = liveShare(id);
  if (!s) return null;
  if (s.password_hash) return '비밀번호가 걸린 공유 링크';
  const leaf = s.path.split('/').filter(Boolean).pop();
  if (s.mode === 'receive') return leaf ? `${esc(leaf)} · 파일 보내기` : '파일 보내기';
  return leaf ? esc(leaf) : null;
}

/**
 * The page with the site's name and what a messenger needs to draw a link card (Open Graph and Twitter tags:
 * Discord, KakaoTalk, Slack, Telegram, X, Facebook...). The card shows the site name, the admin's line about it (if any) and the icon.
 */
export function withPreview(html: string, url: string): string {
  const name = esc(config.siteName);
  const base = config.publicUrl;
  const pathOnly = url.split('?')[0].split('#')[0];
  const shared = pathOnly.startsWith('/s/');
  const title = shared ? sharedTitle(pathOnly) ?? `${name} · 공유 링크` : name;
  // The lines are set by the admin (관리 → 설정). Left empty, the card has no line under the title at all.
  const s = getSettings();
  const about = esc(shared ? s.previewShareText : s.previewText);
  const tags = [
    about && `<meta name="description" content="${about}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${name}" />`,
    `<meta property="og:title" content="${title}" />`,
    about && `<meta property="og:description" content="${about}" />`,
    `<meta property="og:url" content="${esc(base + encodeURI(decodeURIComponentSafe(pathOnly)))}" />`,
    `<meta property="og:image" content="${esc(base)}/icon-512.png" />`,
    `<meta property="og:image:width" content="512" />`,
    `<meta property="og:image:height" content="512" />`,
    `<meta property="og:image:alt" content="${name} 로고" />`,
    `<meta property="og:locale" content="ko_KR" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${title}" />`,
    about && `<meta name="twitter:description" content="${about}" />`,
    `<meta name="twitter:image" content="${esc(base)}/icon-512.png" />`,
  ]
    .filter(Boolean)
    .join('\n    ');
  // A function, so "$&" or "$'" in the admin's text stays as written (a string would read them as codes).
  return html.replace('<title>Aurora</title>', () => `<title>${title}</title>\n    ${tags}`);
}

function decodeURIComponentSafe(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

/** Services that fetch a page only to draw a preview card (or index it), not people. */
const PREVIEW_BOT = /discordbot|twitterbot|facebookexternalhit|facebot|slackbot|slack-imgproxy|telegrambot|whatsapp|kakaotalk-scrap|daumoa|linkedinbot|skypeuripreview|embedly|pinterest|redditbot|applebot|googlebot|bingbot|yeti|vkshare|mastodon|bluesky|cardyb|iframely/i;

export function isPreviewBot(ua: string | string[] | undefined): boolean {
  return typeof ua === 'string' && PREVIEW_BOT.test(ua);
}

let lastThumbPrune = 0;

type Log = { info: (m: string) => void; warn: (m: string) => void };
/** Each by itself: one that fails (no room for the backup, say) must not keep the others from being done. */
async function step(log: Log, what: string, run: () => unknown): Promise<void> {
  try {
    await run();
  } catch (err) {
    log.warn(`[Aurora] ${what} 중 문제: ${(err as Error).message}`);
  }
}
const oldTrash = (log: Log) =>
  step(log, '휴지통 정리', async () => {
    const n = await purgeOldTrash((err) => log.warn(`[Aurora] 휴지통에서 지우지 못한 파일: ${err.message}`));
    if (n) log.info(`[Aurora] 정리: 휴지통 ${n}개`);
  });

/** starting: a huge old trash takes long to empty, so that waits until the site is up. */
async function housekeeping(log: Log, starting = false): Promise<void> {
  await step(log, '디스크 확인', () => checkDisk());
  await step(log, '로그인 기록 정리', () => {
    purgeExpiredSessions();
    purgeOldFailures();
    purgeOldCodes();
  });
  if (!starting) await oldTrash(log);
  await step(log, '멈춘 업로드 정리', () => {
    const n = purgeStaleUploads();
    if (n) log.info(`[Aurora] 정리: 멈춘 업로드 ${n}개`);
  });
  await step(log, '활동 기록 정리', () => {
    db.prepare('DELETE FROM activity WHERE at < ?').run(Date.now() - 180 * 86_400_000);
    db.prepare('DELETE FROM shares WHERE expires_at IS NOT NULL AND expires_at < ?').run(Date.now() - 30 * 86_400_000);
  });
  // Once a day: thumbnails nobody has looked at in 90 days.
  await step(log, '썸네일 정리', () => {
    if (Date.now() - lastThumbPrune < 86_400_000) return;
    lastThumbPrune = Date.now();
    const n = pruneThumbs();
    if (n) log.info(`[Aurora] 정리: 안 쓰는 썸네일 ${n}개`);
  });
  // Last, when the rest has made room.
  await step(log, '자동 백업', () => {
    const copy = dailyBackup();
    if (copy) log.info(`[Aurora] 자동 백업: ${copy}`);
  });
}

if (import.meta.main) {
  const app = await buildApp();
  await housekeeping(app.log, true);
  const timer = setInterval(() => void housekeeping(app.log), 60 * 60 * 1000);
  timer.unref();
  // Folders renamed or moved on the NAS itself: their permissions, links and the like follow them (follow.ts).
  const follow = async () => {
    try {
      for (const [from, to] of await followMovedFolders()) app.log.info(`[Aurora] 폴더가 옮겨진 것을 따라감: ${from} → ${to}`);
    } catch (err) {
      app.log.warn(`[Aurora] 옮겨진 폴더 따라가기 실패: ${(err as Error).message}`);
    }
  };
  setTimeout(() => void follow(), 5_000).unref();
  setInterval(() => void follow(), 5 * 60_000).unref();
  // 사진 is ready before anyone opens it (only new and changed files are read).
  setTimeout(() => void refreshPhotos(), 20_000).unref();
  setInterval(() => void refreshPhotos(), 6 * 60 * 60_000).unref();

  // "Still running" mark: touched every minute, removed on a proper stop. Found at start = the last run
  // ended without a stop signal (power cut, crash, killed), and its time says when it was last alive.
  const aliveFile = path.join(config.dataDir, 'running');
  let lastAlive: number | null = null;
  try {
    lastAlive = fs.statSync(aliveFile).mtimeMs;
  } catch {
    // not there: the last stop was a proper one (or this is the first start)
  }
  const touchAlive = () => {
    try {
      fs.writeFileSync(aliveFile, String(process.pid));
    } catch {
      // read-only disk: no crash detection, nothing else breaks
    }
  };
  touchAlive();
  setInterval(touchAlive, 60_000).unref();
  const version = appVersion;
  const startedAt = Date.now();

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    app.log.info(`${signal} 받음, 종료하는 중…`);
    // A proper stop: forget the "still running" mark first, so a slow close below never reads as a crash later.
    try {
      fs.rmSync(aliveFile, { force: true });
    } catch {
      // ignore
    }
    // Docker waits 10 s before forcing: the alert gets at most 4 of them, closing at most 4 more.
    setTimeout(() => process.exit(0), 8000).unref();
    await serverAlert('stop', { version, uptimeMs: Date.now() - startedAt, signal });
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`[Aurora] 실행 중 → ${config.publicUrl}  (파일: ${config.filesRoot})`);
  void oldTrash(app.log);
  void serverAlert('start', { version, lastAlive });
  startUpdateChecks();
  if (needsSetup()) {
    const line = '='.repeat(60);
    console.log(`
${line}
  처음 실행이에요. LAN에서 ${config.publicUrl.startsWith('https://') ? 'http://<NAS 주소>:<포트>' : config.publicUrl}/setup 을 열어
  설치 마법사를 끝내 주세요. 끝날 때까지 외부 접속은 막혀 있어요.
  (예: http://192.168.0.10:3100/setup — 도메인 주소로는 아직 안 열려요)
${line}
`);
  }
  if (!fs.existsSync(path.join(config.webDist, 'index.html'))) app.log.warn('[Aurora] 웹 화면이 아직 빌드되지 않았어요: npm run build');
}
