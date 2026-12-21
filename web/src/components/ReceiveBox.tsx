// 받기 링크: a visitor sends files into someone's folder, piece by piece (each request under Cloudflare's 100 MB),
// three pieces side by side. They only ever see what they sent from this page.
import { CheckCircle2, CloudUpload, X, XCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { FileIcon } from './FileIcon';
import { Button } from './ui/button';
import { Input, Label } from './ui/input';
import { Progress } from './ui/misc';
import { api, ApiError } from '@/lib/api';
import { kindFromName } from '@/lib/kind';
import { cn, formatBytes } from '@/lib/utils';

interface Sending {
  key: string;
  file: File;
  sent: number;
  state: 'wait' | 'send' | 'done' | 'error';
  error?: string;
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
      else no(new Error(body.error ?? `보내지 못했어요 (${xhr.status}).`));
    };
    xhr.onerror = () => no(new Error('연결이 끊겼어요.'));
    xhr.send(blob);
  });
}

export function ReceiveBox({ id, name }: { id: string; name: string }) {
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
                if (attempt >= 3) throw err;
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

  const add = (files: FileList | File[]) => {
    const list = [...files].map((file) => ({ key: `${Date.now()}-${Math.random()}`, file, sent: 0, state: 'wait' as const }));
    if (!list.length) return;
    setItems((old) => [...old, ...list]);
    queue.current.push(...list);
    void run();
  };

  const sending = items.some((x) => x.state === 'send' || x.state === 'wait');
  const done = items.filter((x) => x.state === 'done').length;

  return (
    <div className="grid gap-5">
      <section>
        <h1 className="truncate text-[22px] font-bold tracking-tight">{name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">이 폴더로 파일을 보낼 수 있어요. 폴더 안에 있는 다른 파일은 보이지 않아요.</p>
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
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
        className={cn(
          'grid min-h-44 place-items-center rounded-2xl border-2 border-dashed border-border-strong px-6 py-8 text-center transition-colors hover:bg-hover',
          over && 'border-primary bg-selected',
        )}
      >
        <span className="grid justify-items-center gap-2">
          <CloudUpload className="size-8 text-link" />
          <span className="font-semibold">파일을 여기로 끌어 놓거나 눌러서 고르세요</span>
          <span className="text-xs text-muted-foreground">여러 개를 한꺼번에 보내도 돼요.</span>
        </span>
      </button>
      <input ref={input} type="file" multiple hidden onChange={(e) => (e.target.files && add(e.target.files), (e.target.value = ''))} />
      {!!items.length && (
        <section className="grid gap-2">
          <h2 className="text-sm font-semibold">
            보낸 파일 {done}/{items.length}
          </h2>
          <ul className="divide-y divide-border/70 rounded-xl border border-border">
            {items.map((x) => (
              <li key={x.key} className="flex items-center gap-3 px-4 py-2.5">
                <FileIcon kind={kindFromName(x.file.name)} name={x.file.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{x.file.name}</div>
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
                  <XCircle className="size-5 shrink-0 text-danger-soft" />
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
