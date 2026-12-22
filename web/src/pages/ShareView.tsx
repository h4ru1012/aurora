import { useQuery } from '@tanstack/react-query';
import { useRefreshMark } from '@/lib/refresh';
import { ChevronRight, Download, FolderOpen, Lock, Link2Off } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { FileIcon, Logo } from '@/components/FileIcon';
import { errorMessage } from '@/components/dialogs';
import { Preview, type PreviewSource } from '@/components/Preview';
import { ReceiveBox } from '@/components/ReceiveBox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, Spinner } from '@/components/ui/misc';
import { api, ApiError, urls, type Entry, type MediaInfo } from '@/lib/api';
import { PREVIEWABLE } from '@/lib/kind';
import { queryClient, usePageTitle } from '@/lib/query';
import { formatBytes, formatDate } from '@/lib/utils';

interface ShareInfo {
  id: string;
  /** null while the link is locked (the name shows only after the password). */
  name: string | null;
  isDir: boolean;
  expiresAt: number | null;
  siteName: string;
  locked: boolean;
  entry?: Entry;
  /** 받기 링크: only a box to send files in. */
  receive?: boolean;
  full?: boolean;
  filesLeft?: number | null;
  bytesLeft?: number | null;
}

function Unlock({ id, onDone }: { id: string; onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mx-auto mt-10 grid w-full max-w-[380px] gap-4 rounded-2xl border border-border bg-background p-6 shadow-float"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(undefined);
        try {
          await api.post(`/api/s/${id}/unlock`, { password: pw });
          onDone();
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid justify-items-center gap-2 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-warn/15 text-warn-soft">
          <Lock className="size-5" />
        </span>
        <div className="font-semibold">비밀번호가 걸린 링크예요.</div>
      </div>
      <Input type="password" placeholder="비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
      {error && <p className="text-[13px] text-danger-soft">{error}</p>}
      <Button type="submit" variant="primary" size="lg" disabled={busy || !pw}>
        열기
      </Button>
    </form>
  );
}

export function ShareViewPage() {
  const { id = '' } = useParams();
  // The open folder is in the address, so the back button goes up a folder instead of leaving the page.
  const [params, setParams] = useSearchParams();
  const sub = params.get('path') ?? '';
  const setSub = (p: string) => setParams(p ? { path: p } : {});
  /** The open file's path (a shared file itself is ''). */
  const [preview, setPreview] = useState<string | null>(null);
  const isRefresh = useRefreshMark(id);
  const info = useQuery({ queryKey: ['share', id], queryFn: () => api.get<ShareInfo>(`/api/s/${id}${isRefresh() ? '?refresh=1' : ''}`), retry: false });
  const s = info.data;
  usePageTitle(s?.name ?? undefined);
  const list = useQuery({
    queryKey: ['share-list', id, sub],
    queryFn: () => api.get<{ entries: Entry[] }>(`/api/s/${id}/list?path=${encodeURIComponent(sub)}`),
    enabled: !!s && !s.locked && s.isDir && !s.receive,
    // Files added to a shared folder show up for visitors too.
    refetchInterval: 60_000,
  });

  const src: PreviewSource = useMemo(
    () => ({
      file: (rel, dl) => urls.shareFile(id, rel, dl),
      thumb: (rel, size) => urls.shareThumb(id, rel, size),
      info: (rel) => api.get<{ media: MediaInfo }>(`/api/s/${id}/info?path=${encodeURIComponent(rel)}`),
      subtitles: (rel) => api.get(`/api/s/${id}/subtitles?path=${encodeURIComponent(rel)}`),
      subtitle: (rel, from = 0) => `/api/s/${id}/subtitle?path=${encodeURIComponent(rel)}${from ? `&from=${Math.round(from)}` : ''}`,
      play: (rel, t) => `/api/s/${id}/play?path=${encodeURIComponent(rel)}&t=${Math.round(t)}`,
    }),
    [id],
  );

  // A file share: the entry's path is "" inside the share.
  const entries = s?.isDir ? (list.data?.entries ?? []) : s?.entry ? [{ ...s.entry, path: '' }] : [];
  const sorted = [...entries].sort((a, b) => ((a.kind === 'folder') !== (b.kind === 'folder') ? (a.kind === 'folder' ? -1 : 1) : a.name.localeCompare(b.name, 'ko', { numeric: true })));
  const previewable = sorted.filter((e) => PREVIEWABLE.includes(e.kind));
  const previewAt = preview === null ? -1 : previewable.findIndex((e) => e.path === preview);
  useEffect(() => {
    if (preview !== null && previewAt < 0) setPreview(null); // gone from the folder meanwhile
  }, [preview, previewAt]);
  const crumbs = sub ? sub.split('/') : [];

  const open = (e: Entry) => {
    if (e.kind === 'folder') setSub(e.path);
    else {
      if (previewable.some((p) => p.path === e.path)) setPreview(e.path);
      else window.location.href = src.file(e.path, true);
    }
  };

  let body: React.ReactNode;
  if (info.isLoading) body = <div className="grid h-60 place-items-center"><Spinner /></div>;
  else if (info.error || !s)
    body = (
      <div className="rounded-xl border border-dashed border-border-strong">
        <EmptyState icon={<Link2Off />} title={info.error instanceof ApiError ? info.error.message : '링크를 열 수 없어요.'}>
          링크를 보낸 사람에게 다시 받아 보세요.
        </EmptyState>
      </div>
    );
  else if (s.locked) body = <Unlock id={id} onDone={() => void queryClient.invalidateQueries({ queryKey: ['share', id] })} />;
  else if (s.receive) body = <ReceiveBox id={id} name={s.name ?? ''} full={!!s.full} filesLeft={s.filesLeft ?? null} bytesLeft={s.bytesLeft ?? null} />;
  else
    body = (
      <>
        <section className="mb-5 flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            {s.isDir && sub && (
              <nav className="flex flex-wrap items-center gap-1 text-[13px] text-muted-foreground">
                <button className="rounded-md px-1 hover:bg-hover hover:text-foreground" onClick={() => setSub('')}>
                  {s.name}
                </button>
                {crumbs.map((c, i) => (
                  <span key={i} className="flex items-center gap-1">
                    <ChevronRight className="size-3.5" />
                    <button className="max-w-[160px] truncate rounded-md px-1 hover:bg-hover hover:text-foreground" onClick={() => setSub(crumbs.slice(0, i + 1).join('/'))}>
                      {c}
                    </button>
                  </span>
                ))}
              </nav>
            )}
            <h1 className="mt-1 truncate text-[22px] font-bold tracking-tight">{sub ? crumbs[crumbs.length - 1] : s.name}</h1>
            <p className="mt-1 text-xs text-muted-foreground">{s.expiresAt ? `${formatDate(s.expiresAt)}까지 열려 있어요.` : '공유된 링크'}</p>
          </div>
          <Button variant="primary" asChild>
            <a href={s.isDir ? `/api/s/${id}/zip` : src.file('', true)}>
              <Download /> {s.isDir ? '전체 zip 으로 받기' : '내려받기'}
            </a>
          </Button>
        </section>
        {s.isDir && list.isLoading ? (
          <div className="grid h-40 place-items-center"><Spinner /></div>
        ) : !sorted.length ? (
          <div className="rounded-xl border border-dashed border-border-strong">
            <EmptyState icon={<FolderOpen />} title="빈 폴더예요." />
          </div>
        ) : (
          <ul className="divide-y divide-border/70">
            {sorted.map((e) => (
              <li key={e.path || e.name} className="flex min-h-[60px] cursor-pointer items-center gap-3 px-4 py-2 hover:bg-hover" onClick={() => open(e)}>
                <FileIcon kind={e.kind} name={e.name} thumb={e.kind === 'image' || e.kind === 'video' ? src.thumb(e.path, 240) : null} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{e.name}</div>
                  <div className="text-xs text-muted-foreground">{e.kind === 'folder' ? `${e.count ?? 0}개 항목` : formatBytes(e.size)}</div>
                </div>
                {e.kind !== 'folder' && (
                  <Button variant="ghost" size="icon-sm" asChild onClick={(ev) => ev.stopPropagation()}>
                    <a href={src.file(e.path, true)}>
                      <Download />
                      <span className="sr-only">내려받기</span>
                    </a>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </>
    );

  return (
    <div className="min-h-dvh">
      <header className="force-dark flex h-14 items-center bg-sidebar px-4 text-foreground sm:px-6">
        <Logo name={s?.siteName ?? 'Aurora'} className="[&>span:first-child]:size-8 [&>span:first-child]:rounded-[9px] [&>span:last-child]:text-[16px]" />
      </header>
      <main className="mx-auto w-full max-w-[960px] px-4 pb-16 pt-4 sm:px-6">{body}</main>
      {previewAt >= 0 && <Preview items={previewable} index={previewAt} onIndex={(i) => setPreview(previewable[i].path)} onClose={() => setPreview(null)} src={src} />}
    </div>
  );
}
