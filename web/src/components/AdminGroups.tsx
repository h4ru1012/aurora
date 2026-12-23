import { useMutation, useQuery } from '@tanstack/react-query';
import { FolderLock, Pencil, Plus, Trash2, Users, UsersRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Avatar } from './AppShell';
import { ConfirmDialog, errorMessage, NameDialog } from './dialogs';
import { GrantEditor } from './GrantEditor';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input, Label } from './ui/input';
import { EmptyState, Skeleton } from './ui/misc';
import { api, type Grant, type GroupInfo, type User } from '@/lib/api';
import { permSummary } from '@/lib/perms';
import { queryClient } from '@/lib/query';
import { cn, formatBytes } from '@/lib/utils';

const refresh = () => {
  void queryClient.invalidateQueries({ queryKey: ['admin-groups'] });
  void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
};

export function useGroups() {
  return useQuery({ queryKey: ['admin-groups'], queryFn: () => api.get<{ groups: GroupInfo[] }>('/api/admin/groups') });
}

/** Tick boxes for groups (member's groups, invite's groups). */
export function GroupPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const { data } = useGroups();
  if (!data?.groups.length) return <p className="text-sm text-muted-foreground">그룹이 아직 없어요. 회원 관리 → 그룹 탭에서 만들 수 있어요.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {data.groups.map((g) => {
        const on = value.includes(g.id);
        return (
          <label key={g.id} className={cn('flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-hover', on && 'border-primary/50 bg-selected')}>
            <Checkbox checked={on} onCheckedChange={(c) => onChange(c === true ? [...value, g.id] : value.filter((x) => x !== g.id))} />
            {g.name}
          </label>
        );
      })}
    </div>
  );
}

/** Member → 그룹. */
export function MemberGroupsDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => setIds(user?.groups?.map((g) => g.id) ?? []), [user]);
  const save = useMutation({
    mutationFn: () => api.patch(`/api/admin/users/${user!.id}`, { groups: ids }),
    onSuccess: () => {
      toast.success('그룹을 바꿨어요.');
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user?.name} 님의 그룹</DialogTitle>
          <DialogDescription>그룹의 폴더 권한을 함께 받아요. 이 사람에게 따로 정한 폴더 권한이 있으면 그게 우선이에요.</DialogDescription>
        </DialogHeader>
        <GroupPicker value={ids} onChange={setIds} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const GB = 1024 ** 3;
const toGB = (b: number | null | undefined) => (b ? String(+(b / GB).toFixed(3)) : '');

const MBs = 1024 * 1024;
type SpeedMode = 'default' | 'none' | 'set';
const speedMode = (b: number | null | undefined): SpeedMode => (b === null || b === undefined ? 'default' : b === 0 ? 'none' : 'set');

/** Digits and one point. ("1.2.3" is no number and would have been saved as "no limit".) */
const decimal = (v: string) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/^\./, '0.');

function SpeedRow({ label, mode, value, onMode, onValue }: { label: string; mode: SpeedMode; value: string; onMode: (m: SpeedMode) => void; onValue: (v: string) => void }) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ['default', '기본값 따르기'],
            ['none', '제한 없음'],
            ['set', '직접 정하기'],
          ] as const
        ).map(([m, text]) => (
          <button
            type="button"
            key={m}
            onClick={() => onMode(m)}
            className={cn('h-9 rounded-lg border border-border px-3 text-[13px] font-semibold text-text-2 hover:bg-hover', mode === m && 'border-primary/50 bg-selected text-foreground')}
          >
            {text}
          </button>
        ))}
        {mode === 'set' && (
          <span className="flex items-center gap-2">
            <Input inputMode="decimal" value={value} onChange={(e) => onValue(decimal(e.target.value))} className="h-9 w-24 text-right" autoFocus />
            <span className="text-sm text-muted-foreground">MB/s</span>
          </span>
        )}
      </div>
    </div>
  );
}

/** Member → 용량·속도 제한. */
export function LimitsDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const [down, setDown] = useState('');
  const [up, setUp] = useState('');
  const [box, setBox] = useState('');
  const [dMode, setDMode] = useState<SpeedMode>('default');
  const [uMode, setUMode] = useState<SpeedMode>('default');
  const [dSpeed, setDSpeed] = useState('');
  const [uSpeed, setUSpeed] = useState('');
  useEffect(() => {
    setDown(toGB(user?.downloadDaily));
    setUp(toGB(user?.uploadQuota));
    setBox(user?.containerQuotaSet === 0 ? '0' : toGB(user?.containerQuotaSet));
    setDMode(speedMode(user?.speedDown));
    setUMode(speedMode(user?.speedUp));
    setDSpeed(user?.speedDown ? String(+(user.speedDown / MBs).toFixed(2)) : '');
    setUSpeed(user?.speedUp ? String(+(user.speedUp / MBs).toFixed(2)) : '');
  }, [user]);
  // Admins aren't limited in speed or amount; only their 컨테이너 has a size.
  const adminOnly = user?.role === 'admin';
  const speedValue = (m: SpeedMode, v: string) => (m === 'default' ? null : m === 'none' ? 0 : Number(v) || null);
  /** What was typed but is no amount. It must not be saved as "no limit". */
  const wrong = () => {
    const half = (v: string) => v.trim().endsWith('.');
    if (half(box) || (!adminOnly && (half(down) || half(up)))) return '숫자를 끝까지 적어 주세요. 예: 1.5';
    if (adminOnly) return null;
    if ([down, up].some((v) => v.trim() && !Number(v))) return '0 은 넣을 수 없어요. 제한이 없으면 비워 두세요.';
    if ((dMode === 'set' && !Number(dSpeed)) || (uMode === 'set' && !Number(uSpeed))) return '속도를 숫자로 적거나 다른 것을 골라 주세요.';
    return null;
  };
  const save = useMutation({
    mutationFn: () =>
      api.patch(
        `/api/admin/users/${user!.id}`,
        adminOnly
          ? { containerQuotaGB: box.trim() ? Number(box) : null }
          : {
              downloadDailyGB: down.trim() ? Number(down) : null,
              uploadQuotaGB: up.trim() ? Number(up) : null,
              containerQuotaGB: box.trim() ? Number(box) : null,
              speedDownMBps: speedValue(dMode, dSpeed),
              speedUpMBps: speedValue(uMode, uSpeed),
            },
      ),
    onSuccess: () => {
      toast.success('제한을 바꿨어요.');
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = () => {
    const no = wrong();
    if (no) toast.error(no);
    else save.mutate();
  };
  const num = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(decimal(e.target.value));
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user?.name} 님의 {adminOnly ? '컨테이너 용량' : '용량·속도 제한'}</DialogTitle>
          <DialogDescription>{adminOnly ? '관리자는 다운로드·업로드·속도 제한을 받지 않아요. 컨테이너 크기만 정할 수 있어요.' : '비워 두면 제한이 없어요. 관리자에게는 적용되지 않아요.'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className={cn('grid gap-2', adminOnly && 'hidden')}>
            <Label>하루에 내려받을 수 있는 양</Label>
            <div className="flex items-center gap-2">
              <Input inputMode="decimal" value={down} onChange={num(setDown)} placeholder="제한 없음" className="h-11 w-36" />
              <span className="text-sm text-muted-foreground">GB / 하루 (한국 시간 자정에 다시 채워져요)</span>
            </div>
            <p className="text-xs text-muted-foreground">파일 내려받기와 zip 합계예요. 미리보기·재생은 세지 않아요.</p>
          </div>
          <div className={cn('grid gap-2', adminOnly && 'hidden')}>
            <Label>올릴 수 있는 양 (할당량)</Label>
            <div className="flex items-center gap-2">
              <Input inputMode="decimal" value={up} onChange={num(setUp)} placeholder="제한 없음" className="h-11 w-36" />
              <span className="text-sm text-muted-foreground">GB (이 사람이 올린 파일 합계)</span>
            </div>
            <p className="text-xs text-muted-foreground">지운 파일은 세지 않아요.</p>
          </div>
          <div className="grid gap-2">
            <Label>컨테이너 용량</Label>
            <div className="flex items-center gap-2">
              <Input inputMode="decimal" value={box} onChange={num(setBox)} placeholder={user?.top ? '제한 없음' : '16 (기본값)'} className="h-11 w-36" />
              <span className="text-sm text-muted-foreground">GB (이 사람만 쓰는 폴더의 크기)</span>
            </div>
            <p className="text-xs text-muted-foreground">{user?.top ? '최고관리자는 비워 두면 제한이 없어요. 숫자를 적으면 그만큼으로 제한돼요.' : '비워 두면 16GB 예요. 0 을 적으면 제한이 없어요.'}</p>
          </div>
          <div className={cn('grid gap-4 border-t border-border pt-4', adminOnly && 'hidden')}>
            <SpeedRow label="다운로드 속도" mode={dMode} value={dSpeed} onMode={setDMode} onValue={setDSpeed} />
            <SpeedRow label="업로드 속도" mode={uMode} value={uSpeed} onMode={setUMode} onValue={setUSpeed} />
            <p className="text-xs text-muted-foreground">'기본값 따르기'는 관리 → 설정 → 속도 제한을 따라요.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" disabled={save.isPending} onClick={submit}>
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function limitSummary(u: User): string | null {
  const sp = (b: number | null | undefined, what: string) => (b === 0 ? `${what} 무제한` : b ? `${what} ${+(b / 1024 / 1024).toFixed(2)} MB/s` : '');
  const parts = [
    u.downloadDaily ? `하루 ${formatBytes(u.downloadDaily, 0)}` : '',
    u.uploadQuota ? `올리기 ${formatBytes(u.uploadQuota, 0)}` : '',
    u.containerQuotaSet === 0 ? '컨테이너 무제한' : u.containerQuotaSet ? `컨테이너 ${formatBytes(u.containerQuotaSet, 0)}` : '',
    sp(u.speedDown, '↓'),
    sp(u.speedUp, '↑'),
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

function GroupMembersDialog({ group, onClose }: { group: GroupInfo | null; onClose: () => void }) {
  const { data } = useQuery({ queryKey: ['admin-users'], queryFn: () => api.get<{ users: User[] }>('/api/admin/users') });
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => setIds(group?.members ?? []), [group]);
  const members = (data?.users ?? []).filter((u) => u.role !== 'admin' && u.status !== 'pending');
  const save = useMutation({
    mutationFn: () => api.patch(`/api/admin/groups/${group!.id}`, { members: ids }),
    onSuccess: () => {
      toast.success('그룹 회원을 바꿨어요.');
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={!!group} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>'{group?.name}' 회원</DialogTitle>
          <DialogDescription>관리자는 원래 모든 권한이 있어서 목록에 없어요.</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[50dvh] gap-1 overflow-y-auto rounded-xl border border-border bg-tint/[0.02] p-1.5">
          {members.map((u) => {
            const on = ids.includes(u.id);
            return (
              <label key={u.id} className={cn('flex h-12 cursor-pointer items-center gap-3 rounded-lg px-3 hover:bg-hover', on && 'bg-selected')}>
                <Checkbox checked={on} onCheckedChange={(c) => setIds(c === true ? [...ids, u.id] : ids.filter((x) => x !== u.id))} />
                <Avatar name={u.name} className="size-7 text-xs" />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {u.name} <span className="text-muted-foreground">@{u.username}</span>
                </span>
              </label>
            );
          })}
          {!members.length && <p className="p-3 text-sm text-muted-foreground">회원이 아직 없어요.</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GroupFoldersDialog({ group, onClose }: { group: GroupInfo | null; onClose: () => void }) {
  const [folders, setFolders] = useState<Grant[]>([]);
  useEffect(() => setFolders(group?.folders ?? []), [group]);
  const save = useMutation({
    mutationFn: () => api.patch(`/api/admin/groups/${group!.id}`, { folders }),
    onSuccess: () => {
      toast.success('그룹 폴더 권한을 바꿨어요.');
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={!!group} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[760px]">
        <DialogHeader>
          <DialogTitle>'{group?.name}' 폴더 권한</DialogTitle>
          <DialogDescription>이 그룹의 모든 회원이 받는 권한이에요. 여러 그룹에 속하면 권한이 합쳐져요.</DialogDescription>
        </DialogHeader>
        <GrantEditor value={folders} onChange={setFolders} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 회원 관리 → 그룹 tab. */
export function GroupsPanel() {
  const { data, isLoading } = useGroups();
  const { data: usersData } = useQuery({ queryKey: ['admin-users'], queryFn: () => api.get<{ users: User[] }>('/api/admin/users') });
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<GroupInfo | null>(null);
  const [membersOf, setMembersOf] = useState<GroupInfo | null>(null);
  const [foldersOf, setFoldersOf] = useState<GroupInfo | null>(null);
  const [deleting, setDeleting] = useState<GroupInfo | null>(null);
  const nameOf = (id: number) => usersData?.users.find((u) => u.id === id)?.name ?? '?';

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-muted-foreground">그룹에 폴더 권한을 주고 회원을 넣으면, 사람마다 하나씩 정하지 않아도 돼요.</p>
        <Button variant="glass" onClick={() => setCreating(true)}>
          <Plus /> 그룹 만들기
        </Button>
      </div>
      {isLoading ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : !data?.groups.length ? (
        <div className="glass rounded-2xl">
          <EmptyState icon={<UsersRound />} title="그룹이 없어요.">
            예: '가족'은 사진 내려받기까지, '친구'는 영상 보기만.
          </EmptyState>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {data.groups.map((g) => (
            <li key={g.id} className="glass grid gap-3 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-xl bg-primary/15 text-link">
                  <UsersRound className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold">{g.name}</span>
                <Button variant="ghost" size="icon-sm" onClick={() => setRenaming(g)}>
                  <Pencil />
                  <span className="sr-only">이름 바꾸기</span>
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => setDeleting(g)}>
                  <Trash2 />
                  <span className="sr-only">지우기</span>
                </Button>
              </div>
              <div className="grid gap-1.5 text-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">회원</span>
                  {g.members.length ? (
                    g.members.map((id) => (
                      <span key={id} className="rounded-md border border-border bg-tint/[0.04] px-2 py-0.5 text-xs">
                        {nameOf(id)}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">없음</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">폴더</span>
                  {g.folders.length ? (
                    g.folders.map((f) => (
                      <span key={f.path} className={cn('rounded-md border border-border bg-tint/[0.04] px-2 py-0.5 text-xs', !f.perms.length && 'border-danger/30 text-danger-soft')}>
                        {f.path} <span className="text-muted-foreground">· {permSummary(f)}</span>
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">없음</span>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="glass" size="sm" onClick={() => setMembersOf(g)}>
                  <Users /> 회원
                </Button>
                <Button variant="glass" size="sm" onClick={() => setFoldersOf(g)}>
                  <FolderLock /> 폴더 권한
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <NameDialog
        open={creating}
        onOpenChange={setCreating}
        title="그룹 만들기"
        label="그룹 이름"
        submitLabel="만들기"
        onSubmit={async (name) => {
          await api.post('/api/admin/groups', { name });
          refresh();
        }}
      />
      <NameDialog
        open={!!renaming}
        onOpenChange={(o) => !o && setRenaming(null)}
        title="그룹 이름 바꾸기"
        label="새 이름"
        initial={renaming?.name ?? ''}
        submitLabel="바꾸기"
        onSubmit={async (name) => {
          await api.patch(`/api/admin/groups/${renaming!.id}`, { name });
          refresh();
        }}
      />
      <GroupMembersDialog group={membersOf} onClose={() => setMembersOf(null)} />
      <GroupFoldersDialog group={foldersOf} onClose={() => setFoldersOf(null)} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`'${deleting?.name}' 그룹을 지울까요?`}
        description="회원들은 이 그룹에서 받던 권한을 잃어요. 회원 계정은 그대로예요."
        confirmLabel="지우기"
        danger
        onConfirm={async () => {
          await api.del(`/api/admin/groups/${deleting!.id}`);
          refresh();
        }}
      />
    </div>
  );
}


