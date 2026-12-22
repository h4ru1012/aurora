import { Check, ChevronDown, ChevronUp, RotateCw, X, AlertCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { uploads, useUploads, type UploadItem } from '@/lib/upload';
import { cn, formatBytes } from '@/lib/utils';
import { FileIcon } from './FileIcon';
import { Progress } from './ui/misc';
import { kindFromName } from '@/lib/kind';

/** Bytes per second, smoothed over the last few seconds. */
function useSpeed(items: UploadItem[]) {
  const samples = useRef<{ t: number; sent: number }[]>([]);
  const sent = items.reduce((n, i) => n + (i.status === 'uploading' || i.status === 'done' ? i.sent : 0), 0);
  const active = items.some((i) => i.status === 'uploading');
  const now = Date.now();
  if (!active) samples.current = [];
  else {
    samples.current.push({ t: now, sent });
    while (samples.current.length > 2 && now - samples.current[0].t > 5000) samples.current.shift();
  }
  const first = samples.current[0];
  if (!first || now - first.t < 800) return 0;
  return Math.max(0, (sent - first.sent) / ((now - first.t) / 1000));
}

export function UploadPanel() {
  const items = useUploads();
  const [open, setOpen] = useState(true);
  const speed = useSpeed(items);
  const active = items.filter((i) => i.status === 'uploading' || i.status === 'queued');
  const failed = items.filter((i) => i.status === 'error');
  const doneCount = items.filter((i) => i.status === 'done').length;

  // Re-open when new files are added.
  const prevLen = useRef(items.length);
  useEffect(() => {
    if (items.length > prevLen.current) setOpen(true);
    prevLen.current = items.length;
  }, [items.length]);

  if (!items.length) return null;
  // Finished ones of the same batch count too, or the bar would jump back with each file that is done.
  const batch = active[0]?.batch;
  const together = items.filter((i) => i.batch === batch && (i.status === 'queued' || i.status === 'uploading' || i.status === 'done'));
  const total = together.reduce((n, i) => n + i.size, 0);
  const sent = together.reduce((n, i) => n + i.sent, 0);
  const pct = total ? (sent / total) * 100 : 100;
  const remaining = speed > 0 ? (total - sent) / speed : 0;

  const title = active.length
    ? `${active.length}개 올리는 중`
    : failed.length
      ? `${failed.length}개 실패`
      : `${doneCount}개 다 올렸어요.`;

  return (
    <section className="anim-rise floating fixed bottom-[calc(max(12px,env(safe-area-inset-bottom))+76px)] right-3 z-40 w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-2xl lg:bottom-5 lg:right-5">
      <header className="flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-semibold">
            {!active.length && !failed.length && <Check className="size-4 text-ok" />}
            {!active.length && !!failed.length && <AlertCircle className="size-4 text-danger-soft" />}
            {title}
          </div>
          {!!active.length && (
            <div className="tabular mt-0.5 text-xs text-muted-foreground">
              {formatBytes(sent)} / {formatBytes(total)}
              {speed > 0 && ` · ${formatBytes(speed)}/s`}
              {remaining > 1 && ` · ${remaining > 90 ? `${Math.ceil(remaining / 60)}분` : `${Math.ceil(remaining)}초`} 남음`}
            </div>
          )}
        </div>
        <button className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-foreground" onClick={() => setOpen((o) => !o)}>
          {open ? <ChevronDown className="size-[18px]" /> : <ChevronUp className="size-[18px]" />}
          <span className="sr-only">{open ? '접기' : '펼치기'}</span>
        </button>
        {!active.length && (
          <button className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-foreground" onClick={() => uploads.clearAll()}>
            <X className="size-[18px]" />
            <span className="sr-only">닫기</span>
          </button>
        )}
      </header>
      {!!active.length && <Progress value={pct} className="h-1 rounded-none" />}
      {open && (
        <ul className="max-h-[min(320px,45dvh)] overflow-y-auto border-t border-border py-1.5">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-3 px-4 py-2">
              <FileIcon kind={kindFromName(i.name)} name={i.name} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium" title={[...i.sub, i.name].join('/')}>
                  {i.name}
                </div>
                {i.status === 'uploading' || i.status === 'queued' ? (
                  <div className="mt-1.5 flex items-center gap-2">
                    <Progress value={i.size ? (i.sent / i.size) * 100 : 0} className="h-1" />
                    <span className="tabular w-9 shrink-0 text-right text-[11px] text-muted-foreground">
                      {i.status === 'queued' ? '대기' : `${Math.floor(i.size ? (i.sent / i.size) * 100 : 0)}%`}
                    </span>
                  </div>
                ) : (
                  <div className={cn('mt-0.5 truncate text-[11px]', i.status === 'error' ? 'text-danger-soft' : 'text-muted-foreground')}>
                    {i.status === 'done' ? formatBytes(i.size) : i.status === 'canceled' ? '취소했어요.' : i.error}
                  </div>
                )}
              </div>
              {(i.status === 'uploading' || i.status === 'queued') && (
                <button className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground" onClick={() => uploads.cancel(i.key)}>
                  <X className="size-4" />
                  <span className="sr-only">취소</span>
                </button>
              )}
              {(i.status === 'error' || i.status === 'canceled') && (
                <button className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground" onClick={() => uploads.retry(i.key)}>
                  <RotateCw className="size-4" />
                  <span className="sr-only">다시 시도</span>
                </button>
              )}
              {i.status === 'done' && <Check className="size-4 text-ok" />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
