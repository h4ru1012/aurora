// "새 버전이 나왔어요" for the 최고관리자: a bar above every page until they close it (per version).
import { useQuery } from '@tanstack/react-query';
import { ArrowUpCircle, ChevronDown, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useUser } from '@/lib/query';
import { cn, versionLabel } from '@/lib/utils';

export interface UpdateInfo {
  enabled: boolean;
  current: string;
  latest: string | null;
  newer: boolean;
  checkedAt: number | null;
  failed: boolean;
}

/** Only asked for when I am the 최고관리자 (the server refuses everyone else). */
export function useUpdateInfo() {
  const top = !!useUser().top;
  return useQuery({
    queryKey: ['update'],
    queryFn: () => api.get<UpdateInfo>('/api/admin/update'),
    enabled: top,
    // Only reads what the server last found: the server asks ghcr.io on every hour, so this reads again
    // at hh:01 (a minute of room for this computer's clock being a little off from the server's).
    staleTime: 5 * 60_000,
    refetchInterval: () => {
      const next = new Date();
      next.setMinutes(1, 0, 0);
      if (next.getTime() <= Date.now()) next.setHours(next.getHours() + 1);
      return next.getTime() - Date.now();
    },
    refetchOnWindowFocus: false,
  });
}

// X closes it for this browser session (tab); "이 버전 다시 안 보기" hides that version for good.
const KEY = 'aurora.update.closed';
const read = (store: () => Storage) => {
  try {
    return store().getItem(KEY);
  } catch {
    return null;
  }
};
const write = (store: () => Storage, v: string) => {
  try {
    store().setItem(KEY, v);
  } catch {
    // private window: hidden for now only
  }
};
const session = () => sessionStorage;
const forever = () => localStorage;

/** How to update, the same steps as the setup guide. */
export function UpdateSteps({ className }: { className?: string }) {
  return (
    <div className={cn('grid gap-2 text-xs leading-relaxed text-muted-foreground', className)}>
      <p>NAS 에서 docker-compose.yml 이 있는 폴더로 가서 두 줄을 차례로 실행하면 돼요. 파일·회원·설정은 그대로 남아요.</p>
      <pre className="tabular overflow-x-auto rounded-lg border border-border bg-black/30 px-3 py-2 text-[12px] text-foreground/90">
        docker compose pull{'\n'}docker compose up -d
      </pre>
      <p>시놀로지 Container Manager 는 프로젝트 → aurora → 작업 → 빌드 를 누르면 같아요.</p>
    </div>
  );
}

export function UpdateBanner() {
  const { data } = useUpdateInfo();
  const [hidden, setHidden] = useState(() => [read(session), read(forever)]);
  const [open, setOpen] = useState(false);
  if (!data?.newer || !data.latest || hidden.includes(data.latest)) return null;
  const hide = (store: () => Storage) => {
    write(store, data.latest!);
    setHidden([...hidden, data.latest]);
  };
  const link = 'rounded-md px-1.5 py-1 -mx-1.5 text-[13px] font-semibold hover:bg-hover';
  return (
    <div className="border-b border-primary/25 bg-primary/10 px-4 py-2.5 sm:px-6" role="status">
      <div className="flex items-start gap-3">
        <ArrowUpCircle className="mt-0.5 size-5 shrink-0 text-link" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-snug">
            <span className="font-semibold">새 버전이 나왔어요: {versionLabel(data.latest)}</span>{' '}
            <span className="whitespace-nowrap text-muted-foreground">(지금 {versionLabel(data.current)})</span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" onClick={() => setOpen(!open)} className={cn(link, 'flex items-center gap-1 text-link')} aria-expanded={open}>
              업데이트 방법
              <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
            </button>
            <button type="button" onClick={() => hide(forever)} className={cn(link, 'text-muted-foreground hover:text-foreground')}>
              이 버전 다시 안 보기
            </button>
          </div>
          {open && <UpdateSteps className="mt-2" />}
        </div>
        <button type="button" onClick={() => hide(session)} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-hover" title="닫기 (브라우저를 다시 열면 또 보여요)">
          <X className="size-4" />
          <span className="sr-only">닫기</span>
        </button>
      </div>
    </div>
  );
}
