import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, CornerLeftUp, EyeOff, Folder, FolderTree, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { api, type Entry, type Grant, type Perm } from '@/lib/api';
import { DEFAULT_PERMS, inputToUntil, OWN_ONLY_PERMS, PERM_INFO, permSummary, PRESETS, untilToInput } from '@/lib/perms';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Spinner } from './ui/misc';
import { Switch } from './ui/switch';

const sameSet = (a: Perm[], b: Perm[]) => a.length === b.length && a.every((p) => b.includes(p));

/** Browse folders (as admin) to pick one inside a top-level folder. */
function SubfolderPicker({ open, onClose, onPick, taken }: { open: boolean; onClose: () => void; onPick: (path: string) => void; taken: string[] }) {
  const [dir, setDir] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['list', dir],
    queryFn: () => api.get<{ entries: Entry[] }>(`/api/fs/list?refresh=1&path=${encodeURIComponent(dir)}`),
    enabled: open,
  });
  const folders = (data?.entries ?? []).filter((e) => e.kind === 'folder').sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const crumbs = dir ? dir.split('/') : [];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle>하위 폴더 고르기</DialogTitle>
          <DialogDescription>안쪽 폴더에 다른 권한을 주거나 숨길 수 있어요. 안쪽 설정이 바깥보다 우선이에요.</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
          <button className="rounded-md px-1.5 py-0.5 text-text-2 hover:bg-hover" onClick={() => setDir('')}>
            스토리지
          </button>
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              <ChevronRight className="size-3.5 text-muted-foreground" />
              <button className="max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-text-2 hover:bg-hover" onClick={() => setDir(crumbs.slice(0, i + 1).join('/'))}>
                {c}
              </button>
            </span>
          ))}
        </div>
        <div className="h-[280px] overflow-y-auto rounded-xl border border-border bg-tint/[0.02] p-1.5">
          {dir && (
            <button className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-hover" onClick={() => setDir(dir.split('/').slice(0, -1).join('/'))}>
              <CornerLeftUp className="size-4" /> 위 폴더로
            </button>
          )}
          {isLoading && (
            <div className="grid h-32 place-items-center">
              <Spinner />
            </div>
          )}
          {folders.map((f) => (
            <button key={f.path} className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-hover" onClick={() => setDir(f.path)}>
              <Folder className="size-4 shrink-0 text-link" />
              <span className="flex-1 truncate">{f.name}</span>
              {taken.includes(f.path) && <span className="text-[11px] text-muted-foreground">설정됨</span>}
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>
          ))}
          {!isLoading && !folders.length && <div className="grid h-24 place-items-center text-sm text-muted-foreground">하위 폴더가 없어요.</div>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button
            variant="primary"
            disabled={!dir.includes('/') || taken.includes(dir)}
            onClick={() => {
              onPick(dir);
              onClose();
            }}
          >
            {dir.includes('/') ? `'${dir.split('/').pop()}' 고르기` : '안쪽 폴더로 들어가 주세요'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Which folders a member or group gets and what they may do in each. */
export function GrantEditor({ value, onChange }: { value: Grant[]; onChange: (v: Grant[]) => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['admin-folders'], queryFn: () => api.get<{ folders: string[] }>('/api/admin/folders') });
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const top = [...new Set([...(data?.folders ?? []), ...value.filter((g) => !g.path.includes('/')).map((g) => g.path)])];
  const subs = value.filter((g) => g.path.includes('/')).map((g) => g.path);
  // Each top-level folder, followed by any sub-folders set inside it.
  const rows = top.flatMap((t) => [t, ...subs.filter((s) => s.startsWith(t + '/')).sort()]);
  const orphanSubs = subs.filter((s) => !rows.includes(s));
  const all = [...rows, ...orphanSubs];
  if (!all.length) return <p className="text-sm text-muted-foreground">{isLoading ? '폴더를 불러오는 중…' : 'NAS 에 폴더가 아직 없어요.'}</p>;

  const grantOf = (path: string) => value.find((g) => g.path === path);
  const put = (g: Grant) => onChange([...value.filter((x) => x.path !== g.path), g]);
  const remove = (path: string) => onChange(value.filter((x) => x.path !== path));

  return (
    <div className="grid gap-2">
      {/* minmax(0,1fr): a long folder name or permission line wraps inside the window instead of pushing it sideways. */}
      <div className="grid max-h-[min(640px,60dvh)] grid-cols-[minmax(0,1fr)] gap-1.5 overflow-y-auto overflow-x-hidden rounded-xl border border-border bg-tint/[0.02] p-1.5">
        {all.map((path) => {
          const g = grantOf(path);
          const isSub = path.includes('/');
          const expanded = openPath === path && !!g;
          const toggle = (p: Perm, on: boolean) => {
            if (!g) return;
            let perms = on ? [...g.perms, p] : g.perms.filter((x) => x !== p);
            // Everything else needs the list; turning the list off hides the folder.
            if (on && p !== 'list' && !perms.includes('list')) perms = ['list', ...perms];
            if (!on && p === 'list') perms = [];
            if (!perms.length && !isSub) return remove(path);
            put({ ...g, perms: [...new Set(perms)] });
          };
          const hidden = !!g && !g.perms.length;
          return (
            <div key={path} className={cn('rounded-lg', isSub && 'ml-5', g && 'bg-selected shadow-[inset_0_0_0_1px_var(--selected-ring)]', hidden && 'bg-danger/[0.06] shadow-[inset_0_0_0_1px_rgba(244,63,94,0.3)]')}>
              <div className="flex min-h-11 items-center gap-3 px-3">
                {isSub ? (
                  <button type="button" className="grid size-[18px] place-items-center text-muted-foreground hover:text-danger-soft" onClick={() => remove(path)} aria-label={`${path} 설정 지우기`}>
                    <X className="size-4" />
                  </button>
                ) : (
                  <Checkbox
                    checked={!!g}
                    onCheckedChange={(c) => {
                      if (c === true) {
                        put({ path, perms: [...DEFAULT_PERMS], ownOnly: false });
                        setOpenPath(path);
                      } else remove(path);
                    }}
                    aria-label={`${path} 사용`}
                  />
                )}
                {hidden ? <EyeOff className="size-4 shrink-0 text-danger-soft" /> : isSub ? <FolderTree className="size-4 shrink-0 text-link" /> : <Folder className="size-4 shrink-0 text-link" />}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm outline-none disabled:cursor-default"
                  disabled={!g}
                  onClick={() => setOpenPath(expanded ? null : path)}
                >
                  <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="break-all font-medium">{isSub ? path.split('/').slice(1).join(' / ') : path}</span>
                    {g && <span className={cn('break-keep text-xs', hidden ? 'text-danger-soft' : 'text-muted-foreground')}>{permSummary(g)}</span>}
                  </span>
                  {g && <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />}
                </button>
              </div>
              {expanded && g && (
                <div className="grid gap-3 border-t border-border/60 px-3 pb-3 pt-3">
                  <div className="flex flex-wrap gap-1.5">
                    {isSub && (
                      <button
                        type="button"
                        onClick={() => put({ ...g, perms: [], ownOnly: false })}
                        className={cn('h-8 rounded-lg border border-border px-2.5 text-xs font-semibold text-text-2 hover:bg-hover', hidden && 'border-danger/60 bg-danger/15 text-danger-soft')}
                      >
                        숨기기
                      </button>
                    )}
                    {PRESETS.map((p) => (
                      <button
                        type="button"
                        key={p.label}
                        onClick={() => put({ ...g, perms: [...p.perms] })}
                        className={cn(
                          'h-8 rounded-lg border border-border px-2.5 text-xs font-semibold text-text-2 hover:bg-hover',
                          sameSet(g.perms, p.perms) && 'border-primary/60 bg-primary/20 text-foreground',
                        )}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {PERM_INFO.map((i) => (
                      <label key={i.perm} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-hover">
                        <Checkbox className="mt-0.5" checked={g.perms.includes(i.perm)} onCheckedChange={(c) => toggle(i.perm, c === true)} />
                        <span className="min-w-0">
                          <span className="block text-[13px] font-medium">{i.label}</span>
                          <span className="block text-[11px] leading-snug text-muted-foreground">{i.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {OWN_ONLY_PERMS.some((p) => g.perms.includes(p)) && (
                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                      <span>
                        <span className="block text-[13px] font-medium">이름 바꾸기·옮기기·삭제는 내가 올린 것만</span>
                        <span className="block text-[11px] text-muted-foreground">켜면 이 사람이 올리거나 만든 파일·폴더만 바꾸고 지울 수 있어요.</span>
                      </span>
                      <Switch checked={g.ownOnly} onCheckedChange={(v) => put({ ...g, ownOnly: v })} />
                    </label>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium">언제까지</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {g.until && g.until < Date.now() ? '기한이 지나서 지금은 적용되지 않아요.' : '고른 날이 끝나면 이 설정이 저절로 꺼져요. 비워 두면 계속이에요.'}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Input
                        type="date"
                        className="h-8 w-[150px]"
                        value={untilToInput(g.until)}
                        onChange={(ev) => put({ ...g, until: inputToUntil(ev.target.value) })}
                        aria-label={`${path} 기한`}
                      />
                      {g.until && (
                        <button type="button" className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-hover" onClick={() => put({ ...g, until: null })} aria-label="기한 없애기">
                          <X className="size-4" />
                        </button>
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setPicking(true)}>
        <Plus /> 하위 폴더 따로 정하기
      </Button>
      <SubfolderPicker
        open={picking}
        onClose={() => setPicking(false)}
        taken={value.map((g) => g.path)}
        onPick={(path) => {
          put({ path, perms: [...DEFAULT_PERMS], ownOnly: false });
          setOpenPath(path);
        }}
      />
    </div>
  );
}
