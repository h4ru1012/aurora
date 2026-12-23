import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { CloudOff, Images, Play } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Preview } from '@/components/Preview';
import { errorMessage, SharePanel } from '@/components/dialogs';
import { EmptyState, Skeleton, Spinner } from '@/components/ui/misc';
import { api, urls, type Entry } from '@/lib/api';
import { imgLoaded } from '@/lib/motion';
import { capsAt } from '@/lib/perms';
import { usePageTitle, useUser } from '@/lib/query';
import { cn } from '@/lib/utils';
import { fsPreviewSource } from '@/pages/Files';

interface Photo {
  name: string;
  path: string;
  size: number;
  mtime: number;
  taken: number;
  kind: 'image' | 'video';
}
interface Page {
  photos: Photo[];
  more: boolean;
  indexing: boolean;
}

const dayText = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
const yearText = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
const KINDS = [
  ['', '모두'],
  ['image', '사진'],
  ['video', '영상'],
] as const;

/** 갤러리: every photo and video I can open, by the day it was taken. */
export function PhotosPage() {
  usePageTitle('갤러리');
  const user = useUser();
  const [kind, setKind] = useState('');
  const [month, setMonth] = useState('');
  const months = useQuery({ queryKey: ['photos', 'months'], queryFn: () => api.get<{ months: { month: string; count: number }[] }>('/api/photos/months') });
  // The last moment of the chosen month.
  const until = month ? new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 1).getTime() : 0;
  const list = useInfiniteQuery({
    queryKey: ['photos', kind, until],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams();
      if (pageParam) p.set('before', pageParam);
      else if (until) p.set('until', String(until));
      if (kind) p.set('kind', kind);
      return api.get<Page>(`/api/photos?${p}`);
    },
    getNextPageParam: (l) => (l.more ? `${l.photos[l.photos.length - 1].taken}|${l.photos[l.photos.length - 1].path}` : undefined),
    // While the server is still reading the files, more turn up and dates get better.
    refetchInterval: (q) => (q.state.data?.pages[0]?.indexing ? 5000 : false),
  });
  const indexing = !!list.data?.pages[0]?.indexing;
  const refetchMonths = months.refetch;
  useEffect(() => void (indexing || refetchMonths()), [indexing, refetchMonths]);

  const photos = useMemo(() => {
    const seen = new Set<string>();
    return (list.data?.pages ?? []).flatMap((p) => p.photos).filter((p) => !seen.has(p.path) && seen.add(p.path));
  }, [list.data]);
  const days: { key: string; at: number; photos: Photo[] }[] = [];
  for (const p of photos) {
    const key = new Date(p.taken).toDateString();
    if (days[days.length - 1]?.key !== key) days.push({ key, at: p.taken, photos: [] });
    days[days.length - 1].photos.push(p);
  }
  const [preview, setPreview] = useState<string | null>(null);
  const at = preview === null ? -1 : photos.findIndex((p) => p.path === preview);

  // More as the end comes near (also while leafing through in the viewer).
  const end = useRef<HTMLDivElement>(null);
  const next = list.fetchNextPage;
  const can = list.hasNextPage && !list.isFetching;
  useEffect(() => {
    if (!can || !end.current) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && void next(), { rootMargin: '1200px' });
    io.observe(end.current);
    return () => io.disconnect();
  }, [can, next, photos.length]);
  useEffect(() => {
    if (can && at >= 0 && at > photos.length - 10) void next();
  }, [can, at, photos.length, next]);

  const year = new Date().getFullYear();
  const select = 'h-10 appearance-none rounded-xl border border-border bg-tint/[0.03] px-3.5 text-[13px] text-text-2 outline-none focus-visible:border-primary/60';
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8">
      <section className="mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-muted-foreground">찍은 날짜별로 모아 봐요{indexing ? ' · 새 사진을 읽는 중…' : ''}</p>
          <h1 className="mt-0.5 text-[22px] font-bold tracking-tight sm:text-[24px]">갤러리</h1>
        </div>
        <div className="flex rounded-xl border border-border bg-tint/[0.03] p-1">
          {KINDS.map(([v, label]) => (
            <button key={v} onClick={() => setKind(v)} className={cn('h-8 rounded-lg px-3 text-[13px] font-semibold text-muted-foreground hover:text-foreground', kind === v && 'bg-tint/[0.08] text-foreground')}>
              {label}
            </button>
          ))}
        </div>
        {!!months.data?.months.length && (
          <select value={month} onChange={(e) => (setMonth(e.target.value), window.scrollTo({ top: 0 }))} aria-label="달로 가기" className={select}>
            <option value="">최근부터</option>
            {months.data.months.map((m) => (
              <option key={m.month} value={m.month}>
                {m.month.slice(0, 4)}년 {Number(m.month.slice(5))}월 ({m.count})
              </option>
            ))}
          </select>
        )}
      </section>
      {list.isLoading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : list.error && !photos.length ? (
        <div className="rounded-xl border border-dashed border-border-strong">
          <EmptyState icon={<CloudOff />} title={errorMessage(list.error)} />
        </div>
      ) : !photos.length ? (
        <div className="rounded-xl border border-dashed border-border-strong">
          <EmptyState icon={indexing ? <Spinner /> : <Images />} title={indexing ? '사진을 찾고 있어요.' : '볼 수 있는 사진이 없어요.'} />
        </div>
      ) : (
        days.map((d) => (
          <section key={d.key} className="mb-7 [content-visibility:auto] [contain-intrinsic-size:auto_320px]">
            <h2 className="mb-2.5 text-[14px] font-bold">
              {(new Date(d.at).getFullYear() === year ? dayText : yearText).format(d.at)} <span className="ml-1 text-[12px] font-medium text-muted-foreground">{d.photos.length}개</span>
            </h2>
            <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:gap-2">
              {d.photos.map((p) => (
                <li key={p.path}>
                  <button onClick={() => setPreview(p.path)} title={p.name} className="group relative block aspect-square w-full overflow-hidden rounded-lg bg-tint/[0.05] outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <img src={urls.thumb(p.path, 240)} alt={p.name} loading="lazy" decoding="async" onLoad={imgLoaded} onError={(e) => (e.currentTarget.style.visibility = 'hidden')} className="img-in size-full object-cover duration-500 group-hover:scale-105" />
                    {p.kind === 'video' && (
                      <span className="absolute bottom-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-black/55 text-white">
                        <Play className="size-3 fill-current" />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <div ref={end} className="grid h-16 place-items-center">{list.isFetchingNextPage && <Spinner />}</div>
      {at >= 0 && (
        <Preview
          items={photos as Entry[]}
          index={at}
          onIndex={(i) => setPreview(photos[i].path)}
          onClose={() => setPreview(null)}
          src={fsPreviewSource}
          extra={(e) => (capsAt(user, e.path).share ? <SharePanel path={e.path} compact /> : null)}
          canDownload={(e) => capsAt(user, e.path).download}
        />
      )}
    </div>
  );
}
