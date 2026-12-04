import { useQuery } from '@tanstack/react-query';
import { ChevronRight, FolderOpen, HardDrive, PieChart } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileIcon } from '@/components/FileIcon';
import { Skeleton } from '@/components/ui/misc';
import { api, type Entry } from '@/lib/api';
import { usePageTitle, useUser } from '@/lib/query';
import { BOX, cn, formatBytes, hrefOf, inBox, relativeTime } from '@/lib/utils';

interface Slice {
  name: string;
  path: string;
  size: number;
  files: number;
  deeper: boolean;
}
interface StorageInfo {
  disk: { total: number; used: number; free: number; device: string | null; fsType: string | null; mount: string | null };
  scanning: boolean;
  at: number | null;
  partial: boolean;
  byKind: Record<string, number> | null;
  totalFiles: number | null;
  folder: {
    path: string;
    size: number;
    files: number;
    loose: number;
    slices: Slice[];
    largest: { name: string; path: string; size: number; mtime: number; kind: Entry['kind'] }[];
  } | null;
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
  note?: string;
}

/** "컨테이너/alice" for the member who owns it reads as "내 컨테이너". */
function folderLabel(path: string, name: string, me: string) {
  if (path === `${BOX}/${me}`) return '내 컨테이너';
  return name;
}

export function StoragePage() {
  usePageTitle('저장 공간');
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const rel = params.get('path') ?? '';
  const { data, isLoading, isError } = useQuery({
    queryKey: ['storage', rel],
    queryFn: () => api.get<StorageInfo>(`/api/storage?path=${encodeURIComponent(rel)}`),
    staleTime: 30_000,
    refetchInterval: (q) => (q.state.data?.scanning ? 4000 : false),
  });
  const open = (p: string) => setParams(p ? { path: p } : {});

  const crumbs = rel ? rel.split('/') : [];
  const f = data?.folder ?? null;

  const parts: Part[] = [];
  if (f) {
    // Empty folders take no room: they stay out of the chart (and out of "그 밖의 폴더").
    const full = f.slices.filter((s) => s.size > 0);
    full.slice(0, SLOTS).forEach((s, i) =>
      parts.push({ key: s.path, name: folderLabel(s.path, s.name, user?.username ?? ''), size: s.size, color: slotColor(i), open: s.path, note: `파일 ${s.files.toLocaleString()}개` }),
    );
    const rest = full.slice(SLOTS);
    if (rest.length) parts.push({ key: '#rest', name: `그 밖의 폴더 ${rest.length}개`, size: rest.reduce((n, s) => n + s.size, 0), color: 'var(--rest)' });
    if (f.loose > 0) parts.push({ key: '#loose', name: '이 폴더에 바로 있는 파일', size: f.loose, color: 'var(--loose)' });
  }

  return (
    <div className={cn('mx-auto w-full max-w-[1080px] px-4 py-6 sm:px-6 lg:px-8', paletteVars)}>
      <section className="mb-6">
        <p className="text-[13px] text-muted-foreground">디스크와 폴더가 쓰는 용량</p>
        <h1 className="mt-0.5 text-[22px] font-bold tracking-tight sm:text-[24px]">저장 공간</h1>
      </section>

      {isLoading ? (
        <div className="grid gap-4">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      ) : isError || !data ? (
        <div className={cn(card, 'text-sm text-muted-foreground')}>이 폴더의 용량을 볼 수 없어요.</div>
      ) : (
        <div className="grid gap-4">
          <DiskCard data={data} admin={user?.role === 'admin'} />

          <div className={card}>
            <div className={label}>
              <PieChart /> 폴더별 용량
              {data.at && <span className="ml-auto text-[12px] font-normal">{data.scanning ? '다시 세는 중…' : `${relativeTime(data.at)} 기준`}</span>}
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
                      {folderLabel(p, c, user?.username ?? '')}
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
          </div>

          {f && f.largest.length > 0 && <Largest files={f.largest} me={user?.username ?? ''} />}
          {data.partial && <p className="text-[12px] text-muted-foreground">파일이 아주 많아서 200만 개까지만 셌어요. 실제 용량은 이보다 커요.</p>}
        </div>
      )}
    </div>
  );
}

function DiskCard({ data, admin }: { data: StorageInfo; admin: boolean }) {
  const d = data.disk;
  // The admin sees how much of the used space is this site's files; the rest is the system and other shares.
  const ours = admin && data.folder && !data.folder.path ? Math.min(data.folder.size, d.used) : null;
  const k = admin && !data.folder?.path ? data.byKind : null;
  const known = k ? KINDS.reduce((n, x) => n + (k[x.k] ?? 0), 0) : 0;
  return (
    <div className={card}>
      <div className={label}>
        <HardDrive /> 디스크
      </div>
      <div className="mt-1 text-[13px] text-muted-foreground">
        {[d.device, d.fsType, d.mount && d.mount !== d.device ? `${d.mount} 에 연결` : null].filter(Boolean).join(' · ') || '파일이 있는 디스크'}
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-2">
        <span className="tabular text-[26px] font-bold tracking-tight">{formatBytes(d.used)}</span>
        <span className="tabular text-[14px] text-muted-foreground">/ {formatBytes(d.total)} 사용</span>
        <span className="tabular ml-auto text-[14px] font-semibold">{pctText(d.used, d.total)}</span>
      </div>
      <div
        className="mt-3 flex h-3 gap-[2px] overflow-hidden rounded-full bg-tint/[0.08]"
        role="img"
        aria-label={`전체 ${formatBytes(d.total)} 중 ${formatBytes(d.used)} 사용, ${formatBytes(d.free)} 남음`}
      >
        {k ? (
          <>
            {KINDS.map((x) => (k[x.k] ?? 0) > 0 && <div key={x.k} title={`${x.label} ${formatBytes(k[x.k])}`} style={{ width: `${pct(k[x.k], d.total)}%`, background: x.c }} />)}
            <div className="bg-tint/25" title={`그 밖(시스템 등) ${formatBytes(Math.max(0, d.used - known))}`} style={{ width: `${pct(Math.max(0, d.used - known), d.total)}%` }} />
          </>
        ) : (
          <div className="rounded-full bg-primary" style={{ width: `${pct(d.used, d.total)}%` }} />
        )}
      </div>
      <div className="tabular mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
        <span>남은 공간 <b className="font-semibold text-foreground">{formatBytes(d.free)}</b></span>
        {ours !== null && <span>Aurora 파일 <b className="font-semibold text-foreground">{formatBytes(ours)}</b></span>}
        {ours !== null && <span>그 밖(시스템·다른 폴더) {formatBytes(Math.max(0, d.used - ours))}</span>}
        {data.totalFiles !== null && <span>파일 {data.totalFiles.toLocaleString()}개</span>}
      </div>
      {k && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          {KINDS.map((x) => (
            <span key={x.k} className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <span className="size-2 shrink-0 rounded-full" style={{ background: x.c }} />
              {x.label} <span className="tabular text-foreground">{formatBytes(k[x.k] ?? 0)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Donut + the list next to it. The list is also the table view (and how keyboards get in). */
function Breakdown({ parts, total, files, onOpen }: { parts: Part[]; total: number; files: number; onOpen: (p: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const R = 80;
  const W = 26;
  const C = 2 * Math.PI * R;
  // A slice too thin to see still gets a sliver, so every listed folder is on the ring.
  const minLen = 2.5;
  const lens = parts.map((p) => Math.max(total > 0 ? (p.size / total) * C : 0, parts.length > 1 ? minLen : C));
  const scale = C / lens.reduce((n, l) => n + l, 0);
  let at = 0;
  const hit = parts.find((p) => p.key === hover) ?? null;
  return (
    <div className="mt-4 grid items-center gap-6 md:grid-cols-[240px_1fr]">
      <div className="relative mx-auto size-[220px]">
        <svg viewBox="0 0 200 200" className="size-full -rotate-90" role="img" aria-label="폴더별 용량 원형 차트 (오른쪽 목록과 같은 내용)">
          <circle cx="100" cy="100" r={R} fill="none" stroke="currentColor" strokeWidth={W} className="text-tint/[0.06]" />
          {parts.map((p, i) => {
            const len = lens[i] * scale;
            const gap = parts.length > 1 ? 2 : 0;
            const el = (
              <circle
                key={p.key}
                cx="100"
                cy="100"
                r={R}
                fill="none"
                stroke={p.color}
                strokeWidth={hover === p.key ? W + 6 : W}
                strokeDasharray={`${Math.max(0.5, len - gap)} ${C}`}
                strokeDashoffset={-at}
                className={cn('transition-[stroke-width,opacity] duration-150', p.open && 'cursor-pointer', hover && hover !== p.key && 'opacity-40')}
                onMouseEnter={() => setHover(p.key)}
                onMouseLeave={() => setHover(null)}
                onClick={() => p.open && onOpen(p.open)}
              >
                <title>{`${p.name} ${formatBytes(p.size)} (${pctText(p.size, total)})`}</title>
              </circle>
            );
            at += len;
            return el;
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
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
      <ul className="divide-y divide-border/60">
        {parts.map((p) => {
          const row = (
            <>
              <span className="size-3 shrink-0 rounded-[3px]" style={{ background: p.color }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{p.name}</span>
                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-tint/[0.07]">
                  <span className="block h-full rounded-full" style={{ width: `${pct(p.size, parts[0].size)}%`, background: p.color }} />
                </span>
              </span>
              <span className="tabular w-[76px] shrink-0 text-right text-[13.5px] font-semibold">{formatBytes(p.size)}</span>
              <span className="tabular w-[52px] shrink-0 text-right text-[12.5px] text-muted-foreground">{pctText(p.size, total)}</span>
              <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground', !p.open && 'invisible')} />
            </>
          );
          const cls = cn('flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left', hover === p.key && 'bg-tint/[0.05]');
          return (
            <li key={p.key} onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)} title={p.note}>
              {p.open ? (
                <button type="button" className={cn(cls, 'hover:bg-tint/[0.05]')} onClick={() => onOpen(p.open!)} onFocus={() => setHover(p.key)} onBlur={() => setHover(null)}>
                  {row}
                </button>
              ) : (
                <div className={cls}>{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Largest({ files, me }: { files: NonNullable<StorageInfo['folder']>['largest']; me: string }) {
  const top = files[0]?.size || 1;
  return (
    <div className={card}>
      <div className={label}>
        <HardDrive /> 큰 파일
        <span className="ml-auto text-[12px] font-normal">이 폴더 안에서 가장 큰 {files.length}개</span>
      </div>
      <ul className="mt-2 divide-y divide-border/60">
        {files.map((x) => {
          const dir = x.path.split('/').slice(0, -1).join('/');
          const where = inBox(dir) ? (dir.startsWith(`${BOX}/${me}`) ? ['내 컨테이너', ...dir.split('/').slice(2)] : dir.split('/')) : ['스토리지', ...dir.split('/').filter(Boolean)];
          return (
            <li key={x.path} className="flex items-center gap-3 py-2.5">
              <FileIcon kind={x.kind} name={x.name} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-medium">{x.name}</div>
                <Link to={hrefOf(dir)} className="block truncate text-[12px] text-muted-foreground hover:text-link hover:underline">
                  {where.join(' › ')}
                </Link>
                <span className="mt-1 block h-1 max-w-[240px] overflow-hidden rounded-full bg-tint/[0.07]">
                  <span className="block h-full rounded-full bg-[var(--s1)]" style={{ width: `${pct(x.size, top)}%` }} />
                </span>
              </div>
              <span className="tabular shrink-0 text-[13.5px] font-semibold">{formatBytes(x.size)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
