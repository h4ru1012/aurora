import { useQuery } from '@tanstack/react-query';
import { Camera, ChevronLeft, ChevronRight, Download, Info, MapPin, X, CalendarDays, Ruler, HardDrive, Clock3, Aperture, Pencil } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Entry, MediaInfo } from '@/lib/api';
import { cn, formatBytes, formatDate, formatDuration } from '@/lib/utils';
import { FileIcon, KIND_LABEL } from './FileIcon';
import { TextEditor } from './TextEditor';
import { ZoomImage } from './ZoomImage';
import { leftOffAt, noteWatched } from '@/lib/resume';
import { Button } from './ui/button';
import { Spinner } from './ui/misc';

export interface PreviewSource {
  file: (rel: string, download?: boolean) => string;
  thumb: (rel: string, size?: number) => string;
  info: (rel: string) => Promise<{ media: MediaInfo }>;
  /** Subtitle files beside a video. */
  subtitles?: (rel: string) => Promise<{ tracks: { path: string; label: string; lang: string }[] }>;
  subtitle?: (rel: string, from?: number) => string;
  /** The video converted on the server (H.264/AAC) from `t` seconds on, for what the browser can't play. */
  play?: (rel: string, t: number) => string;
}

/** Codecs every current browser plays; anything else may come out silent, black or not at all. */
const PLAYS = {
  video: new Set(['h264', 'vp8', 'vp9', 'av1']),
  audio: new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']),
};
function mayNotPlay(codec?: string): boolean {
  if (!codec) return false;
  const [v, a] = codec.split(' / ');
  return (!!v && !PLAYS.video.has(v)) || (!!a && !PLAYS.audio.has(a));
}

/** A converted stream can't be seeked by the player itself: a bar of our own starts a new stream at that spot. */
function ConvertedVideo({ at, duration, poster, path, tracks }: { tracks: { label: string; lang: string; src: (from: number) => string }[]; at: (t: number) => string; duration?: number; poster: string; path: string }) {
  const [t, setT] = useState(() => leftOffAt(path));
  const [now, setNow] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const noted = useRef(0);
  const [failed, setFailed] = useState(false);
  const commit = () => {
    if (drag === null) return;
    setT(drag);
    setNow(0);
    setDrag(null);
    setFailed(false);
  };
  const pos = drag ?? t + now;
  return (
    <div className="grid max-h-full w-full max-w-5xl content-center justify-items-center gap-3">
      {failed ? (
        <p className="max-w-xs text-center text-sm text-muted-foreground">변환해서도 재생하지 못했어요. 다른 영상을 변환하고 있으면 잠시 뒤에 다시 해 주세요.</p>
      ) : (
        <video
          key={t}
          src={at(t)}
          poster={t === 0 ? poster : undefined}
          controls
          autoPlay
          playsInline
          className="max-h-[calc(100dvh-14rem)] max-w-full rounded-lg bg-black shadow-[0_30px_80px_rgba(0,0,0,0.5)]"
          onTimeUpdate={(e) => {
            setNow(e.currentTarget.currentTime);
            if (duration && Date.now() - noted.current > 4000) {
              noted.current = Date.now();
              noteWatched(path, t + e.currentTarget.currentTime, duration);
            }
          }}
          onError={() => setFailed(true)}
        >
          {/* The stream starts at 0 wherever it was cut: so do its subtitles. */}
          {tracks.map((x, i) => (
            <track key={x.label + i} kind="subtitles" src={x.src(t)} srcLang={x.lang} label={x.label} default={i === 0} />
          ))}
        </video>
      )}
      {!!duration && (
        <div className="flex w-full max-w-2xl items-center gap-3 text-xs tabular-nums text-muted-foreground">
          <span>{formatDuration(pos)}</span>
          <input
            type="range"
            aria-label="재생 위치"
            min={0}
            max={Math.floor(duration)}
            step={1}
            value={Math.min(pos, duration)}
            onChange={(e) => setDrag(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            className="flex-1 accent-[var(--primary)]"
          />
          <span>{formatDuration(duration)}</span>
        </div>
      )}
      <p className="text-center text-xs text-muted-foreground">브라우저가 바로 못 트는 형식이라 서버에서 바꿔 가며 보여 줘요. 위치는 아래 막대로 옮겨요.</p>
    </div>
  );
}

function TextView({ url }: { url: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['text', url],
    // Coming back to the window isn't opening the file again (each load is a line in the activity log).
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const res = await fetch(url, { headers: { range: 'bytes=0-524287' } });
      if (!res.ok && res.status !== 206) throw new Error('fail');
      const buf = await res.arrayBuffer();
      let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      // EUC-KR files show up full of replacement characters in UTF-8. (One at the very end is a letter cut in half.)
      if (text.slice(0, -4).includes('\uFFFD')) {
        try {
          text = new TextDecoder('euc-kr').decode(buf);
        } catch {
          // keep utf-8
        }
      }
      return {
        text,
        truncated: res.status === 206 && buf.byteLength >= 524288,
      };
    },
  });
  if (isLoading) return <Spinner />;
  if (isError || !data) return <p className="text-sm text-muted-foreground">파일을 읽지 못했어요.</p>;
  return (
    <div className="glass-strong h-full w-full max-w-4xl overflow-auto rounded-2xl p-5">
      <pre className="whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed text-text-2">{data.text}</pre>
      {data.truncated && <p className="mt-4 text-xs text-muted-foreground">앞부분 512KB 만 보여요. 전체는 내려받아서 보세요.</p>}
    </div>
  );
}

/** Give it the file's path as key: every file starts fresh. */
function Stage({ entry, src, download, edit, onEnded }: { entry: Entry; src: PreviewSource; download: boolean; onEnded: () => void; edit: { on: boolean; onDirty: (d: boolean) => void; onDone: () => void } }) {
  const [failed, setFailed] = useState(false);
  const [converted, setConverted] = useState(false);
  const media = useQuery({
    queryKey: ['info', entry.path, entry.mtime],
    queryFn: () => src.info(entry.path),
    enabled: entry.kind === 'video' && !!src.play,
    staleTime: 300_000,
  });
  const subs = useQuery({
    queryKey: ['subtitles', entry.path],
    queryFn: () => src.subtitles!(entry.path),
    enabled: entry.kind === 'video' && !!src.subtitles,
    staleTime: 60_000,
  });
  const [useThumb, setUseThumb] = useState(false);
  const noted = useRef(0);
  const [resumed, setResumed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  const cantPlay = (
    <div className="grid place-items-center gap-4 text-center">
      <FileIcon kind={entry.kind} name={entry.name} size="lg" />
      <p className="max-w-xs text-sm text-muted-foreground">
        브라우저에서 바로 열 수 없는 형식이에요.
        {download ? ' 내려받아서 보세요.' : ''}
      </p>
      {download && (
        <Button variant="primary" asChild>
          <a href={src.file(entry.path, true)}>
            <Download /> 내려받기
          </a>
        </Button>
      )}
    </div>
  );

  switch (entry.kind) {
    case 'image':
      if (failed) return cantPlay;
      return (
        <ZoomImage
          key={entry.path + useThumb}
          src={useThumb ? src.thumb(entry.path, 960) : src.file(entry.path)}
          alt={entry.name}
          // HEIC/TIFF: the browser can't decode it, so show the server-made preview.
          onError={() => (useThumb ? setFailed(true) : setUseThumb(true))}
        />
      );
    case 'video':
      if (converted && src.play && subs.isLoading) return <Spinner />;
      if (converted && src.play)
        return <ConvertedVideo tracks={(src.subtitle && subs.data?.tracks ? subs.data.tracks : []).map((x) => ({ label: x.label, lang: x.lang, src: (from) => src.subtitle!(x.path, from) }))} at={(t) => src.play!(entry.path, t)} duration={media.data?.media.duration} poster={src.thumb(entry.path, 960)} path={entry.path} />;
      if (failed) return cantPlay;
      // A moment for the subtitle list: a track added after the video starts isn't turned on by itself.
      if (subs.isLoading) return <Spinner />;
      return (
        <div className="grid max-h-full max-w-full content-center justify-items-center gap-3">
          <video
            ref={video}
            key={entry.path}
            src={src.file(entry.path)}
            // Goes on where it was left (in this browser).
            onLoadedMetadata={(e) => {
              const t = leftOffAt(entry.path);
              if (!t || t > e.currentTarget.duration - 5) return;
              e.currentTarget.currentTime = t;
              setResumed(true);
              window.setTimeout(() => setResumed(false), 8000);
            }}
            onTimeUpdate={(e) => {
              if (Date.now() - noted.current < 4000) return;
              noted.current = Date.now();
              noteWatched(entry.path, e.currentTarget.currentTime, e.currentTarget.duration);
            }}
            onEnded={(e) => noteWatched(entry.path, e.currentTarget.duration, e.currentTarget.duration)}
            poster={src.thumb(entry.path, 960)}
            controls
            autoPlay
            playsInline
            className={cn(
              'max-h-full max-w-full rounded-lg bg-black shadow-[0_30px_80px_rgba(0,0,0,0.5)]',
              src.play && mayNotPlay(media.data?.media.codec) && 'max-h-[calc(100dvh-12rem)]',
            )}
            // Not playable here: the server converts it instead.
            onError={() => (src.play ? setConverted(true) : setFailed(true))}
          >
            {/* The first subtitle shows by default; the player's menu switches or hides them. */}
            {src.subtitle &&
              subs.data?.tracks.map((t, i) => <track key={t.path} kind="subtitles" src={src.subtitle!(t.path)} srcLang={t.lang} label={t.label} default={i === 0} />)}
          </video>
          {resumed && (
            <Button
              variant="glass"
              size="sm"
              onClick={() => {
                if (video.current) video.current.currentTime = 0;
                setResumed(false);
              }}
            >
              보던 곳부터 이어서 봐요 · 처음부터 보기
            </Button>
          )}
          {src.play && mayNotPlay(media.data?.media.codec) && (
            <Button variant="glass" size="sm" onClick={() => setConverted(true)}>
              소리나 화면이 안 나오면 변환해서 보기
            </Button>
          )}
        </div>
      );
    case 'audio':
      return (
        <div className="glass-strong grid w-full max-w-md place-items-center gap-6 rounded-2xl p-8">
          <FileIcon kind="audio" name={entry.name} size="lg" className="size-24 rounded-3xl [&_svg]:size-10" />
          <div className="max-w-full truncate text-center font-semibold">{entry.name}</div>
          <audio key={entry.path} src={src.file(entry.path)} controls autoPlay className="w-full" onEnded={onEnded} onError={() => setFailed(true)} />
          {failed && <p className="text-sm text-muted-foreground">재생할 수 없는 형식이에요.</p>}
        </div>
      );
    case 'pdf':
      return <iframe key={entry.path} src={src.file(entry.path)} title={entry.name} className="h-full w-full max-w-5xl rounded-xl bg-white" />;
    case 'text':
      return edit.on ? <TextEditor path={entry.path} onDirty={edit.onDirty} onDone={edit.onDone} /> : <TextView url={src.file(entry.path)} />;
    default:
      return cantPlay;
  }
}

function InfoRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-2.5">
      <span className="mt-0.5 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-0.5 break-words text-sm text-text-2">{children}</div>
      </div>
    </div>
  );
}

function InfoPanel({ entry, src, extra }: { entry: Entry; src: PreviewSource; extra?: ReactNode }) {
  const { data } = useQuery({
    queryKey: ['info', entry.path, entry.mtime],
    queryFn: () => src.info(entry.path),
    staleTime: 300_000,
  });
  const m = data?.media;
  return (
    <div className="grid gap-1">
      <div className="mb-2">
        <div className="break-words text-[15px] font-semibold leading-snug">{entry.name}</div>
        <div className="mt-1 text-xs text-muted-foreground">{KIND_LABEL[entry.kind]}</div>
      </div>
      <div className="divide-y divide-border">
        <InfoRow icon={<HardDrive />} label="크기">
          {formatBytes(entry.size)}
        </InfoRow>
        {m?.width && (
          <InfoRow icon={<Ruler />} label="해상도">
            {m.width} × {m.height}
          </InfoRow>
        )}
        {m?.duration !== undefined && (
          <InfoRow icon={<Clock3 />} label="길이">
            {formatDuration(m.duration)}
            {m.codec && <span className="text-muted-foreground"> · {m.codec}</span>}
          </InfoRow>
        )}
        <InfoRow icon={<CalendarDays />} label={m?.takenAt ? '찍은 날' : '수정한 날'}>
          {formatDate(m?.takenAt ?? entry.mtime, true)}
        </InfoRow>
        {m?.camera && (
          <InfoRow icon={<Camera />} label="카메라">
            {m.camera}
            {m.lens && <div className="text-muted-foreground">{m.lens}</div>}
          </InfoRow>
        )}
        {m?.exposure && (
          <InfoRow icon={<Aperture />} label="촬영 설정">
            {m.exposure}
          </InfoRow>
        )}
        {m?.gps && (
          <InfoRow icon={<MapPin />} label="위치">
            <a
              className="text-link hover:underline"
              href={`https://www.openstreetmap.org/?mlat=${m.gps.lat}&mlon=${m.gps.lon}#map=15/${m.gps.lat}/${m.gps.lon}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              {m.gps.lat.toFixed(5)}, {m.gps.lon.toFixed(5)}
            </a>
          </InfoRow>
        )}
      </div>
      {extra}
    </div>
  );
}

export function Preview({
  items,
  index,
  onIndex,
  onClose,
  src,
  extra,
  canDownload,
  canEdit,
  editNow = false,
}: {
  items: Entry[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  src: PreviewSource;
  /** Extra controls under the info (e.g. share link for admins). */
  extra?: (entry: Entry) => ReactNode;
  /** Whether the download button shows (permissions); default yes. */
  canDownload?: (entry: Entry) => boolean;
  /** Text files that may be changed here; editNow opens the first one that way (a file just made). */
  canEdit?: (entry: Entry) => boolean;
  editNow?: boolean;
}) {
  const mayDownload = (e: Entry) => canDownload?.(e) ?? true;
  const entry = items[index];
  const [showInfo, setShowInfo] = useState(() => window.innerWidth >= 1100);
  const strip = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<string | null>(() => (editNow && entry ? entry.path : null));
  const dirty = useRef(false);
  const onDirty = useCallback((d: boolean) => void (dirty.current = d), []);
  /** Anything that leaves the text being written asks first. */
  const leave = (go: () => void) => {
    if (dirty.current && !window.confirm('저장하지 않은 글이 있어요. 그냥 나갈까요?')) return;
    dirty.current = false;
    setEditing(null);
    go();
  };
  // The phone's back button closes the viewer instead of leaving the folder: opening it is a step in the history.
  const latest = useRef({ leave, onClose });
  latest.current = { leave, onClose };
  useEffect(() => {
    const mark = Math.random();
    const push = () => window.history.pushState({ ...window.history.state, viewer: mark }, '');
    const first = window.setTimeout(push);
    const onPop = () => {
      if (window.history.state?.viewer === mark) return;
      let left = false;
      latest.current.leave(() => ((left = true), latest.current.onClose()));
      if (!left) push(); // stayed because of unsaved text
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener('popstate', onPop);
      // Closed another way (the file is gone): take the step back out.
      if (window.history.state?.viewer === mark) window.history.back();
    };
  }, []);
  const close = () => (window.history.state?.viewer ? window.history.back() : leave(onClose));
  const goTo = (i: number) => leave(() => onIndex(i));
  const prev = () => index > 0 && goTo(index - 1);
  const next = () => index < items.length - 1 && goTo(index + 1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea')) return;
      if (e.key === 'Escape') close();
      // In a player the arrows move through the video or sound, not to the next file.
      else if (e.key.startsWith('Arrow') && (e.target as HTMLElement)?.closest('video, audio')) return;
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
      else if (e.key.toLowerCase() === 'i') setShowInfo((s) => !s);
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  });

  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: 'smooth',
    });
  }, [index]);

  if (!entry) return null;
  const visual = entry.kind === 'image' || entry.kind === 'video';

  // Straight on the page: inside the content area it would lie under the sky and the search bar.
  return createPortal(
    <div className="anim-fade force-dark fixed inset-0 z-50 flex bg-[#0b0b10]" role="dialog" aria-modal="true" aria-label={entry.name}>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-2 px-3 sm:px-5">
          <Button variant="ghost" size="icon" onClick={close}>
            <X />
            <span className="sr-only">닫기</span>
          </Button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{entry.name}</div>
            <div className="tabular text-xs text-muted-foreground">
              {index + 1} / {items.length}
            </div>
          </div>
          <Button variant="ghost" size="icon" className={cn(showInfo && 'bg-hover text-foreground')} onClick={() => setShowInfo((s) => !s)}>
            <Info />
            <span className="sr-only">정보</span>
          </Button>
          {canEdit?.(entry) && editing !== entry.path && (
            <Button variant="glass" onClick={() => setEditing(entry.path)}>
              <Pencil /> <span className="hidden sm:inline">고치기</span>
            </Button>
          )}
          {mayDownload(entry) && (
            <Button variant="glass" asChild>
              <a href={src.file(entry.path, true)}>
                <Download /> <span className="hidden sm:inline">내려받기</span>
              </a>
            </Button>
          )}
        </header>

        <div
          className="relative flex min-h-0 flex-1 items-center justify-center px-3 pb-3 sm:px-20"
          onTouchStart={(e) => {
            const t = e.target as HTMLElement;
            const player = t.closest('video, audio')?.getBoundingClientRect();
            // Two fingers, a slider, or the bottom of a player (its own seek bar): not a swipe to the next file.
            const own = e.touches.length > 1 || !!t.closest('input') || (!!player && e.touches[0].clientY > player.bottom - Math.max(70, player.height * 0.25));
            // (A second finger takes back what the first one started.)
            touch.current = own ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
          }}
          onTouchEnd={(e) => {
            const t = touch.current;
            touch.current = null;
            if (!t || entry.kind === 'pdf' || entry.kind === 'text') return;
            const dx = e.changedTouches[0].clientX - t.x;
            const dy = e.changedTouches[0].clientY - t.y;
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? next : prev)();
          }}
          onClick={(e) => e.target === e.currentTarget && close()}
        >
          <Stage key={entry.path} entry={entry} src={src} download={mayDownload(entry)}
            // The next song of the folder.
            onEnded={() => {
              const i = items.findIndex((x, n) => n > index && x.kind === 'audio');
              if (i >= 0) goTo(i);
            }}
            edit={{ on: editing === entry.path, onDirty, onDone: () => leave(() => {}) }} />
          {index > 0 && (
            <button
              onClick={prev}
              className="floating absolute left-4 top-1/2 hidden size-12 -translate-y-1/2 place-items-center rounded-full text-text-2 hover:text-foreground sm:grid"
            >
              <ChevronLeft className="size-6" />
              <span className="sr-only">이전</span>
            </button>
          )}
          {index < items.length - 1 && (
            <button
              onClick={next}
              className="floating absolute right-4 top-1/2 hidden size-12 -translate-y-1/2 place-items-center rounded-full text-text-2 hover:text-foreground sm:grid"
            >
              <ChevronRight className="size-6" />
              <span className="sr-only">다음</span>
            </button>
          )}
        </div>

        {items.length > 1 && visual && (
          <div ref={strip} className="flex h-[76px] shrink-0 gap-2 overflow-x-auto px-4 pb-4 [scrollbar-width:none]">
            {items.map((it, i) => (
              <button
                key={it.path}
                data-i={i}
                onClick={() => goTo(i)}
                className={cn(
                  'size-14 shrink-0 overflow-hidden rounded-lg opacity-50 outline-none ring-offset-2 ring-offset-black transition-opacity hover:opacity-90',
                  i === index && 'opacity-100 ring-2 ring-primary',
                )}
              >
                {it.kind === 'image' || it.kind === 'video' ? (
                  <img src={src.thumb(it.path, 240)} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                  <FileIcon kind={it.kind} name={it.name} className="size-full rounded-none" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {showInfo && (
        <aside className="glass-strong fixed inset-x-0 bottom-0 z-10 max-h-[60dvh] overflow-y-auto rounded-t-3xl border-x-0 border-b-0 p-5 lg:static lg:max-h-none lg:w-[340px] lg:rounded-none lg:border-y-0 lg:border-r-0">
          <div className="mb-3 flex justify-end lg:hidden">
            <button className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-hover" onClick={() => setShowInfo(false)}>
              <X className="size-[18px]" />
              <span className="sr-only">정보 닫기</span>
            </button>
          </div>
          <InfoPanel entry={entry} src={src} extra={extra?.(entry)} />
        </aside>
      )}
    </div>,
    document.body,
  );
}
