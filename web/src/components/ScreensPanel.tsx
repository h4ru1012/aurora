import { useMutation, useQuery } from '@tanstack/react-query';
import { Box, Clock, Images, Link2, Search, Trash2, UsersRound } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useGroups } from './AdminGroups';
import { Avatar } from './AppShell';
import { errorMessage } from './dialogs';
import { Skeleton } from './ui/misc';
import { Switch } from './ui/switch';
import { api, type Screen, type User } from '@/lib/api';
import { queryClient } from '@/lib/query';
import { cn } from '@/lib/utils';

const SCREENS: { key: Screen; label: string; desc: string; icon: ReactNode }[] = [
  { key: 'recent', label: '최근 파일', desc: '최근에 올라온 파일. 첫 화면의 카드도 같이 숨겨져요.', icon: <Clock /> },
  { key: 'photos', label: '갤러리', desc: '사진과 영상을 찍은 날짜별로 모아 보는 화면.', icon: <Images /> },
  { key: 'search', label: '검색', desc: '하늘 아래의 검색 칸과 검색 결과.', icon: <Search /> },
  { key: 'container', label: '컨테이너', desc: '회원마다 하나씩 있는 개인 공간. 숨겨도 안의 파일은 지워지지 않아요.', icon: <Box /> },
  { key: 'shares', label: '공유 링크', desc: '내가 만든 링크 목록. 링크를 만드는 권한은 폴더 권한에서 정해요.', icon: <Link2 /> },
  { key: 'trash', label: '휴지통', desc: '지운 파일을 보고 되살리는 화면.', icon: <Trash2 /> },
];
const shown = (hidden: Screen[]) => SCREENS.filter((s) => !hidden.includes(s.key)).map((s) => s.label).join(', ') || '스토리지만';

/** Saves at once, one change after the other (fast taps must not overtake each other). */
function useSave(scope: string, save: (hidden: Screen[] | null) => Promise<unknown>) {
  return useMutation({
    scope: { id: `screens-${scope}` },
    mutationFn: save,
    onError: (e) => toast.error(errorMessage(e)),
    // Waited for: only then is what the server says newer than what was tapped.
    onSettled: () => Promise.all(['admin-users', 'admin-groups', 'admin-settings'].map((k) => queryClient.invalidateQueries({ queryKey: [k] }))),
  });
}

/** What was picked here, until the server's own answer has caught up with it. */
function useLocal(value: Screen[] | null, busy: boolean) {
  const [v, setV] = useState(value);
  const key = JSON.stringify(value);
  useEffect(() => {
    if (!busy) setV(JSON.parse(key) as Screen[] | null);
  }, [key, busy]);
  return [v, setV] as const;
}

/** One group or member: follows the default, or has pages of its own. */
function Row({ id, icon, name, sub, value, follows, followLabel, save }: { id: string; icon: ReactNode; name: string; sub?: string; value: Screen[] | null; follows: Screen[]; followLabel: string; save: (h: Screen[] | null) => Promise<unknown> }) {
  const m = useSave(id, save);
  const [v, setV] = useLocal(value, m.isPending);
  const change = (h: Screen[] | null) => {
    setV(h);
    m.mutate(h);
  };
  return (
    <li className="grid gap-3 p-4" aria-label={name}>
      <div className="flex flex-wrap items-center gap-3">
        {icon}
        <div className="min-w-0 flex-1 basis-[140px]">
          <div className="truncate text-sm font-semibold">
            {name} {sub && <span className="font-normal text-muted-foreground">{sub}</span>}
          </div>
          {!v && <div className="text-xs text-muted-foreground">보이는 화면: {shown(follows)}</div>}
        </div>
        <div className="flex rounded-lg border border-border-strong bg-input p-0.5" role="group" aria-label="화면 정하기">
          {(
            [
              [false, followLabel],
              [true, '직접 고르기'],
            ] as const
          ).map(([own, text]) => (
            <button
              key={text}
              type="button"
              aria-pressed={!!v === own}
              onClick={() => !!v !== own && change(own ? follows : null)}
              className={cn('h-8 rounded-md px-3 text-[13px] font-semibold text-muted-foreground hover:text-foreground', !!v === own && 'bg-background text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.14)]')}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      {v && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SCREENS.map((s) => (
            <label key={s.key} className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-[13px] hover:bg-hover">
              <span className="min-w-0 flex-1 truncate">{s.label}</span>
              <Switch checked={!v.includes(s.key)} onCheckedChange={(on) => change(on ? v.filter((x) => x !== s.key) : [...v, s.key])} aria-label={`${name}: ${s.label}`} />
            </label>
          ))}
        </div>
      )}
    </li>
  );
}

function Card({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <section className="glass overflow-hidden rounded-2xl">
      <div className="border-b border-border p-4">
        <h2 className="text-[15px] font-bold">{title}</h2>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{desc}</p>
      </div>
      {children}
    </section>
  );
}

/** 관리 → 화면 권한: which pages members get: everyone, one group, one member. */
export function ScreensPanel() {
  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: () => api.get<{ settings: { hiddenScreens: Screen[] } }>('/api/admin/settings') });
  const users = useQuery({ queryKey: ['admin-users'], queryFn: () => api.get<{ users: User[] }>('/api/admin/users') });
  const groups = useGroups();
  const all = useSave('all', (h) => api.patch('/api/admin/settings', { hiddenScreens: h ?? [] }));
  const [def, setDef] = useLocal(settings.data?.settings.hiddenScreens ?? null, all.isPending);
  const failed = settings.error ?? users.error ?? groups.error;
  if (failed && !(def && users.data && groups.data)) return <p className="glass rounded-2xl p-6 text-sm text-danger-soft">{errorMessage(failed)}</p>;
  if (!def || !users.data || !groups.data) return <Skeleton className="h-[420px] rounded-2xl" />;
  const members = users.data.users.filter((u) => u.role !== 'admin' && u.status !== 'pending');
  return (
    <div className="grid max-w-[860px] gap-4">
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        회원에게 보일 화면을 골라요. 누르면 바로 저장돼요. 끈 화면은 메뉴에서 사라지고 주소로도 못 열어요. 스토리지와 내 정보는 늘 보이고, 관리자는 모든 화면을 봐요.
      </p>
      <Card title="모든 회원" desc="따로 정하지 않은 회원은 모두 이대로 보여요.">
        <ul className="divide-y divide-border">
          {SCREENS.map((s) => (
            <li key={s.key}>
              <label className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-hover [&_svg]:size-[18px]">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-link">{s.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{s.label}</span>
                  <span className="block text-xs text-muted-foreground">{s.desc}</span>
                </span>
                <Switch
                  checked={!def.includes(s.key)}
                  onCheckedChange={(on) => {
                    const h = on ? def.filter((x) => x !== s.key) : [...def, s.key];
                    setDef(h);
                    all.mutate(h);
                  }}
                  aria-label={`모든 회원: ${s.label}`}
                />
              </label>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="그룹마다" desc="'직접 고르기'를 누르면 이 그룹의 회원은 위와 다르게 보여요. 그런 그룹 여러 개에 들어 있으면 한 곳에서라도 켠 화면이 보여요.">
        <ul className="divide-y divide-border">
          {groups.data.groups.map((g) => (
            <Row
              key={g.id}
              id={`g${g.id}`}
              icon={
                <span className="grid size-9 place-items-center rounded-xl bg-primary/15 text-link">
                  <UsersRound className="size-[18px]" />
                </span>
              }
              name={g.name}
              sub={`${g.members.length}명`}
              value={g.hiddenScreens}
              follows={def}
              followLabel="모든 회원과 같게"
              save={(h) => api.patch(`/api/admin/groups/${g.id}`, { hiddenScreens: h })}
            />
          ))}
          {!groups.data.groups.length && <li className="p-4 text-sm text-muted-foreground">그룹이 아직 없어요. 회원 → 그룹에서 만들 수 있어요.</li>}
        </ul>
      </Card>
      <Card title="회원마다" desc="한 사람만 다르게 정해요. 여기서 고른 것이 그룹보다 먼저예요.">
        <ul className="divide-y divide-border">
          {members.map((u) => (
            <Row
              key={u.id}
              id={`u${u.id}`}
              icon={<Avatar name={u.name} />}
              name={u.name}
              sub={`@${u.username}`}
              value={u.hiddenScreensSet ?? null}
              follows={u.hiddenScreens ?? []}
              followLabel="따로 안 정함"
              save={(h) => api.patch(`/api/admin/users/${u.id}`, { hiddenScreens: h })}
            />
          ))}
          {!members.length && <li className="p-4 text-sm text-muted-foreground">회원이 아직 없어요.</li>}
        </ul>
      </Card>
    </div>
  );
}
