import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, FolderOpen, HardDrive, Layers, PieChart, RefreshCw, Server } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DuplicatesCard } from '@/components/Duplicates';
import { FileIcon } from '@/components/FileIcon';
import { SkyCredit, useSky } from '@/components/SkyBanner';
import { Skeleton } from '@/components/ui/misc';
import { api, type Entry } from '@/lib/api';
import { usePageTitle, useUser } from '@/lib/query';
import { BOX, cn, formatBytes, hrefOf, inBox } from '@/lib/utils';
import { Ago } from '@/components/Ago';

interface Slice {
  name: string;
  path: string;
  size: number;
  files: number;
  deeper: boolean;
  kids: { name: string; size: number }[];
}
interface StorageInfo {
  disk: { total: number; used: number; free: number; device: string | null; fsType: string | null; mount: string | null };
  scanning: boolean;
  at: number | null;
  partial: boolean;
  byKind: Record<string, number> | null;
  totalFiles: number | null;
  app: { db: number; thumbs: number; trash: number; uploads: number } | null;
  folder: {
    path: string;
    size: number;
    files: number;
    folders: number;
    loose: number;
    slices: Slice[];
    largest: { name: string; path: string; size: number; mtime: number; kind: Entry['kind'] }[];
    /** The files sitting directly in this folder, biggest first (up to 20). */
    looseFiles?: { name: string; path: string; size: number; kind: Entry['kind'] }[];
  } | null;
}

/** The storage numbers for the folder in the address (`?path=`); the sky header and the page share them. */
export function useStorage() {
  const [params] = useSearchParams();
  const rel = params.get('path') ?? '';
  const q = useQuery({
    queryKey: ['storage', rel],
    queryFn: () => api.get<StorageInfo>(`/api/storage?path=${encodeURIComponent(rel)}`),
    staleTime: 30_000,
    refetchInterval: (q) => (q.state.data?.scanning ? 4000 : false),
  });
  return { rel, ...q };
}

// Folder colours: a fixed, colour-blind-checked order (light and dark steps of the same eight hues).
// Colour follows the slot, the biggest folder first; past eight, the rest fold into one grey "그 밖의 폴더".
const SLOTS = 8;
const paletteVars =
  '[--s1:#257de0] [--s2:#f47230] [--s3:#00b894] [--s4:#f2a600] [--s5:#ee7fac] [--s6:#008a17] [--s7:#6a4ce2] [--s8:#ec4647] [--rest:#a3a3a3] [--loose:#d4d4d4] ' +
  'dark:[--s1:#338ced] dark:[--s2:#e76624] dark:[--s3:#00a888] dark:[--s4:#d28e05] dark:[--s5:#e24d8b] dark:[--s6:#0aac23] dark:[--s7:#9887ef] dark:[--s8:#eb6263] dark:[--rest:#6b6b6b] dark:[--loose:#4a4a4a]';
const slotColor = (i: number) => `var(--s${i + 1})`;

// Same colours as the sidebar's storage card.
const KINDS = [
  { k: 'video', label: '영상', c: '#5B7FE6' },
  { k: 'image', label: '사진', c: '#EC4899' },
  { k: 'audio', label: '음악', c: '#34D399' },
  { k: 'doc', label: '문서', c: '#F59E0B' },
  { k: 'archive', label: '압축', c: '#22D3EE' },
  { k: 'other', label: '기타', c: '#5A4FCF' },
];

const card = 'rounded-2xl border border-border bg-background p-4 sm:p-5';
const label = 'flex items-center gap-2 text-[13px] font-semibold text-muted-foreground [&_svg]:size-4 [&_svg]:text-link';
const row = 'flex items-center gap-3 border-b border-border/60 py-2 text-[13.5px] last:border-b-0';
const pct = (n: number, of: number) => (of > 0 ? (n / of) * 100 : 0);
const pctText = (n: number, of: number) => {
  const p = pct(n, of);
  return p > 0 && p < 1 ? '1% 미만' : `${Math.round(p)}%`;
};

interface Part {
  key: string;
  name: string;
  size: number;
  color: string;
  /** Folder to open when clicked. */
  open?: string;
  files?: number;
  kids: { name: string; size: number }[];
  /** The line under the name, when it isn't the sub-folders or the file count. */
  note?: string;
}

/** "컨테이너/alice" for the member who owns it reads as "내 컨테이너". */
function folderLabel(path: string, name: string, me: string) {
  if (path === `${BOX}/${me}`) return '내 컨테이너';
  return name;
}

const SHADOW = '[text-shadow:0_1px_10px_rgba(8,12,32,0.6)]';

/** What sits on the sky on this page: free space, a gauge, and a few counts. */
export function StorageHero({ when }: { when: string }) {
  const user = useUser();
  const { rel, data } = useStorage();
  const { data: sky } = useSky();
  const d = data?.disk;
  const f = data?.folder;
  const admin = user?.role === 'admin';
  const used = d ? pct(d.used, d.total) : 0;
  const chips = [
    admin && f && !rel ? `Aurora 파일 ${formatBytes(f.size)}` : null,
    f ? `파일 ${f.files.toLocaleString()}개 · 폴더 ${f.folders.toLocaleString()}개` : null,
    data?.app ? (data.app.trash > 0 ? `휴지통 ${formatBytes(data.app.trash)}` : '휴지통 비어 있음') : null,
  ].filter(Boolean) as string[];
  return (
    <div className="anim-rise flex min-w-0 flex-1 items-end gap-6">
      <div className="min-w-0 flex-1">
        <div data-sky-when-big className={cn('truncate text-[12.5px] font-semibold sm:text-[14px]', SHADOW)}>
          {when}
        </div>
        <div data-sky-fade>
        <p className={cn('tabular mt-1 break-keep text-[26px] font-black leading-tight tracking-[-0.02em] sm:text-[34px] lg:text-[40px]', SHADOW)}>
          {d ? `${formatBytes(d.free)} 비어 있어요` : '용량을 보는 중이에요'}
        </p>
        {d && (
          <div className={cn('tabular mt-1 text-[13.5px] font-semibold sm:text-[15px]', SHADOW)}>
            {formatBytes(d.total)} 디스크 중 {formatBytes(d.used)}를 쓰고 있어요
          </div>
        )}
        {d && (
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/20 sm:hidden" role="img" aria-label={`디스크 ${Math.round(used)}% 사용`}>
            <div className="h-full rounded-full bg-[#a5b4fc]" style={{ width: `${used}%` }} />
          </div>
        )}
        {!!chips.length && (
          <div className="tabular mt-3 flex flex-wrap gap-1.5 text-[12px] font-medium sm:text-[12.5px]">
            {chips.map((c) => (
              <span key={c} className="rounded-full border border-white/20 bg-white/[0.12] px-3 py-1 backdrop-blur-sm">
                {c}
              </span>
            ))}
          </div>
        )}
        <SkyCredit sky={sky} className="mt-2" />
        </div>
      </div>
      {d && (
        <div data-sky-fade>
          <Gauge used={used} total={d.total} />
        </div>
      )}
    </div>
  );
}

/** Half-ring of how full the disk is. */
function Gauge({ used, total }: { used: number; total: number }) {
  return (
    <div className="relative hidden w-[230px] shrink-0 sm:block lg:w-[270px]">
      <svg viewBox="0 0 240 142" className="block w-full" role="img" aria-label={`디스크 ${Math.round(used)}% 사용`}>
        <path d="M 20 120 A 100 100 0 0 1 220 120" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="16" strokeLinecap="round" />
        {used > 0 && (
          <path
            d="M 20 120 A 100 100 0 0 1 220 120"
            fill="none"
            stroke="#a5b4fc"
            strokeWidth="16"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${Math.max(0.5, used)} 100`}
          />
        )}
        <text x="20" y="139" fill="rgba(255,255,255,0.75)" fontSize="10" textAnchor="middle">
          0
        </text>
        <text x="220" y="139" fill="rgba(255,255,255,0.75)" fontSize="10" textAnchor="middle">
          {formatBytes(total, 0)}
        </text>
      </svg>
      <div className={cn('absolute inset-x-0 top-[44%] text-center', SHADOW)}>
        <div className="tabular text-[32px] font-black leading-none lg:text-[38px]">{Math.round(used)}%</div>
        <div className="mt-1 text-[12px] font-semibold opacity-85">사용 중</div>
      </div>
    </div>
  );
}

export function StoragePage() {
  usePageTitle('저장 공간');
  const user = useUser();
  const [, setParams] = useSearchParams();
  const { rel, data, isLoading, isError } = useStorage();
  const open = (p: string) => setParams(p ? { path: p } : {});
  const me = user?.username ?? '';

  const crumbs = rel ? rel.split('/') : [];
  const f = data?.folder ?? null;

  const parts: Part[] = [];
  if (f) {
    // Empty folders take no room: they stay out of the chart (and out of "그 밖의 폴더").
    const full = f.slices.filter((s) => s.size > 0);
    full.slice(0, SLOTS).forEach((s, i) =>
      parts.push({ key: s.path, name: folderLabel(s.path, s.name, me), size: s.size, color: slotColor(i), open: s.path, files: s.files, kids: s.kids ?? [] }),
    );
    const rest = full.slice(SLOTS);
    if (rest.length) parts.push({ key: '#rest', name: `그 밖의 폴더 ${rest.length}개`, size: rest.reduce((n, s) => n + s.size, 0), color: 'var(--rest)', kids: [] });
    const own = f.looseFiles ?? [];
    if (!full.length && own.length) {
      // Only files in here: each file is a slice, so it says which files they are.
      own.slice(0, SLOTS).forEach((x, i) => parts.push({ key: x.path, name: x.name, size: x.size, color: slotColor(i), kids: [] }));
      const shown = own.slice(0, SLOTS).reduce((n, x) => n + x.size, 0);
      const more = f.files - Math.min(own.length, SLOTS);
      if (more > 0 && f.loose > shown) parts.push({ key: '#morefiles', name: `그 밖의 파일 ${more.toLocaleString()}개`, size: f.loose - shown, color: 'var(--rest)', kids: [] });
    } else if (f.loose > 0) {
      parts.push({
        key: '#loose',
        name: '이 폴더에 바로 있는 파일',
        size: f.loose,
        color: 'var(--loose)',
        kids: [],
        note: own.length ? own.slice(0, 3).map((x) => `${x.name} ${formatBytes(x.size)}`).join(' · ') : undefined,
      });
    }
  }

  return (
    <div className={cn('mx-auto w-full max-w-[1280px] px-3 pt-5 sm:px-6 lg:px-8', paletteVars)}>
      <h1 className="sr-only">저장 공간</h1>
      {isLoading ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <Skeleton className="h-80 rounded-2xl" />
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      ) : isError || !data ? (
        <div className={cn(card, 'text-sm text-muted-foreground')}>이 폴더의 용량을 볼 수 없어요.</div>
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section className={card} aria-labelledby="folders-title">
              <div className={label}>
                <PieChart /> <span id="folders-title">폴더별 용량</span>
                {data.at && <span className="ml-auto text-[12px] font-normal">{data.scanning ? '다시 세는 중…' : <><Ago ms={data.at} /> 기준</>}</span>}
              </div>
              <nav aria-label="폴더 위치" className="mt-2 flex flex-wrap items-center gap-1 text-[13px]">
                <button type="button" onClick={() => open('')} className={cn('rounded px-1 hover:underline', !rel ? 'font-semibold' : 'text-link')}>
                  전체
                </button>
                {crumbs.map((c, i) => {
                  const p = crumbs.slice(0, i + 1).join('/');
                  const last = i === crumbs.length - 1;
                  return (
                    <span key={p} className="flex items-center gap-1">
                      <ChevronRight className="size-3.5 text-muted-foreground" />
                      <button type="button" onClick={() => open(p)} disabled={last} className={cn('rounded px-1', last ? 'font-semibold' : 'text-link hover:underline')}>
                        {folderLabel(p, c, me)}
                      </button>
                    </span>
                  );
                })}
              </nav>
              {!f ? (
                <div className="py-16 text-center text-sm text-muted-foreground">파일 용량을 세고 있어요. 파일이 많으면 몇 분 걸려요.</div>
              ) : !parts.length ? (
                <div className="py-16 text-center text-sm text-muted-foreground">이 폴더는 비어 있어요.</div>
              ) : (
                <Breakdown parts={parts} total={f.size} files={f.files} onOpen={open} />
              )}
              {f && rel && (
                <Link to={hrefOf(rel)} className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-link hover:underline">
                  <FolderOpen className="size-4" /> 이 폴더 열기
                </Link>
              )}
            </section>
            {f && <Largest files={f.largest} me={me} />}
          </div>

          <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[repeat(auto-fit,minmax(260px,1fr))]">
            {data.byKind && <KindsCard byKind={data.byKind} />}
            {data.app && <AppCard app={data.app} />}
            <DiskCard data={data} />
          </div>
          <div className="mt-4">
            <DuplicatesCard />
          </div>
          {data.partial && <p className="mt-3 text-[12px] text-muted-foreground">파일이 아주 많아서 200만 개까지만 셌어요. 실제 용량은 이보다 커요.</p>}
        </>
      )}
    </div>
  );
}

/**
 * Two rings: the folders inside, and around each one its own biggest folders.
 * The list next to it says the same thing (and is how keyboards get in).
 */
function Breakdown({ parts, total, files, onOpen }: { parts: Part[]; total: number; files: number; onOpen: (p: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const R = 70;
  const W = 22;
  const R2 = 94;
  const W2 = 12;
  const C = 2 * Math.PI * R;
  const C2 = 2 * Math.PI * R2;
  // A slice too thin to see still gets a sliver, so every listed folder is on the ring.
  const minLen = 2.5;
  const lens = parts.map((p) => Math.max(total > 0 ? (p.size / total) * C : 0, parts.length > 1 ? minLen : C));
  const scale = C / lens.reduce((n, l) => n + l, 0);
  const gap = parts.length > 1 ? 2 : 0;
  const hit = parts.find((p) => p.key === hover) ?? null;
  const dim = (key: string) => hover && hover !== key && 'opacity-35';

  let at = 0;
  const inner: ReactNode[] = [];
  const outer: ReactNode[] = [];
  parts.forEach((p, i) => {
    const len = lens[i] * scale;
    inner.push(
      <circle
        key={p.key}
        cx="110"
        cy="110"
        r={R}
        fill="none"
        stroke={p.color}
        strokeWidth={hover === p.key ? W + 4 : W}
        strokeDasharray={`${Math.max(0.5, len - gap)} ${C}`}
        strokeDashoffset={-at}
        className={cn('transition-[stroke-width,opacity] duration-150', p.open && 'cursor-pointer', dim(p.key))}
        onMouseEnter={() => setHover(p.key)}
        onMouseLeave={() => setHover(null)}
        onClick={() => p.open && onOpen(p.open)}
      >
        <title>{`${p.name} ${formatBytes(p.size)} (${pctText(p.size, total)})`}</title>
      </circle>,
    );
    // Its sub-folders sit right outside it, over the same stretch of the ring.
    let kidAt = (at / C) * C2;
    const span = ((len - gap) / C) * C2;
    p.kids.forEach((k, j) => {
      const kl = p.size > 0 ? (k.size / p.size) * span : 0;
      if (kl >= 1.5) {
        outer.push(
          <circle
            key={`${p.key}/${k.name}`}
            cx="110"
            cy="110"
            r={R2}
            fill="none"
            stroke={p.color}
            strokeWidth={W2}
            strokeOpacity={j % 2 ? 0.4 : 0.65}
            strokeDasharray={`${kl - 1.5} ${C2}`}
            strokeDashoffset={-kidAt}
            className={cn('cursor-pointer transition-opacity duration-150', dim(p.key))}
            onMouseEnter={() => setHover(p.key)}
            onMouseLeave={() => setHover(null)}
            onClick={() => p.open && onOpen(`${p.open}/${k.name}`)}
          >
            <title>{`${p.name} › ${k.name} ${formatBytes(k.size)}`}</title>
          </circle>,
        );
      }
      kidAt += kl;
    });
    at += len;
  });

  return (
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)] items-center gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
      <div className="relative mx-auto size-[232px]">
        <svg viewBox="0 0 220 220" className="size-full -rotate-90" role="img" aria-label="폴더와 그 안 폴더의 용량 원형 차트 (옆 목록과 같은 내용)">
          <circle cx="110" cy="110" r={R} fill="none" stroke="currentColor" strokeWidth={W} className="text-tint/[0.06]" />
          {inner}
          {outer}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-14 text-center">
          {hit ? (
            <>
              <span className="line-clamp-2 text-[12.5px] font-medium text-muted-foreground">{hit.name}</span>
              <span className="tabular text-[20px] font-bold">{formatBytes(hit.size)}</span>
              <span className="tabular text-[12.5px] text-muted-foreground">{pctText(hit.size, total)}</span>
            </>
          ) : (
            <>
              <span className="text-[12.5px] text-muted-foreground">이 폴더 전체</span>
              <span className="tabular text-[22px] font-bold">{formatBytes(total)}</span>
              <span className="tabular text-[12.5px] text-muted-foreground">파일 {files.toLocaleString()}개</span>
            </>
          )}
        </div>
      </div>
      <ul className="min-w-0 divide-y divide-border/60">
        {parts.map((p) => {
          const sub = p.note
            ? p.note
            : p.kids.length
            ? p.kids
                .slice(0, 3)
                .map((k) => `${k.name} ${formatBytes(k.size)}`)
                .join(' · ')
            : p.files !== undefined
              ? `파일 ${p.files.toLocaleString()}개`
              : null;
          const body = (
            <>
              <span className="mt-1 size-3 shrink-0 self-start rounded-[3px]" style={{ background: p.color }} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{p.name}</span>
                  <span className="tabular shrink-0 text-[13.5px] font-semibold">{formatBytes(p.size)}</span>
                  <span className="tabular w-[52px] shrink-0 text-right text-[12.5px] text-muted-foreground">{pctText(p.size, total)}</span>
                </span>
                {sub && <span className="tabular mt-0.5 block truncate text-[12px] text-muted-foreground">{sub}</span>}
              </span>
              <ChevronRight className={cn('size-4 shrink-0 self-center text-muted-foreground', !p.open && 'invisible')} />
            </>
          );
          const cls = cn('flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left', hover === p.key && 'bg-tint/[0.05]');
          return (
            <li key={p.key} onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}>
              {p.open ? (
                <button type="button" className={cn(cls, 'hover:bg-tint/[0.05]')} onClick={() => onOpen(p.open!)} onFocus={() => setHover(p.key)} onBlur={() => setHover(null)}>
                  {body}
                </button>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Largest({ files, me }: { files: NonNullable<StorageInfo['folder']>['largest']; me: string }) {
  const [all, setAll] = useState(false);
  const top = files[0]?.size || 1;
  const shown = all ? files : files.slice(0, 6);
  return (
    <section className={card} aria-labelledby="largest-title">
      <div className={label}>
        <HardDrive /> <span id="largest-title">큰 파일</span>
        {files.length > 6 && (
          <button type="button" onClick={() => setAll(!all)} className="ml-auto text-[12px] font-normal text-link hover:underline">
            {all ? '접기' : `${files.length}개 모두`}
          </button>
        )}
      </div>
      {!files.length ? (
        <div className="py-10 text-center text-sm text-muted-foreground">이 폴더에는 파일이 없어요.</div>
      ) : (
        <ul className="mt-2 divide-y divide-border/60">
          {shown.map((x) => {
            const dir = x.path.split('/').slice(0, -1).join('/');
            const where = inBox(dir) ? (dir === `${BOX}/${me}` || dir.startsWith(`${BOX}/${me}/`) ? ['내 컨테이너', ...dir.split('/').slice(2)] : dir.split('/')) : ['스토리지', ...dir.split('/').filter(Boolean)];
            return (
              <li key={x.path} className="flex items-center gap-3 py-2.5">
                <FileIcon kind={x.kind} name={x.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{x.name}</span>
                    <span className="tabular shrink-0 text-[13px] font-semibold">{formatBytes(x.size)}</span>
                  </div>
                  <Link to={hrefOf(dir)} className="block truncate text-[12px] text-muted-foreground hover:text-link hover:underline">
                    {where.join(' › ')}
                  </Link>
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-tint/[0.07]">
                    <span className="block h-full rounded-full bg-[var(--s1)]" style={{ width: `${pct(x.size, top)}%` }} />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Every file on the site by kind (the admin's). */
function KindsCard({ byKind }: { byKind: Record<string, number> }) {
  const sum = KINDS.reduce((n, x) => n + (byKind[x.k] ?? 0), 0);
  const kinds = [...KINDS].sort((a, b) => (byKind[b.k] ?? 0) - (byKind[a.k] ?? 0));
  return (
    <section className={card}>
      <div className={label}>
        <Layers /> 종류별
        <span className="ml-auto text-[12px] font-normal">Aurora 전체</span>
      </div>
      <div className="mt-3 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-tint/[0.07]" role="img" aria-label="종류별 용량 막대 (아래 목록과 같은 내용)">
        {kinds.map((x) => (byKind[x.k] ?? 0) > 0 && <div key={x.k} title={`${x.label} ${formatBytes(byKind[x.k])}`} style={{ width: `${pct(byKind[x.k], sum)}%`, background: x.c }} />)}
      </div>
      <div className="tabular mt-3 grid grid-cols-2 gap-x-5 gap-y-1.5 text-[13px]">
        {kinds.map((x) => (
          <span key={x.k} className="flex items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-full" style={{ background: x.c }} />
            {x.label}
            <b className="ml-auto font-semibold">{formatBytes(byKind[x.k] ?? 0)}</b>
          </span>
        ))}
      </div>
    </section>
  );
}

/** Room Aurora takes for itself, outside the files people see (the admin's). */
function AppCard({ app }: { app: NonNullable<StorageInfo['app']> }) {
  return (
    <section className={card}>
      <div className={label}>
        <Server /> Aurora가 따로 쓰는 공간
      </div>
      <div className="tabular mt-2">
        <div className={row}>
          데이터베이스<b className="ml-auto font-semibold">{formatBytes(app.db)}</b>
        </div>
        <div className={row}>
          미리보기 그림<b className="ml-auto font-semibold">{formatBytes(app.thumbs)}</b>
        </div>
        <div className={row}>
          <Link to="/trash" className="text-link hover:underline">
            휴지통
          </Link>
          <b className="ml-auto font-semibold">{formatBytes(app.trash)}</b>
        </div>
        <div className={row}>
          올리다 만 파일<b className="ml-auto font-semibold">{formatBytes(app.uploads)}</b>
        </div>
      </div>
    </section>
  );
}

function DiskCard({ data }: { data: StorageInfo }) {
  const qc = useQueryClient();
  const d = data.disk;
  const again = useMutation({
    mutationFn: () => api.post<{ scanning: boolean }>('/api/storage/rescan', {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['storage'] }),
  });
  const line = (k: string, v: ReactNode) => (
    <div className={row}>
      <span className="text-muted-foreground">{k}</span>
      <span className="ml-auto min-w-0 truncate text-right">{v}</span>
    </div>
  );
  return (
    <section className={card}>
      <div className={label}>
        <HardDrive /> 디스크 정보
      </div>
      <div className="tabular mt-2">
        {d.device && line('장치', d.device)}
        {d.fsType && line('파일 시스템', d.fsType)}
        {d.mount && d.mount !== d.device && line('연결 위치', d.mount)}
        {line('전체 크기', `${formatBytes(d.total)} (남은 ${formatBytes(d.free)})`)}
        {line(
          '마지막 계산',
          <span className="inline-flex items-center gap-2">
            {data.scanning ? '세는 중…' : data.at ? <Ago ms={data.at} /> : '아직'}
            <button
              type="button"
              disabled={data.scanning || again.isPending}
              onClick={() => again.mutate()}
              className="inline-flex items-center gap-1 text-link hover:underline disabled:opacity-50 disabled:no-underline"
            >
              <RefreshCw className={cn('size-3.5', (data.scanning || again.isPending) && 'animate-spin')} /> 다시 세기
            </button>
          </span>,
        )}
      </div>
    </section>
  );
}
