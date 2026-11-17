import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.ts';
import { absPath, cleanRel } from '../files.ts';
import { sendFile } from '../serve.ts';
import { sendStatus } from '../util.ts';

/**
 * Public CDN: every file under <filesRoot>/<CDN_FOLDER> is served at /c/<path>,
 * cacheable by browsers and Cloudflare, loadable from any site. Folders are never listed.
 */
export async function cdnRoutes(app: FastifyInstance): Promise<void> {
  const handler = async (req: import('fastify').FastifyRequest<{ Params: { '*': string }; Querystring: { dl?: string } }>, reply: import('fastify').FastifyReply) => {
    if (!config.cdnFolder) return sendStatus(reply, 404); // turned off in settings
    let rel: string;
    try {
      rel = cleanRel(req.params['*'] ?? ''); // the router has already decoded it
    } catch {
      return sendStatus(reply, 404);
    }
    if (!rel) return sendStatus(reply, 404);
    try {
      const abs = absPath(`${config.cdnFolder}/${rel}`);
      if (!fs.statSync(abs).isFile()) return sendStatus(reply, 404);
      return sendFile(req, reply, abs, {
        download: req.query.dl === '1',
        publicCache: true,
        cacheSeconds: 4 * 60 * 60,
        cors: true,
      });
    } catch {
      return sendStatus(reply, 404);
    }
  };
  app.get('/c/*', handler);
  app.options('/c/*', async (_req, reply) =>
    reply
      .header('access-control-allow-origin', '*')
      .header('access-control-allow-methods', 'GET, HEAD')
      .header('access-control-allow-headers', 'range')
      .header('access-control-max-age', '86400')
      .code(204)
      .send(),
  );

  app.get('/api/cdn', async () => ({ folder: config.cdnFolder, url: `${config.cdnUrl}/c/` }));
}

export function cdnLink(rel: string): string | null {
  if (!config.cdnFolder || !(rel === config.cdnFolder || rel.startsWith(config.cdnFolder + '/'))) return null;
  const inner = rel.slice(config.cdnFolder.length + 1);
  if (!inner) return null;
  return `${config.cdnUrl}/c/${inner.split('/').map(encodeURIComponent).join('/')}`;
}
