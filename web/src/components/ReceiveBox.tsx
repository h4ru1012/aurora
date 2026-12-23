// 받기 링크: a visitor sends files into someone's folder, piece by piece (each request under Cloudflare's 100 MB),
// three pieces side by side. They only ever see what they sent from this page.
import { CheckCircle2, CloudUpload, RotateCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileIcon } from './FileIcon';
import { Button } from './ui/button';
import { Input, Label } from './ui/input';
import { EmptyState, Progress } from './ui/misc';
import { api, ApiError } from '@/lib/api';
import { isJunk, kindFromName } from '@/lib/kind';
import { filesFromDrop } from '@/lib/upload';
import { cn, formatBytes } from '@/lib/utils';

interface Sending {
  key: string;
  file: File;
  /** The folders it was in, when a whole folder was dropped. */
  sub: string[];
  sent: number;
  state: 'wait' | 'send' | 'done' | 'error';
  error?: string;
}

class Refused extends Error {
  final: boolean;
  constructor(message: string, final: boolean) {
    super(message);
    this.final = final;
  }
}

/** Sends one piece; resolves with what the server says (complete when the file has fully arrived). */
function putPiece(url: string, blob: Blob, onProgress: (n: number) => void): Promise<{ complete: boolean }> {
  return new Promise((ok, no) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let body: { complete?: boolean; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // not JSON
      }
      if (xhr.status >= 200 && xhr.status < 300) ok({ complete: !!body.complete });
      // Trying again helps when the line or the server had trouble, not when the answer is no.
      else no(new Refused(body.error ?? `보내지 못했어요 (${xhr.status}).`, [403, 404, 413, 507].includes(xhr.status)));
    };
    xhr.onerror = () => no(new Error('연결이 끊겼어요.'));
    xhr.send(blob);
  });
}

export function ReceiveBox({ id, name, full, filesLeft, bytesLeft }: { id: string; name: string; full: boolean; filesLeft: number | null; bytesLeft: number | null }) {
  const [from, setFrom] = useState('');
  const [items, setItems] = useState<Sending[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const queue = useRef<Sending[]>([]);

  const update = (key: string, patch: Partial<Sending>) => setItems((list) => list.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function sendOne(it: Sending) {
    update(it.key, { state: 'send' });
    try {
      const base = `/api/r/${id}/uploads`;
      const start = await api.post<{ id: string; chunkSize: number; complete: boolean }>(base, {
        name: it.file.name,
        size: it.file.size,
        mtime: it.file.lastModified,
        from: from.trim() || undefined,
        sub: it.sub.length ? it.sub : undefined,
      });
      if (!start.complete) {
        const n = Math.max(1, Math.ceil(it.file.size / start.chunkSize));
        const loaded = new Map<number, number>();
        const report = () => update(it.key, { sent: [...loaded.values()].reduce((a, b) => a + b, 0) });
        let next = 0;
        const worker = async () => {
          while (next < n) {
            const i = next++;
            const from = i * start.chunkSize;
            const blob = it.file.slice(from, Math.min(it.file.size, from + start.chunkSize));
            for (let attempt = 0; ; attempt++) {
              try {
                await putPiece(`${base}/${start.id}?offset=${from}`, blob, (b) => (loaded.set(i, b), report()));
                loaded.set(i, blob.size);
                report();
                break;
              } catch (err) {
                if (attempt >= 5 || (err instanceof Refused && err.final)) throw err;
                await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
              }
            }
          }
        };
        await Promise.all([worker(), worker(), worker()]);
      }
      update(it.key, { state: 'done', sent: it.file.size });
    } catch (err) {
      update(it.key, { state: 'error', error: err instanceof ApiError || err instanceof Error ? err.message : '보내지 못했어요.' });
    }
  }

  async function run() {
    if (busy.current) return;
    busy.current = true;
    while (queue.current.length) await sendOne(queue.current.shift()!);
    busy.current = false;
  }

  const add = (files: { file: File; sub: string[] }[]) => {
    const list = files.filter(({ file }) => !isJunk(file.name)).map(({ file, sub }) => ({ key: `${Date.now()}-${Math.random()}`, file, sub, sent: 0, state: 'wait' as const }));
    if (!list.length) return;
    setItems((old) => [...old, ...list]);
    queue.current.push(...list);
    void run();
  };

  const sending = items.some((x) => x.state === 'send' || x.state === 'wait');
  useEffect(() => {
    if (!sending) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [sending]);
  const again = (list: Sending[]) => {
    for (const x of list) update(x.key, { state: 'wait', sent: 0, error: undefined });
    queue.current.push(...list);
    void run();
  };
  const failed = items.filter((x) => x.state === 'error');
  const left = [filesLeft !== null && `${filesLeft}개`, bytesLeft !== null && formatBytes(bytesLeft)].filter(Boolean).join(', ');
  const done = items.filter((x) => x.state === 'done').length;

  if (full && !items.length)
    return (
      <div className="rounded-xl border border-dashed border-border-strong">
        <EmptyState icon={<CheckCircle2 />} title="받을 수 있는 양이 다 찼어요.">
          링크를 보낸 사람에게 알려 주세요.
        </EmptyState>
      </div>
    );
  return (
    <div className="grid gap-5">
      <section>
        <h1 className="truncate text-[22px] font-bold tracking-tight">{name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">이 폴더로 파일을 보낼 수 있어요. 폴더 안에 있는 다른 파일은 보이지 않아요.{left && ` ${left}까지 더 받을 수 있어요.`}</p>
      </section>
      <div className="grid max-w-sm gap-2">
        <Label htmlFor="receive-from">보내는 사람 (선택)</Label>
        <Input id="receive-from" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="이름을 적으면 그 이름의 폴더에 모여요" maxLength={40} disabled={sending} className="h-11" />
      </div>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setOver(false);
          const { files, skipped } = await filesFromDrop(e.dataTransfer);
          if (skipped) toast.error(`${skipped}개는 읽지 못해서 뺐어요.`);
          else if (!files.length) toast.error('보낼 파일이 없어요.');
          add(files);
        }}
        className={cn(
          'grid min-h-44 place-items-center rounded-2xl border-2 border-dashed border-border-strong px-6 py-8 text-center transition-colors hover:bg-hover',
          over && 'border-primary bg-selected',
        )}
      >
        <span className="grid justify-items-center gap-2">
          <CloudUpload className="size-8 text-link" />
          <span className="font-semibold">파일을 여기로 끌어 놓거나 눌러서 고르세요</span>
          <span className="text-xs text-muted-foreground">여러 개나 폴더째로 끌어 놓아도 돼요.</span>
        </span>
      </button>
      <input ref={input} type="file" multiple hidden onChange={(e) => (e.target.files && add([...e.target.files].map((file) => ({ file, sub: [] }))), (e.target.value = ''))} />
      {!!items.length && (
        <section className="grid gap-2">
          <h2 className="flex items-center gap-3 text-sm font-semibold">
            보낸 파일 {done}/{items.length}
            {!!failed.length && (
              <Button variant="glass" size="sm" onClick={() => again(failed)}>
                <RotateCw /> 실패한 {failed.length}개 다시 보내기
              </Button>
            )}
          </h2>
          <ul className="divide-y divide-border/70 rounded-xl border border-border">
            {items.map((x) => (
              <li key={x.key} className="flex items-center gap-3 px-4 py-2.5">
                <FileIcon kind={kindFromName(x.file.name)} name={x.file.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{[...x.sub, x.file.name].join('/')}</div>
                  {x.state === 'send' ? (
                    <Progress value={x.file.size ? (x.sent / x.file.size) * 100 : 100} className="mt-1.5 h-1.5" />
                  ) : (
                    <div className={cn('text-xs', x.state === 'error' ? 'text-danger-soft' : 'text-muted-foreground')}>
                      {x.state === 'error' ? x.error : x.state === 'done' ? `${formatBytes(x.file.size)} · 보냈어요` : `${formatBytes(x.file.size)} · 기다리는 중`}
                    </div>
                  )}
                </div>
                {x.state === 'done' ? (
                  <CheckCircle2 className="size-5 shrink-0 text-ok" />
                ) : x.state === 'error' ? (
                  <Button variant="ghost" size="icon-sm" onClick={() => again([x])}>
                    <RotateCw className="text-danger-soft" />
                    <span className="sr-only">다시 보내기</span>
                  </Button>
                ) : x.state === 'wait' ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => {
                      queue.current = queue.current.filter((q) => q.key !== x.key);
                      setItems((l) => l.filter((q) => q.key !== x.key));
                    }}
                  >
                    <X />
                    <span className="sr-only">빼기</span>
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
