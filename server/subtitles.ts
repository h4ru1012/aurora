// Subtitle files beside a video, turned into WebVTT for the browser's player: SRT, VTT and SMI (SAMI, the usual one for
// Korean subtitles). Old Korean files are in EUC-KR (CP949), some in UTF-16.
import fs from 'node:fs';
import { absPath, PathError } from './files.ts';

const LANGS: Record<string, string> = { ko: '한국어', en: 'English', ja: '日本語', zh: '中文', es: 'Español', fr: 'Français', de: 'Deutsch' };
/** Three-letter codes (and the common "jp", "kr") of the same languages. */
const LANG3: Record<string, string> = { kor: 'ko', kr: 'ko', eng: 'en', jpn: 'ja', jp: 'ja', chi: 'zh', zho: 'zh', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de' };
const MAX_SIZE = 5 * 1024 * 1024;

export const isSubtitle = (name: string) => /\.(srt|vtt|smi)$/i.test(name);

/** Subtitle files beside a video: "<name>.srt" / ".vtt" / ".smi", or with a language in between ("<name>.ko.srt"). */
export function subtitlesFor(rel: string): { path: string; label: string; lang: string }[] {
  const parent = rel.split('/').slice(0, -1).join('/');
  const file = rel.split('/').pop() ?? '';
  const stem = file.replace(/\.[^.]+$/, '').normalize('NFC').toLowerCase();
  let names: string[];
  try {
    names = fs.readdirSync(absPath(parent));
  } catch {
    return [];
  }
  const out: { path: string; label: string; lang: string }[] = [];
  for (const n of names) {
    const base = /^(.*)\.(?:srt|vtt|smi)$/i.exec(n.normalize('NFC'))?.[1].toLowerCase();
    if (base === undefined || (base !== stem && !base.startsWith(`${stem}.`))) continue;
    // The whole name first: "Movie.WEB.srt" belongs to "Movie.WEB.mkv", it isn't "Movie" in a language called WEB.
    const lang = base.slice(stem.length + 1);
    if (lang && !/^[a-z]{2,3}(?:[-_][a-z]{2,4})?$/.test(lang)) continue;
    const main = lang.split(/[-_]/)[0];
    const label = LANGS[LANG3[main] ?? main] ?? (lang ? lang.toUpperCase() : '자막');
    out.push({ path: parent ? `${parent}/${n}` : n, label, lang: LANG3[main] ?? (lang || 'ko') });
  }
  return out.slice(0, 20);
}

const TIMES = /^((?:\d+:)?\d{1,2}:\d{2}\.\d{3})[ \t]+-->[ \t]+((?:\d+:)?\d{1,2}:\d{2}\.\d{3})(.*)$/;
const ms = (t: string) => t.split(':').reduce((n, x) => n * 60 + Number(x), 0) * 1000;

/** The same subtitles for a stream that starts `sec` into the video (변환해서 재생 after seeking). */
export function shiftVtt(vtt: string, sec: number): string {
  if (!(sec > 0)) return vtt;
  return vtt
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n');
      const i = lines.findIndex((l) => TIMES.test(l));
      if (i < 0) return block;
      const m = TIMES.exec(lines[i])!;
      const [a, b] = [ms(m[1]) - sec * 1000, ms(m[2]) - sec * 1000];
      if (b <= 0) return null;
      lines[i] = `${time(Math.max(0, a))} --> ${time(b)}${m[3]}`;
      return lines.join('\n');
    })
    .filter((x) => x !== null)
    .join('\n\n');
}

/** One subtitle file as WebVTT, from `from` seconds on. */
export function readSubtitle(rel: string, from: unknown = 0): string {
  if (!isSubtitle(rel)) throw new PathError(400, '자막 파일이 아니에요.');
  const abs = absPath(rel);
  if (fs.statSync(abs).size > MAX_SIZE) throw new PathError(413, '자막 파일이 너무 커요.');
  return shiftVtt(toVtt(fs.readFileSync(abs), rel), Math.min(Number(from) || 0, 86_400));
}

function decode(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  const text = new TextDecoder('utf-8').decode(buf);
  return text.includes('\uFFFD') ? new TextDecoder('euc-kr').decode(buf) : text;
}

export function toVtt(buf: Buffer, name: string): string {
  const text = decode(buf).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/\.smi$/i.test(name)) return smiToVtt(text);
  if (/\.vtt$/i.test(name)) return text.startsWith('WEBVTT') ? text : `WEBVTT\n\n${text}`;
  // SRT: the times use a comma before the milliseconds; the cue numbers may stay (VTT reads them as ids).
  return `WEBVTT\n\n${text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2').trim()}\n`;
}

const time = (ms: number) => new Date(ms).toISOString().slice(11, 23);
const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** <SYNC Start=1200><P Class=KRCC>글<br>둘째 줄 … each shows until the next one starts. */
function smiToVtt(text: string): string {
  const cues: { at: number; cls: string; text: string }[] = [];
  for (const part of text.split(/<sync\b/i).slice(1)) {
    const end = part.indexOf('>');
    const at = Number(/start\s*=\s*["']?(-?\d+)/i.exec(part.slice(0, Math.max(0, end)))?.[1] ?? NaN);
    if (end < 0 || !Number.isFinite(at) || at < 0 || at > 86_400_000) continue;
    // One moment can hold the same words in several languages, each in a <P Class=…> of its own.
    for (const p of part.slice(end + 1).split(/(?=<p\b)/i)) {
      const cls = /^<p\b[^>]{0,200}?class\s*=\s*["']?([\w-]+)/i.exec(p)?.[1].toUpperCase() ?? '';
      if (!cls && !p.replace(/<[^>]*>?/g, '').trim()) continue;
      const body = p
        .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
        .split('\n')
        .map((l) => l.trim())
        .join(' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<(\/?)([ibu])\b[^<>]*>/gi, '\u0001$1$2\u0002')
        .replace(/<[^>]*>?/g, '')
        .replace(/&(#x?[\da-f]+|\w+);?/gi, (all, e: string) => {
          if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
          const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
          return n === 160 ? ' ' : n > 31 && n < 0x110000 ? String.fromCodePoint(n) : '';
        })
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\u0001/g, '<')
        .replace(/\u0002/g, '>');
      cues.push({ at, cls, text: body.split('\n').map((l) => l.trim()).filter(Boolean).join('\n') });
    }
  }
  // Korean if there is some, else whatever language has the most.
  const count = new Map<string, number>();
  for (const c of cues) count.set(c.cls, (count.get(c.cls) ?? 0) + (c.text ? 1 : 0));
  const best = [...count].sort((a, b) => Number(/^KR|^KO/.test(b[0]) && b[1] > 0) - Number(/^KR|^KO/.test(a[0]) && a[1] > 0) || b[1] - a[1])[0]?.[0];
  const mine = cues.filter((c) => c.cls === best).sort((a, b) => a.at - b.at);
  // Until the next moment that is later (several can share one), found from the end.
  const until: number[] = [];
  for (let i = mine.length - 1; i >= 0; i--) {
    const next = mine[i + 1];
    until[i] = !next ? mine[i].at + 5000 : next.at > mine[i].at ? next.at : until[i + 1];
  }
  const out = ['WEBVTT', ''];
  mine.forEach((c, i) => {
    if (c.text) out.push(`${time(c.at)} --> ${time(until[i])}`, c.text, '');
  });
  return out.join('\n');
}
