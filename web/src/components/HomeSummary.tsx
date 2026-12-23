import { useQuery } from '@tanstack/react-query';
import { Clock, HardDrive, Link2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FileIcon } from '@/components/FileIcon';
import { CountUp } from '@/components/ui/misc';
import { api, urls, type Entry, type Share } from '@/lib/api';
import { imgLoaded } from '@/lib/motion';
import { hasAnywhere } from '@/lib/perms';
import { seesScreen, useUser } from '@/lib/query';
import { cn, formatBytes, hrefOf, parentOf } from '@/lib/utils';
import { Ago } from '@/components/Ago';

interface Usage {
  total: number;
  free: number;
  byKind: Record<string, number> | null;
}

// Same colours as the sidebar's storage card.
const KINDS = [
  { k: 'video', c: '#5B7FE6' },
  { k: 'image', c: '#EC4899' },
  { k: 'audio', c: '#34D399' },
  { k: 'doc', c: '#F59E0B' },
  { k: 'archive', c: '#22D3EE' },
  { k: 'other', c: '#5A4FCF' },
];

const card = 'hover-lift rounded-xl border border-border bg-background p-4';
const label = 'flex items-center gap-2 text-[12.5px] font-semibold text-muted-foreground [&_svg]:size-4 [&_svg]:text-link';

/** The 스토리지 home: cards above the folders (storage for admins, latest files, links being shared). Phones keep the latest files only. */
export function HomeSummary() {
  const user = useUser();
  // The whole disk is the admins' to see.
  const admin = user.role === 'admin';
  const canShare = hasAnywhere(user, 'share') && seesScreen(user, 'shares');
  const showRecent = seesScreen(user, 'recent');
  const usage = useQuery({ queryKey: ['usage'], queryFn: () => api.get<Usage>('/api/fs/usage'), staleTime: 60_000, enabled: admin });
  const recent = useQuery({ queryKey: ['recent', 'home'], queryFn: () => api.get<{ entries: Entry[] }>('/api/fs/recent?limit=3'), enabled: showRecent });
  const shares = useQuery({ queryKey: ['shares'], queryFn: () => api.get<{ shares: Share[] }>('/api/shares'), enabled: canShare });

  const u = usage.data;
  const used = u ? u.total - u.free : 0;
  const now = Date.now();
  const live = (shares.data?.shares ?? []).filter((s) => !s.used && !s.trashed && (!s.expiresAt || s.expiresAt > now));
  const downloads = live.reduce((n, s) => n + (s.receive ? 0 : s.downloads), 0);
  const next = live.filter((s) => s.expiresAt).sort((a, b) => a.expiresAt! - b.expiresAt!)[0];
  // By the calendar: a link that ends at any time today ends "today".
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const daysLeft = next?.expiresAt ? Math.round((midnight(next.expiresAt) - midnight(now)) / 86_400_000) : null;

  if (!admin && !canShare && !showRecent) return null;
  return (
    <div className={cn('stagger mb-6 grid gap-3', admin ? 'sm:grid-cols-[1.1fr_1.5fr_1fr]' : canShare && showRecent && 'sm:grid-cols-[1.6fr_1fr]', !showRecent && 'max-sm:hidden')}>
      {admin && (
        <Link to="/storage" className={cn(card, 'block max-sm:hidden')}>
          <div className={label}>
            <HardDrive /> 저장 공간
          </div>
          <div className="mt-2 text-[22px] font-bold tracking-tight">
            {u ? <CountUp value={used} format={(n) => formatBytes(n)} /> : '–'}
            <span className="ml-1.5 text-[12.5px] font-medium text-muted-foreground">/ {u ? formatBytes(u.total) : '–'}</span>
          </div>
          <div className="anim-fill mt-3 flex h-2 overflow-hidden rounded-full bg-tint/[0.07] [animation-delay:200ms]">
            {u?.byKind
              ? KINDS.map(({ k, c }) => <div key={k} style={{ width: `${u.total ? ((u.byKind?.[k] ?? 0) / u.total) * 100 : 0}%`, background: c }} />)
              : u && <div className="bg-primary" style={{ width: `${u.total ? (used / u.total) * 100 : 0}%` }} />}
            {u?.byKind && (
              <div
                className="bg-tint/20"
                style={{ width: `${u.total ? (Math.max(0, used - KINDS.reduce((n, { k }) => n + (u.byKind?.[k] ?? 0), 0)) / u.total) * 100 : 0}%` }}
              />
            )}
          </div>
          <div className="tabular mt-2 flex justify-between text-[12px] text-muted-foreground">
            <span>{u ? `${Math.round((used / (u.total || 1)) * 100)}% 사용` : ''}</span>
            <span>{u ? `남은 공간 ${formatBytes(u.free)}` : ''}</span>
          </div>
        </Link>
      )}

      {showRecent && (
        <div className={card}>
          <div className={label}>
            <Clock /> 최근 파일
            <Link to="/recent" className="ml-auto text-[12px] font-medium text-link hover:underline">
              모두 보기
            </Link>
          </div>
          <div className="stagger mt-3 grid grid-cols-3 gap-2">
            {(recent.data?.entries ?? []).slice(0, 3).map((e) => (
              <Link key={e.path} to={hrefOf(parentOf(e.path))} className="group min-w-0" title={e.name}>
                <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-tint/[0.05]">
                  {e.kind === 'image' || e.kind === 'video' ? (
                    <img src={urls.thumb(e.path, 240)} alt="" loading="lazy" className="img-in size-full object-cover transition-transform duration-500 group-hover:scale-110" onLoad={imgLoaded} onError={(ev) => (ev.currentTarget.style.visibility = 'hidden')} />
                  ) : (
                    <div className="grid size-full place-items-center">
                      <FileIcon kind={e.kind} name={e.name} />
                    </div>
                  )}
                </div>
                <div className="mt-1 truncate text-[11.5px] font-medium">{e.name}</div>
                <div className="truncate text-[11px] text-muted-foreground"><Ago ms={e.mtime} /></div>
              </Link>
            ))}
            {recent.data && !recent.data.entries.length && <div className="col-span-3 py-5 text-center text-[12.5px] text-muted-foreground">아직 올라온 파일이 없어요.</div>}
            {!recent.data && Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton aspect-[4/3] rounded-lg" />)}
          </div>
        </div>
      )}

      {canShare && (
        <Link to="/shares" className={cn(card, 'block max-sm:hidden')}>
          <div className={label}>
            <Link2 /> 공유 중인 링크
          </div>
          <div className="mt-2 text-[22px] font-bold tracking-tight">
            <CountUp value={live.length} />개
            <span className="ml-1.5 text-[12.5px] font-medium text-muted-foreground">
              내려받기 <CountUp value={downloads} />번
            </span>
          </div>
          <div className="mt-3 truncate text-[12.5px] text-muted-foreground">
            {next ? (
              <>
                <span className="font-medium text-foreground">{next.name}</span> · {daysLeft === 0 ? '오늘 끝나요' : `${daysLeft}일 남음`}
              </>
            ) : live.length ? (
              '모두 기한 없이 열려 있어요.'
            ) : (
              '지금 열려 있는 링크가 없어요.'
            )}
          </div>
        </Link>
      )}
    </div>
  );
}
