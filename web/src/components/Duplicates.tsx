import { useQuery } from '@tanstack/react-query';
import { CopyCheck, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Ago } from './Ago';
import { ConfirmDialog, errorMessage } from './dialogs';
import { FileIcon } from './FileIcon';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { api, urls, type Kind } from '@/lib/api';
import { runJob } from '@/lib/jobs';
import { queryClient, refreshFiles } from '@/lib/query';
import { formatBytes, hrefOf, parentOf, whereLabel } from '@/lib/utils';

interface Report {
  at: number;
  waste: number;
  more: boolean;
  groups: { size: number; files: { path: string; name: string; mtime: number; kind: Kind }[] }[];
}

/** 저장 공간 → 같은 파일 찾기 (admins): lists files with the same contents, and puts the picked ones in the trash. */
export function DuplicatesCard() {
  const { data, refetch } = useQuery({ queryKey: ['duplicates'], queryFn: () => api.get<{ report: Report | null }>('/api/admin/duplicates'), staleTime: 60_000 });
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(20);
  const [confirm, setConfirm] = useState(false);
  const r = data?.report;
  useEffect(() => setPicked(new Set()), [r?.at]);
  const find = async () => {
    setBusy(true);
    try {
      const done = await runJob<{ groups: number }>('/api/admin/duplicates/scan', {}, '같은 파일을 찾는 중');
      if (done) toast.success(done.groups ? `같은 파일 ${done.groups}묶음을 찾았어요.` : '같은 파일이 없어요.');
      await refetch();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const groups = r?.groups ?? [];
  const bytes = groups.reduce((n, g) => n + g.files.filter((f) => picked.has(f.path)).length * g.size, 0);
  // One of each always stays.
  const lone = (g: Report['groups'][number], p: string) => !picked.has(p) && g.files.filter((f) => !picked.has(f.path)).length === 1;
  return (
    <section className="rounded-2xl border border-border bg-background p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-muted-foreground">
        <CopyCheck className="size-4 text-link" /> 같은 파일 찾기
        {r && (
          <span className="font-normal">
            · <Ago ms={r.at} /> 찾음
          </span>
        )}
        <Button variant="glass" size="sm" className="ml-auto" disabled={busy} onClick={() => void find()}>
          {r ? '다시 찾기' : '찾기'}
        </Button>
      </div>
      {!r ? (
        <p className="mt-2 text-[13px] text-muted-foreground">이름이 달라도 내용이 똑같은 파일을 찾아요. 파일이 많으면 오래 걸리고, 그동안 디스크를 많이 써요.</p>
      ) : !groups.length ? (
        <p className="mt-2 text-[13px] text-muted-foreground">내용이 같은 파일이 없어요.</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
            <span>
              하나씩만 남기면 <b>{formatBytes(r.waste)}</b>를 아껴요.
            </span>
            <Button variant="ghost" size="sm" onClick={() => setPicked(new Set(groups.slice(0, shown).flatMap((g) => g.files.slice(1).map((f) => f.path))))}>
              가장 오래된 것만 남기고 고르기
            </Button>
            {picked.size > 0 && (
              <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>
                <Trash2 /> 고른 {picked.size}개 휴지통으로 ({formatBytes(bytes)})
              </Button>
            )}
          </div>
          <ul className="mt-2 divide-y divide-border/60">
            {groups.slice(0, shown).map((g) => (
              <li key={g.files[0].path} className="grid gap-1 py-3 sm:grid-cols-[150px_1fr]">
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <FileIcon kind={g.files[0].kind} name={g.files[0].name} thumb={g.files[0].kind === 'image' || g.files[0].kind === 'video' ? urls.thumb(g.files[0].path, 240) : null} />
                  <span className="tabular">
                    {formatBytes(g.size)}
                    <span className="block text-xs font-normal text-muted-foreground">{g.files.length}개</span>
                  </span>
                </div>
                <div className="min-w-0">
                  {g.files.map((f) => (
                    <label key={f.path} className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 text-[13px] hover:bg-hover">
                      <Checkbox
                        checked={picked.has(f.path)}
                        disabled={lone(g, f.path)}
                        onCheckedChange={(c) =>
                          setPicked((s) => {
                            const n = new Set(s);
                            if (c === true) n.add(f.path);
                            else n.delete(f.path);
                            return n;
                          })
                        }
                        aria-label={`${f.path} 고르기`}
                      />
                      <span className="min-w-0 flex-1 truncate" title={f.path}>
                        {f.name}{' '}
                        <Link to={hrefOf(parentOf(f.path))} className="text-xs text-muted-foreground hover:text-link hover:underline">
                          {whereLabel(parentOf(f.path), false)}
                        </Link>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        <Ago ms={f.mtime} />
                      </span>
                    </label>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {groups.length > shown && (
            <Button variant="ghost" size="sm" onClick={() => setShown(shown + 40)}>
              더 보기 ({groups.length - shown}묶음)
            </Button>
          )}
          {r.more && <p className="mt-1 text-xs text-muted-foreground">가장 많이 차지하는 것부터 300묶음만 보여요. 정리한 뒤 다시 찾아 주세요.</p>}
        </>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`${picked.size}개를 휴지통으로 옮길까요?`}
        description="묶음마다 하나는 남아요. 휴지통을 비워야 공간이 생겨요."
        confirmLabel="휴지통으로"
        danger
        onConfirm={async () => {
          // The server takes 5000 at a time.
          const all = [...picked];
          let n = 0;
          while (all.length) n += (await api.post<{ trashed: number }>('/api/admin/duplicates/trash', { paths: all.splice(0, 5000) })).trashed;
          toast.success(`${n}개를 휴지통으로 옮겼어요.`);
          refreshFiles();
          void queryClient.invalidateQueries({ queryKey: ['trash'] });
          await refetch();
          setPicked(new Set());
        }}
      />
    </section>
  );
}
