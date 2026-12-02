import fs from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.ts';
import { absPath, cleanRel } from '../files.ts';
import { sendFile } from '../serve.ts';
import { sendStatus } from '../util.ts';

/**
 * Public CDN: every file under <filesRoot>/<CDN folder> is served at /cdn/<path> on the site
 * (the older /c/<path> links are sent there),
 * cacheable by browsers and Cloudflare, loadable from any site. Folders are never listed.
 * With a separate CDN address (관리 → 설정 → CDN 주소) the same files are also served at
 * <cdnDomain>/<path>, and that host answers nothing else (no app, no API, no cookies).
 */
export async function cdnRoutes(app: FastifyInstance): Promise<void> {
  // 관리 → 설정 can close the site's own CDN links once a CDN address is set.
  app.get<{ Params: { '*': string }; Querystring: { dl?: string } }>('/cdn/*', (req, reply) =>
    config.cdnSitePath ? serveCdn(req, reply, req.params['*'] ?? '', req.query.dl === '1') : sendStatus(reply, 404),
  );
  // Links from before 1.1 (/c/<path>) move to /cdn/<path>.
  app.get('/c/*', async (req, reply) => (config.cdnSitePath && config.cdnFolder ? reply.redirect(`/cdn/${req.url.slice(3)}`, 301) : sendStatus(reply, 404)));
  app.options('/cdn/*', async (_req, reply) => preflight(reply));
  app.options('/c/*', async (_req, reply) => preflight(reply));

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
  if (!config.cdnHost || req.hostname.toLowerCase() !== config.cdnHost) return undefined;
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
  const dl = new URLSearchParams(rawQuery).get('dl') === '1';
  // Site-style links (/cdn/…, or the older /c/…) pasted onto the CDN address work too.
  for (const prefix of ['cdn/', 'c/']) if (rel.startsWith(prefix) && !cdnFile(rel)) rel = rel.slice(prefix.length);
  return serveCdn(req, reply, rel, dl);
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

function serveCdn(req: FastifyRequest, reply: FastifyReply, relInside: string, download: boolean): FastifyReply | Promise<FastifyReply> {
  const abs = cdnFile(relInside); // null also when the CDN is turned off in settings
  if (!abs) return sendStatus(reply, 404);
  return sendFile(req, reply, abs, { download, publicCache: true, cacheSeconds: 4 * 60 * 60, cors: true });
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
