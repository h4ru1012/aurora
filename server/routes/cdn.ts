import fs from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { audit, cdnAgain } from '../audit.ts';
import { config } from '../config.ts';
import { absPath, cleanRel } from '../files.ts';
import { sendFile } from '../serve.ts';
import { sendStatus } from '../util.ts';

/**
 * Public CDN: every file under <filesRoot>/<CDN folder> is served at /cdn/<path> on the site,
 * cacheable by browsers and Cloudflare, loadable from any site. Folders are never listed.
 * With a separate CDN address (관리 → 설정 → CDN 주소) the same files are also served at
 * <cdnDomain>/<path>, and that host answers nothing else (no app, no API, no cookies).
 */
export async function cdnRoutes(app: FastifyInstance): Promise<void> {
  // 관리 → 설정 can close the site's own CDN links once a CDN address is set.
  app.get<{ Params: { '*': string }; Querystring: { dl?: string } }>('/cdn/*', (req, reply) =>
    config.cdnSitePath ? serveCdn(req, reply, req.params['*'] ?? '', req.query.dl === '1', 'site') : sendStatus(reply, 404),
  );
  app.options('/cdn/*', async (_req, reply) => preflight(reply));

  app.get('/api/cdn', async () => ({ folder: config.cdnFolder, url: cdnBase() }));
}

/** Where CDN links start: "https://cdn.example.com/" or "<PUBLIC_URL>/cdn/". */
export function cdnBase(): string {
  return config.cdnDomain ? `${config.cdnDomain}/` : `${config.publicUrl}/cdn/`;
}

export function cdnLink(rel: string): string | null {
  if (!config.cdnFolder || !(rel === config.cdnFolder || rel.startsWith(config.cdnFolder + '/'))) return null;
  const inner = rel.slice(config.cdnFolder.length + 1);
  if (!inner) return null;
  return cdnBase() + inner.split('/').map(encodeURIComponent).join('/');
}

/**
 * onRequest hook for the whole app: a request for the CDN address is answered here with a CDN file
 * (or 404), so the site itself never shows up under that domain.
 */
export async function cdnHostOnly(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
  // The Host header itself (what the browser asked for, passed on by the proxy), never X-Forwarded-Host:
  // that one a visitor can add, which would open the site under the CDN address (and poison a CDN cache).
  if (!config.cdnHost || hostOf(req) !== config.cdnHost) return undefined;
  const [rawPath, rawQuery = ''] = req.url.split('?');
  if (rawPath === '/healthz') return undefined;
  if (req.method === 'OPTIONS') return preflight(reply);
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendStatus(reply, 405);
  let rel: string;
  try {
    rel = decodeURIComponent(rawPath.slice(1));
  } catch {
    return sendStatus(reply, 404);
  }
  // Only <cdnDomain>/<path>: site-style /cdn/… paths are not taken here (unless a real folder has that name).
  return serveCdn(req, reply, rel, new URLSearchParams(rawQuery).get('dl') === '1', 'own');
}

/** "cdn.example.com:443" → "cdn.example.com" (lowercased). */
function hostOf(req: FastifyRequest): string {
  const h = String(req.headers.host ?? '').trim().toLowerCase();
  return h.startsWith('[') ? h.slice(0, h.indexOf(']') + 1) : h.replace(/:\d+$/, '');
}

/** The absolute path of a file inside the CDN folder, or null (missing, a folder, outside, CDN off). */
function cdnFile(relInside: string): string | null {
  if (!config.cdnFolder) return null;
  try {
    const rel = cleanRel(relInside);
    if (!rel) return null;
    const abs = absPath(`${config.cdnFolder}/${rel}`);
    return fs.statSync(abs).isFile() ? abs : null;
  } catch {
    return null;
  }
}

function serveCdn(req: FastifyRequest, reply: FastifyReply, relInside: string, download: boolean, cdn: 'site' | 'own'): FastifyReply | Promise<FastifyReply> {
  const abs = cdnFile(relInside); // null also when the CDN is turned off in settings
  if (!abs) return sendStatus(reply, 404);
  // The activity log: what was fetched through the CDN, by which address, from which page.
  const rel = `${config.cdnFolder}/${cleanRel(relInside)}`;
  const log = (bytes: number) => {
    if (cdnAgain(req, rel)) return;
    const from = refererHost(req);
    const how = cdn === 'own' ? 'CDN 주소' : '사이트 /cdn 주소';
    audit(req, 'cdn', { path: rel, bytes, userId: null, detail: [how, download ? '내려받기' : '', from ? `보낸 곳 ${from}` : ''].filter(Boolean).join(' · ') });
  };
  return sendFile(req, reply, abs, { download, publicCache: true, cacheSeconds: 4 * 60 * 60, cors: true, cdn, onDownload: log, onCached: () => log(0) });
}

/** The site whose page loaded the file ("forum.example.com"), when the browser says so; not our own pages. */
function refererHost(req: FastifyRequest): string | null {
  try {
    const host = new URL(String(req.headers.referer ?? '')).host.toLowerCase();
    if (!host || host === hostOf(req)) return null;
    return host.slice(0, 100);
  } catch {
    return null;
  }
}

function preflight(reply: FastifyReply): FastifyReply {
  return reply
    .header('access-control-allow-origin', '*')
    .header('access-control-allow-methods', 'GET, HEAD')
    .header('access-control-allow-headers', 'range')
    .header('access-control-max-age', '86400')
    .code(204)
    .send();
}
