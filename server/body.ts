// The body of an upload, and what becomes of the rest of it when the answer is already "no".
import type { IncomingMessage } from 'node:http';
import { PassThrough, type Readable } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * The body as a stream that may be dropped halfway without taking the connection along: what is still on its way is
 * then read into nothing, so the answer gets through. (Destroying the request itself would cut the line.)
 */
export function bodyOf(raw: IncomingMessage): Readable {
  const out = new PassThrough();
  raw.on('error', (err) => out.destroy(err));
  raw.on('close', () => {
    if (!raw.complete) out.destroy(new Error('aborted'));
  });
  out.on('close', () => {
    raw.unpipe(out);
    raw.resume();
  });
  return raw.pipe(out);
}

/** Room for a list of up to 5000 long paths (Korean takes three bytes a letter). */
export const LIST_BODY = 8 * 1024 * 1024;

const REST_MS = 30_000;
/**
 * For an answer that may come before everything arrived. Closing right after it would lose the answer on its way (the
 * sender only sees a broken connection), so the rest is let in unread for a while; who is still sending then is cut off.
 */
export function letRestIn(req: FastifyRequest, reply: FastifyReply): void {
  reply.raw.once('finish', () => {
    if (req.raw.complete) return;
    req.raw.resume();
    const { socket } = req.raw;
    const cut = setTimeout(() => {
      if (!req.raw.complete) socket.destroy();
    }, REST_MS);
    cut.unref();
    req.raw.once('close', () => clearTimeout(cut));
  });
}
