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
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  });
}

const KEY = 'aurora.update.closed';
const readClosed = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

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
  const [closed, setClosed] = useState(readClosed);
  const [open, setOpen] = useState(false);
  if (!data?.newer || !data.latest || closed === data.latest) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, data.latest!);
    } catch {
      // private window: closes for now only
    }
    setClosed(data.latest);
  };
  return (
    <div className="border-b border-primary/25 bg-primary/10 px-4 py-2.5 sm:px-6" role="status">
      <div className="flex items-center gap-3">
        <ArrowUpCircle className="size-5 shrink-0 text-link" />
        <p className="min-w-0 flex-1 text-[13px] leading-snug">
          <span className="font-semibold">새 버전이 나왔어요: {versionLabel(data.latest)}</span>{' '}
          <span className="whitespace-nowrap text-muted-foreground">(지금 {versionLabel(data.current)})</span>
        </p>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-link hover:bg-hover"
          aria-expanded={open}
        >
          업데이트 방법
          <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
        </button>
        <button type="button" onClick={close} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-hover" title="이 버전은 그만 알리기">
          <X className="size-4" />
          <span className="sr-only">닫기</span>
        </button>
      </div>
      {open && <UpdateSteps className="mt-2 pl-8" />}
    </div>
  );
}
