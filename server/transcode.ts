// 변환해서 재생: a video the browser can't play (MKV with AC3/DTS sound, AVI, WMV, HEVC on most PCs…) is turned
// into H.264 + AAC on the fly by ffmpeg and streamed as fragmented MP4. Nothing is written to disk.
import { spawn, type ChildProcess } from 'node:child_process';
import { config } from './config.ts';
import { FORMATS, type MediaInfo } from './thumbs.ts';

/** At most this many at once (each one keeps a CPU core busy on the NAS). */
const MAX_RUNNING = 2;
const running = new Set<ChildProcess>();

export const transcodeBusy = () => running.size >= MAX_RUNNING;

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
export function startTranscode(abs: string, startSec: number, info: MediaInfo): { proc: ChildProcess; stop: () => void } {
  const proc = spawn(config.ffmpegPath, transcodeArgs(abs, startSec, info), { stdio: ['ignore', 'pipe', 'ignore'] });
  running.add(proc);
  const stop = () => {
    running.delete(proc);
    if (proc.exitCode === null) proc.kill('SIGKILL');
  };
  proc.on('exit', () => running.delete(proc));
  proc.on('error', () => running.delete(proc));
  return { proc, stop };
}
