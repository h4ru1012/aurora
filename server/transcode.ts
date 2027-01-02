// 변환해서 재생: a video the browser can't play (MKV with AC3/DTS sound, AVI, WMV, HEVC on most PCs…) is turned
// into H.264 + AAC on the fly by ffmpeg and streamed as fragmented MP4. Nothing is written to disk.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type { Transform } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.ts';
import { absPath, kindOf, PathError } from './files.ts';
import { headOnly } from './serve.ts';
import { FORMATS, mediaInfo, type MediaInfo } from './thumbs.ts';

/** At most this many at once (each one keeps a CPU core busy on the NAS). */
const MAX_RUNNING = 2;
const running = new Map<ChildProcess, 'member' | 'visitor'>();
/** Visitors of share links get one of the places at most, so members can always watch. */
const busy = (who: 'member' | 'visitor') => running.size >= MAX_RUNNING || (who === 'visitor' && [...running.values()].includes('visitor'));

/** Sends a video converted from `from` seconds on (seeking starts a new stream). The caller has checked who may watch it. */
export async function sendTranscoded(
  req: FastifyRequest,
  reply: FastifyReply,
  rel: string,
  from: unknown,
  o: { visitor?: boolean; throttle?: Transform | null; onEnd?: (sent: number, t: number) => void },
): Promise<FastifyReply> {
  const abs = absPath(rel);
  if (kindOf(rel, false) !== 'video' || !fs.statSync(abs).isFile()) throw new PathError(400, '영상 파일이 아니에요.');
  if (req.method === 'HEAD') return headOnly(reply, 'video/mp4');
  const who = o.visitor ? 'visitor' : 'member';
  const notBusy = () => {
    if (busy(who)) throw new PathError(503, '지금 다른 영상을 변환하고 있어요. 잠시 뒤에 다시 해 주세요.');
  };
  notBusy();
  const t = Math.max(0, Math.min(Number(from) || 0, 24 * 3600));
  const info = await mediaInfo(abs);
  // Meanwhile the viewer may have left (nobody would ever stop the converting), or others may have started.
  if (reply.raw.destroyed || req.raw.socket.destroyed) return reply;
  notBusy();
  const { proc, stop } = startTranscode(abs, t, info, who);
  let sent = 0;
  proc.stdout!.on('data', (b: Buffer) => (sent += b.length));
  reply.raw.on('close', () => {
    stop();
    o.onEnd?.(sent, t);
  });
  reply.header('cache-control', 'no-store');
  return reply.type('video/mp4').send(o.throttle ? proc.stdout!.pipe(o.throttle) : proc.stdout!);
}

/** What a browser plays without help: these video and sound codecs need no re-encoding. */
const VIDEO_OK = new Set(['h264']);
const AUDIO_OK = new Set(['aac', 'mp3']);

export function transcodeArgs(abs: string, startSec: number, info: MediaInfo): string[] {
  const [v, a] = (info.codec ?? '').split(' / ');
  // H.264 is kept as is (fast: only the sound or the container changes); anything else becomes 720p-ish H.264.
  const video = VIDEO_OK.has(v ?? '')
    ? ['-c:v', 'copy']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-vf', "scale='min(1280,iw)':-2", '-pix_fmt', 'yuv420p'];
  const audio = AUDIO_OK.has(a ?? '') ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k', '-ac', '2'];
  return [
    '-v', 'error',
    ...FORMATS,
    ...(startSec > 0 ? ['-ss', String(startSec)] : []),
    '-i', abs,
    '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn',
    ...video,
    ...audio,
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1',
  ];
}

/** Starts ffmpeg; the caller streams stdout and must call stop() when the viewer goes away. */
export function startTranscode(abs: string, startSec: number, info: MediaInfo, who: 'member' | 'visitor'): { proc: ChildProcess; stop: () => void } {
  const proc = spawn(config.ffmpegPath, transcodeArgs(abs, startSec, info), { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  running.set(proc, who);
  const stop = () => {
    running.delete(proc);
    if (proc.exitCode === null) proc.kill('SIGKILL');
  };
  proc.on('exit', () => running.delete(proc));
  proc.on('error', () => running.delete(proc));
  return { proc, stop };
}
