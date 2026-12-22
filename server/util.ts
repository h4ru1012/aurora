import crypto from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import type { FastifyReply } from 'fastify';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Unbiased random id from [A-Za-z0-9]. */
export function randomId(length = 10): string {
  let id = '';
  while (id.length < length) {
    for (const byte of crypto.randomBytes(length * 2)) {
      if (byte < 248 && id.length < length) id += ALPHABET[byte % 62];
    }
  }
  return id;
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** Plain-text status page, e.g. "404 Not Found". */
export function sendStatus(reply: FastifyReply, code: number): FastifyReply {
  return reply.code(code).type('text/plain; charset=utf-8').send(`${code} ${STATUS_CODES[code] ?? ''}`.trim());
}

/** A JSON error the UI shows as-is (Korean, never a server path). */
export function fail(reply: FastifyReply, code: number, message: string): FastifyReply {
  return reply.code(code).send({ error: message });
}

/** Content-Disposition that keeps Korean file names intact in every browser. */
export function contentDisposition(kind: 'inline' | 'attachment', name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** Translates fs error codes so responses never leak server paths. */
export function fsErrorMessage(err: unknown): { code: number; message: string } {
  const c = (err as NodeJS.ErrnoException)?.code;
  switch (c) {
    case 'ENOENT':
      return { code: 404, message: '파일이나 폴더를 찾을 수 없어요.' };
    case 'EEXIST':
      return { code: 409, message: '같은 이름이 이미 있어요.' };
    case 'EACCES':
    case 'EPERM':
      return { code: 403, message: 'NAS 가 이 파일에 접근을 허락하지 않아요.' };
    case 'ENOTEMPTY':
      return { code: 409, message: '폴더가 비어 있지 않아요.' };
    case 'ENOSPC':
      return { code: 507, message: 'NAS 저장 공간이 부족해요.' };
    case 'ENAMETOOLONG':
      return { code: 400, message: '이름이 너무 길어요.' };
    case 'EXDEV':
      return { code: 409, message: '다른 볼륨으로는 옮길 수 없어요.' };
    default:
      return { code: 500, message: '파일 작업 중 문제가 생겼어요.' };
  }
}

/** Today as YYYY-MM-DD in the server's time zone (TZ=Asia/Seoul in the Docker image), not UTC. */
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
