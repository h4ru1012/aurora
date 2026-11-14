import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Folder } from 'lucide-react';
import { useState } from 'react';
import { api, type Grant, type Perm } from '@/lib/api';
import { DEFAULT_PERMS, PERM_INFO, permSummary, PRESETS } from '@/lib/perms';
import { cn } from '@/lib/utils';
import { Checkbox } from './ui/checkbox';
import { Switch } from './ui/switch';

const sameSet = (a: Perm[], b: Perm[]) => a.length === b.length && a.every((p) => b.includes(p));

/** Which folders a member gets and what they may do in each. */
export function GrantEditor({ value, onChange }: { value: Grant[]; onChange: (v: Grant[]) => void }) {
  const { data } = useQuery({ queryKey: ['admin-folders'], queryFn: () => api.get<{ folders: string[] }>('/api/admin/folders') });
  const [openPath, setOpenPath] = useState<string | null>(null);
  const all = [...new Set([...(data?.folders ?? []), ...value.map((g) => g.path)])];
  if (!all.length) return <p className="text-sm text-muted-foreground">NAS 에 폴더가 아직 없어요.</p>;

  const grantOf = (path: string) => value.find((g) => g.path === path);
  const put = (g: Grant) => onChange([...value.filter((x) => x.path !== g.path), g]);
  const remove = (path: string) => onChange(value.filter((x) => x.path !== path));

  return (
    <div className="grid max-h-[min(460px,60dvh)] gap-1.5 overflow-y-auto rounded-xl border border-border bg-white/[0.02] p-1.5">
      {all.map((path) => {
        const g = grantOf(path);
        const expanded = openPath === path && !!g;
        const toggle = (p: Perm, on: boolean) => {
          if (!g) return;
          let perms = on ? [...g.perms, p] : g.perms.filter((x) => x !== p);
          // Everything else needs the list; turning the list off turns the folder off.
          if (on && p !== 'list' && !perms.includes('list')) perms = ['list', ...perms];
          if (!on && p === 'list') return remove(path);
          put({ ...g, perms: [...new Set(perms)] });
        };
        return (
          <div key={path} className={cn('rounded-lg', g && 'bg-selected shadow-[inset_0_0_0_1px_var(--selected-ring)]')}>
            <div className="flex min-h-11 items-center gap-3 px-3">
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
              <Folder className="size-4 shrink-0 text-link" />
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm outline-none disabled:cursor-default"
                disabled={!g}
                onClick={() => setOpenPath(expanded ? null : path)}
              >
                <span className="truncate font-medium">{path}</span>
                {g && <span className="truncate text-xs text-muted-foreground">{permSummary(g)}</span>}
                {g && <ChevronDown className={cn('ml-auto size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />}
              </button>
            </div>
            {expanded && g && (
              <div className="grid gap-3 border-t border-border/60 px-3 pb-3 pt-3">
                <div className="flex flex-wrap gap-1.5">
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
                {(g.perms.includes('edit') || g.perms.includes('delete')) && (
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                    <span>
                      <span className="block text-[13px] font-medium">수정·삭제는 내가 올린 것만</span>
                      <span className="block text-[11px] text-muted-foreground">켜면 이 사람이 올리거나 만든 파일·폴더만 고치고 지울 수 있어요.</span>
                    </span>
                    <Switch checked={g.ownOnly} onCheckedChange={(v) => put({ ...g, ownOnly: v })} />
                  </label>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
