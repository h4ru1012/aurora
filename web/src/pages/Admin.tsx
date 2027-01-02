import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Gauge,
  UsersRound,
  Check,
  Copy,
  Download,
  FolderLock,
  KeyRound,
  Link2,
  MoreVertical,
  Plus,
  ShieldCheck,
  ShieldOff,
  Ticket,
  Trash2,
  UserCheck,
  UserX,
  Users,
  Hourglass,
  MessageCircle,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar } from '@/components/AppShell';
import { ConfirmDialog, copyText, errorMessage } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input, Label } from '@/components/ui/input';
import { CountUp, Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, type Grant, type Invite, type User } from '@/lib/api';
import { queryClient, useMe, useUser } from '@/lib/query';
import { cn, formatBytes, formatDate, roleLabel } from '@/lib/utils';
import { Ago } from '@/components/Ago';
import { Tooltip } from '@/components/ui/tooltip';
import { GrantEditor } from '@/components/GrantEditor';
import { permSummary } from '@/lib/perms';
import { discordName } from '@/components/Discord';
import { GroupPicker, GroupsPanel, LimitsDialog, limitSummary, MemberGroupsDialog } from '@/components/AdminGroups';

interface Stats {
  members: number;
  pending: number;
  downloadsToday: number;
  bytesToday: number;
  activeShares: number;
}

const refresh = () => {
  void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
  void queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
  void queryClient.invalidateQueries({ queryKey: ['admin-invites'] });
};

function StatCard({ icon, label, value, sub, tone }: { icon: ReactNode; label: string; value: ReactNode; sub?: string; tone: string }) {
  return (
    <div className="hover-lift hover-pop glass rounded-2xl p-5">
      <div className={cn('pop-icon mb-4 grid size-10 place-items-center rounded-xl [&_svg]:size-[18px]', tone)}>{icon}</div>
      <div className="tabular text-[28px] font-bold leading-none tracking-tight">{typeof value === 'number' ? <CountUp value={value} /> : value}</div>
      <div className="mt-2 text-[13px] text-muted-foreground">
        {label}
        {sub && <span className="text-muted-foreground/70"> · {sub}</span>}
      </div>
    </div>
  );
}

function useFolders() {
  return useQuery({ queryKey: ['admin-folders'], queryFn: () => api.get<{ folders: string[] }>('/api/admin/folders') });
}

function FolderPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { data } = useFolders();
  const all = [...new Set([...(data?.folders ?? []), ...value])];
  if (!all.length) return <p className="text-sm text-muted-foreground">NAS 에 폴더가 아직 없어요.</p>;
  return (
    <div className="grid max-h-[260px] gap-1 overflow-y-auto rounded-xl border border-border bg-tint/[0.02] p-1.5">
      {all.map((f) => {
        const on = value.includes(f);
        return (
          <label key={f} className={cn('flex h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm hover:bg-hover', on && 'bg-selected')}>
            <Checkbox checked={on} onCheckedChange={(c) => onChange(c === true ? [...value, f] : value.filter((x) => x !== f))} />
            <span className="truncate">{f}</span>
          </label>
        );
      })}
    </div>
  );
}

function FoldersDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const [folders, setFolders] = useState<Grant[]>([]);
  useEffect(() => setFolders(user?.folders ?? []), [user]);
  const save = useMutation({
    mutationFn: () => api.patch(`/api/admin/users/${user!.id}`, { folders }),
    onSuccess: () => {
      toast.success('폴더 권한을 바꿨어요.');
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[760px]">
        <DialogHeader>
          <DialogTitle>{user?.name} 님의 폴더 권한</DialogTitle>
          <DialogDescription>폴더를 고르고, 폴더 이름을 눌러 그 안에서 할 수 있는 일을 정해요. 하위 폴더도 똑같이 적용돼요.</DialogDescription>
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

function ApproveDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const [folders, setFolders] = useState<Grant[]>([]);
  useEffect(() => setFolders(user?.folders ?? []), [user]);
  const [groupIds, setGroupIds] = useState<number[]>([]);
  useEffect(() => setGroupIds(user?.groups?.map((g) => g.id) ?? []), [user]);
  const approve = useMutation({
    mutationFn: () => api.patch(`/api/admin/users/${user!.id}`, { status: 'active', folders, groups: groupIds }),
    onSuccess: () => {
      toast.success(`${user?.name} 님을 승인했어요.`);
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[760px]">
        <DialogHeader>
          <DialogTitle>{user?.name} 님 승인</DialogTitle>
          <DialogDescription>
            볼 수 있게 할 폴더와 권한을 골라 주세요. 나중에 바꿀 수 있어요.
            {user?.inviteCode && ` 초대 코드(${user.inviteCode})에 정해 둔 폴더가 미리 골라져 있어요.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label>그룹</Label>
          <GroupPicker value={groupIds} onChange={setGroupIds} />
        </div>
        <GrantEditor value={folders} onChange={setFolders} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="ok" disabled={approve.isPending} onClick={() => approve.mutate()}>
            <Check /> 승인
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PasswordDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const [pw, setPw] = useState('');
  const [keys, setKeys] = useState(true);
  useEffect(() => (setPw(''), setKeys(true)), [user]);
  const passkeys = user?.passkeys ?? 0;
  const save = useMutation({
    mutationFn: () => api.patch(`/api/admin/users/${user!.id}`, { password: pw, removePasskeys: passkeys > 0 && keys }),
    onSuccess: () => {
      refresh();
      toast.success('비밀번호를 바꿨어요. 그 회원은 다시 로그인해야 해요.');
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user?.name} 님 비밀번호 새로 정하기</DialogTitle>
          <DialogDescription>새 비밀번호를 회원에게 직접 알려 주세요.</DialogDescription>
        </DialogHeader>
        <Input type="text" autoComplete="off" placeholder="8자 이상" value={pw} onChange={(e) => setPw(e.target.value)} />
        {passkeys > 0 && (
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <Checkbox className="mt-0.5" checked={keys} onCheckedChange={(c) => setKeys(c === true)} />
            <span>
              패스키 {passkeys}개도 지우기
              <span className="mt-0.5 block text-[13px] text-muted-foreground">남겨 두면 그 기기로는 새 비밀번호 없이도 들어올 수 있어요. 다른 사람이 들어온 것 같으면 지워 주세요.</span>
            </span>
          </label>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" disabled={save.isPending || pw.length < 8} onClick={() => save.mutate()}>
            바꾸기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [days, setDays] = useState<number | null>(7);
  const [maxUses, setMaxUses] = useState(1);
  const [folders, setFolders] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<number[]>([]);
  const [created, setCreated] = useState<Invite | null>(null);
  useEffect(() => {
    if (open) {
      setCreated(null);
      setFolders([]);
      setGroupIds([]);
      setDays(7);
      setMaxUses(1);
    }
  }, [open]);
  const create = useMutation({
    mutationFn: () => api.post<{ invite: Invite }>('/api/admin/invites', { days, maxUses, folders, groups: groupIds }),
    onSuccess: (r) => {
      setCreated(r.invite);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle>초대 코드 만들기</DialogTitle>
          <DialogDescription>이 코드가 있으면 가입 신청을 할 수 있어요. 들어오려면 내가 승인해야 하고, 고른 폴더는 승인할 때 미리 골라져 있어요.</DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="grid gap-4">
            <div className="grid place-items-center gap-2 rounded-2xl border border-dashed border-primary/40 bg-selected px-4 py-6">
              <span className="font-mono text-xl font-bold tracking-widest">{created.code}</span>
              <span className="text-xs text-muted-foreground">
                {created.maxUses}명까지 · {created.expiresAt ? `${formatDate(created.expiresAt)}까지` : '기한 없음'}
              </span>
            </div>
            <Button variant="primary" onClick={() => void copyText(created.code, '초대 코드')}>
              <Copy /> 코드 복사
            </Button>
          </div>
        ) : (
          <div className="grid gap-5">
            <div className="grid gap-2">
              <Label>유효 기간</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 7, 30, null].map((d) => (
                  <button
                    key={String(d)}
                    onClick={() => setDays(d)}
                    className={cn('h-10 rounded-lg border border-border text-[13px] font-semibold text-text-2 hover:bg-hover', days === d && 'border-primary/50 bg-selected text-foreground')}
                  >
                    {d ? `${d}일` : '무기한'}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-2">
              <Label>쓸 수 있는 사람 수</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 3, 5, 10].map((n) => (
                  <button
                    key={n}
                    onClick={() => setMaxUses(n)}
                    className={cn('h-10 rounded-lg border border-border text-[13px] font-semibold text-text-2 hover:bg-hover', maxUses === n && 'border-primary/50 bg-selected text-foreground')}
                  >
                    {n}명
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-2">
              <Label>가입하면 볼 수 있는 폴더</Label>
              <FolderPicker value={folders} onChange={setFolders} />
            </div>
            <div className="grid gap-2">
              <Label>가입하면 들어갈 그룹</Label>
              <GroupPicker value={groupIds} onChange={setGroupIds} />
            </div>
            <Button variant="primary" disabled={create.isPending} onClick={() => create.mutate()}>
              <Ticket /> 만들기
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function InviteList() {
  const { data } = useQuery({ queryKey: ['admin-invites'], queryFn: () => api.get<{ invites: Invite[] }>('/api/admin/invites') });
  const del = useMutation({ mutationFn: (code: string) => api.del(`/api/admin/invites/${encodeURIComponent(code)}`), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });
  if (!data?.invites.length) return <div className="glass rounded-2xl"><EmptyState icon={<Ticket />} title="만든 초대 코드가 없어요." /></div>;
  return (
    <ul className="stagger glass divide-y divide-border/60 overflow-hidden rounded-2xl">
      {data.invites.map((i) => {
        const expired = (i.expiresAt && i.expiresAt < Date.now()) || i.uses >= i.maxUses;
        return (
          <li key={i.code} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className={cn('font-mono text-sm font-semibold tracking-wider', expired && 'text-muted-foreground line-through')}>{i.code}</span>
            <Badge tone={expired ? 'muted' : 'violet'}>
              {i.uses}/{i.maxUses}명
            </Badge>
            <span className="text-xs text-muted-foreground">{i.expiresAt ? `${formatDate(i.expiresAt)}까지` : '기한 없음'}</span>
            {!!i.folders.length && <span className="truncate text-xs text-muted-foreground">· {i.folders.join(', ')}</span>}
            {!!i.groups?.length && <span className="truncate text-xs text-link">· 그룹 {i.groups.map((g) => g.name).join(', ')}</span>}
            {!!i.usedBy.length && (
              <span className="flex w-full flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                쓴 사람:
                {i.usedBy.map((u) => (
                  <span key={`${u.username}-${u.usedAt}`} className="inline-flex items-center gap-1 rounded-md border border-border bg-tint/[0.04] px-1.5 py-0.5 text-text-2" title={new Date(u.usedAt).toLocaleString('ko-KR')}>
                    {u.name} <span className="text-muted-foreground">@{u.username}</span>
                    <span className={u.status === 'active' ? 'text-ok-soft' : u.status === 'pending' ? 'text-warn-soft' : u.status === 'rejected' ? 'text-danger-soft' : 'text-muted-foreground'}>
                      · {u.status === 'active' ? '승인됨' : u.status === 'pending' ? '대기' : u.status === 'disabled' ? '정지' : u.status === 'rejected' ? '거부' : '삭제됨'}
                    </span>
                  </span>
                ))}
              </span>
            )}
            <span className="ml-auto flex gap-1">
              {!expired && (
                <Button variant="ghost" size="icon-sm" onClick={() => void copyText(i.code, '초대 코드')}>
                  <Copy />
                  <span className="sr-only">복사</span>
                </Button>
              )}
              <Button variant="ghost" size="icon-sm" onClick={() => del.mutate(i.code)}>
                <X />
                <span className="sr-only">지우기</span>
              </Button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** 관리 → 회원: people waiting, members, groups, invite codes. */
export function MembersPanel() {
  const me = useUser();
  // Only when e-mails must be confirmed does an unconfirmed one hold back approval (the server's rule too).
  const mustConfirm = !!useMe().data?.emailRequired;
  const { data: stats } = useQuery({ queryKey: ['admin-stats'], queryFn: () => api.get<Stats>('/api/admin/stats'), refetchInterval: 30_000 });
  const { data, isLoading } = useQuery({ queryKey: ['admin-users'], queryFn: () => api.get<{ users: User[] }>('/api/admin/users') });
  const [invite, setInvite] = useState(false);
  const [approve, setApprove] = useState<User | null>(null);
  const [foldersOf, setFoldersOf] = useState<User | null>(null);
  const [pwOf, setPwOf] = useState<User | null>(null);
  const [groupsOf, setGroupsOf] = useState<User | null>(null);
  const [limitsOf, setLimitsOf] = useState<User | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; description?: string; label: string; run: () => Promise<unknown> } | null>(null);

  const pending = data?.users.filter((u) => u.status === 'pending') ?? [];
  const members = data?.users.filter((u) => u.status !== 'pending') ?? [];
  const patch = (u: User, body: Record<string, unknown>, msg: string) =>
    api
      .patch(`/api/admin/users/${u.id}`, body)
      .then(() => {
        toast.success(msg);
        refresh();
      })
      .catch((e) => toast.error(errorMessage(e)));

  return (
    <div>
      <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard icon={<Users />} label="전체 회원" value={stats?.members ?? '–'} tone="bg-primary/15 text-link" />
        <StatCard icon={<Hourglass />} label="승인 대기" value={stats?.pending ?? '–'} tone="bg-warn/15 text-warn-soft" />
        <StatCard icon={<Download />} label="오늘 다운로드" value={stats?.downloadsToday ?? '–'} sub={stats ? formatBytes(stats.bytesToday) : undefined} tone="bg-accent-2/15 text-accent-2" />
        <StatCard icon={<Link2 />} label="활성 공유 링크" value={stats?.activeShares ?? '–'} tone="bg-ok/15 text-ok-soft" />
      </div>

      {!!pending.length && (
        <section className="mb-8 rounded-2xl border border-warn/25 bg-warn/[0.06] p-4 sm:p-5">
          <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-warn-soft">
            <Hourglass className="size-4" /> 승인을 기다리는 사람 {pending.length}명
          </h2>
          <ul className="stagger grid gap-2">
            {pending.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-black/20 px-3 py-3">
                <Avatar name={u.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{u.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    @{u.username} · <Ago ms={u.createdAt} /> 신청
                  </div>
                  {u.email && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-text-2">
                      {u.email}
                      {u.emailVerified ? <Badge tone="ok">메일 인증됨</Badge> : <Badge tone="warn">메일 인증 전</Badge>}
                    </div>
                  )}
                  {u.discord ? (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-text-2">
                      {discordName(u.discord)} <Badge tone="ok">디스코드 연결됨</Badge>
                    </div>
                  ) : (
                    u.needsDiscord && (
                      <div className="mt-1">
                        <Badge tone="warn">디스코드 연결 전</Badge>
                      </div>
                    )
                  )}
                  {!!u.pastAccounts?.length && <PastAccounts list={u.pastAccounts} />}
                  {u.inviteCode && (
                    <div className="mt-1">
                      <Badge tone="violet">
                        <Ticket className="size-3" /> 초대 코드 {u.inviteCode}
                      </Badge>
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setConfirm({
                        title: `${u.name} 님 가입을 거절할까요?`,
                        description: '신청 기록이 지워져요. 다시 가입 신청할 수 있어요.',
                        label: '거절',
                        run: () => api.del(`/api/admin/users/${u.id}`).then(refresh),
                      })
                    }
                  >
                    거절
                  </Button>
                  <Button
                    variant="ok"
                    size="sm"
                    disabled={(mustConfirm && !!u.email && !u.emailVerified) || !!u.needsDiscord}
                    title={mustConfirm && u.email && !u.emailVerified ? '메일 인증을 해야 승인할 수 있어요' : u.needsDiscord ? '디스코드 계정을 연결해야 승인할 수 있어요' : undefined}
                    onClick={() => setApprove(u)}
                  >
                    <Check /> 승인
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Tabs defaultValue="members">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <TabsList className="inline-grid w-full max-w-[400px]">
            <TabsTrigger value="members">회원 목록</TabsTrigger>
            <TabsTrigger value="groups">그룹</TabsTrigger>
            <TabsTrigger value="invites">초대 코드</TabsTrigger>
          </TabsList>
          <Button variant="primary" className="ml-auto" onClick={() => setInvite(true)}>
            <Plus /> 초대 코드 만들기
          </Button>
        </div>
        <TabsContent value="members" className="outline-none">
          {isLoading ? (
            <Skeleton className="h-64 rounded-2xl" />
          ) : (
            <div className="glass overflow-hidden rounded-2xl">
              <div className="hidden h-11 grid-cols-[minmax(200px,1.4fr)_100px_minmax(180px,1.6fr)_120px_90px_52px] items-center gap-3 border-b border-border px-4 text-xs font-medium text-muted-foreground lg:grid">
                <span>회원</span>
                <span>권한</span>
                <span>볼 수 있는 폴더</span>
                <span>마지막 접속</span>
                <span>상태</span>
                <span />
              </div>
              <ul>
                {members.map((u) => (
                  <li
                    key={u.id}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 border-b border-border/60 px-4 py-3 last:border-b-0 lg:grid-cols-[minmax(200px,1.4fr)_100px_minmax(180px,1.6fr)_120px_90px_52px]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={u.name} />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">
                          {u.name}
                          {u.id === me.id && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(나)</span>}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          @{u.username}
                          {u.email && ` · ${u.email}`}
                        </div>
                        {u.discord ? (
                          <a
                            href={`https://discord.com/users/${u.discord.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-1 truncate text-xs text-link hover:underline"
                            title="디스코드에서 이 사람 프로필 열기"
                          >
                            <MessageCircle className="size-3 shrink-0" /> {discordName(u.discord)}
                          </a>
                        ) : (
                          !u.top && u.status === 'active' && me.discordOn && <div className="text-xs text-muted-foreground">디스코드 연결 전</div>
                        )}
                      </div>
                    </div>
                    <div className="col-start-2 row-start-1 lg:hidden">
                      <MemberMenu u={u} me={me} onFolders={setFoldersOf} onGroups={setGroupsOf} onLimits={setLimitsOf} onPassword={setPwOf} onConfirm={setConfirm} patch={patch} />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 lg:contents">
                      <span>
                        <Badge tone={u.role === 'admin' ? 'violet' : 'muted'}>{roleLabel(u)}</Badge>
                      </span>
                      <span className="flex min-w-0 flex-wrap gap-1">
                        {u.role === 'admin' ? (
                          <span className="text-xs text-muted-foreground">모든 폴더</span>
                        ) : u.folders?.length || u.groups?.length ? (
                          [
                            ...(u.groups ?? []).map((g) => (
                              <span key={`g${g.id}`} className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs text-link">
                                <UsersRound className="size-3" /> {g.name}
                              </span>
                            )),
                            ...(u.folders ?? []).map((f) => (
                            <span key={f.path} className="max-w-[260px] truncate rounded-md border border-border bg-tint/[0.04] px-2 py-0.5 text-xs text-text-2" title={permSummary(f)}>
                              {f.path} <span className="text-muted-foreground">· {permSummary(f)}</span>
                            </span>
                            )),
                            ...(limitSummary(u)
                              ? [
                                  <span key="lim" className="inline-flex items-center gap-1 rounded-md border border-warn/30 bg-warn/10 px-2 py-0.5 text-xs text-warn-soft">
                                    <Gauge className="size-3" /> {limitSummary(u)}
                                  </span>,
                                ]
                              : []),
                          ]
                        ) : (
                          <button className="text-xs text-warn-soft hover:underline" onClick={() => setFoldersOf(u)}>
                            아직 없음 · 정하기
                          </button>
                        )}
                      </span>
                      <span className="tabular text-xs text-muted-foreground lg:text-[13px]">{u.lastSeenAt ? <Ago ms={u.lastSeenAt} /> : '접속 기록 없음'}</span>
                      <span>
                        <Badge tone={u.status === 'active' ? 'ok' : 'danger'}>{u.status === 'active' ? '활성' : '정지'}</Badge>
                      </span>
                    </div>
                    <div className="hidden lg:block">
                      <MemberMenu u={u} me={me} onFolders={setFoldersOf} onGroups={setGroupsOf} onLimits={setLimitsOf} onPassword={setPwOf} onConfirm={setConfirm} patch={patch} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </TabsContent>
        <TabsContent value="groups" className="outline-none">
          <GroupsPanel />
        </TabsContent>
        <TabsContent value="invites" className="outline-none">
          <InviteList />
        </TabsContent>
      </Tabs>

      <InviteDialog open={invite} onOpenChange={setInvite} />
      <ApproveDialog user={approve} onClose={() => setApprove(null)} />
      <FoldersDialog user={foldersOf} onClose={() => setFoldersOf(null)} />
      <PasswordDialog user={pwOf} onClose={() => setPwOf(null)} />
      <MemberGroupsDialog user={groupsOf} onClose={() => setGroupsOf(null)} />
      <LimitsDialog user={limitsOf} onClose={() => setLimitsOf(null)} />
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.title ?? ''}
        description={confirm?.description}
        confirmLabel={confirm?.label ?? ''}
        danger
        onConfirm={() => confirm!.run()}
      />
    </div>
  );
}

function MemberMenu({
  u,
  me,
  onFolders,
  onGroups,
  onLimits,
  onPassword,
  onConfirm,
  patch,
}: {
  u: User;
  me: User;
  onFolders: (u: User) => void;
  onGroups: (u: User) => void;
  onLimits: (u: User) => void;
  onPassword: (u: User) => void;
  onConfirm: (c: { title: string; description?: string; label: string; run: () => Promise<unknown> }) => void;
  patch: (u: User, body: Record<string, unknown>, msg: string) => Promise<unknown>;
}) {
  const self = u.id === me.id;
  const navigate = useNavigate();
  // 최고관리자: only they change that account, and only they make or unmake admins.
  if (!self && (u.top || (u.role === 'admin' && !me.top))) {
    return (
      <Tooltip label={u.top ? '최고관리자 계정은 최고관리자만 바꿀 수 있어요.' : '다른 관리자 계정은 최고관리자만 바꿀 수 있어요.'}>
        <span className="grid size-10 place-items-center text-muted-foreground/50">
          <ShieldCheck className="size-[18px]" />
        </span>
      </Tooltip>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="grid size-10 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-hover">
          <MoreVertical className="size-[18px]" />
          <span className="sr-only">메뉴</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {u.role === 'admin' && u.container && (
          <DropdownMenuItem onSelect={() => onLimits(u)}>
            <Gauge /> 컨테이너 용량
          </DropdownMenuItem>
        )}
        {u.role !== 'admin' && (
          <>
            <DropdownMenuItem onSelect={() => onFolders(u)}>
              <FolderLock /> 폴더 권한
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onGroups(u)}>
              <UsersRound /> 그룹
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onLimits(u)}>
              <Gauge /> 용량·속도 제한
            </DropdownMenuItem>
          </>
        )}
        {self ? (
          <DropdownMenuItem onSelect={() => navigate('/me')}>
            <KeyRound /> 비밀번호·2단계 인증 (내 정보)
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => onPassword(u)}>
            <KeyRound /> 비밀번호 새로 정하기
          </DropdownMenuItem>
        )}
        {u.discord && (
          <DropdownMenuItem
            onSelect={() =>
              onConfirm({
                title: `${u.name} 님의 디스코드 연결을 끊을까요?`,
                description: `지금 연결: ${discordName(u.discord!)}. 끊으면 다음에 들어올 때 디스코드 계정을 다시 연결해야 해요.`,
                label: '연결 끊기',
                run: () => api.del(`/api/admin/users/${u.id}/discord`).then(() => queryClient.invalidateQueries({ queryKey: ['admin-users'] })),
              })
            }
          >
            <MessageCircle /> 디스코드 연결 끊기
          </DropdownMenuItem>
        )}
        {!self && u.twoFactorAt && (
          <DropdownMenuItem
            onSelect={() =>
              onConfirm({
                title: `${u.name} 님의 2단계 인증을 풀까요?`,
                description: '휴대폰과 복구 코드를 모두 잃어버렸을 때만 풀어 주세요. 풀면 비밀번호만으로 들어올 수 있고, 본인이 다시 켜야 해요.',
                label: '풀기',
                run: () => api.del(`/api/admin/users/${u.id}/2fa`).then(() => queryClient.invalidateQueries({ queryKey: ['admin-users'] })),
              })
            }
          >
            <ShieldOff /> 2단계 인증 풀기
          </DropdownMenuItem>
        )}
        {!self && (
          <>
            {me.top && u.role === 'admin' && u.status === 'active' && (
              <DropdownMenuItem
                onSelect={() =>
                  onConfirm({
                    title: `${u.name} 님에게 최고관리자 자리를 넘길까요?`,
                    description: '최고관리자는 한 명뿐이에요. 넘기면 나는 보통 관리자가 되고, 되돌리려면 그 사람이 다시 넘겨 줘야 해요.',
                    label: '넘기기',
                    run: () => patch(u, { top: true }, `${u.name} 님이 최고관리자가 됐어요.`).then(() => queryClient.invalidateQueries()),
                  })
                }
              >
                <ShieldCheck /> 최고관리자 자리 넘기기
              </DropdownMenuItem>
            )}
            {!me.top ? null : u.role === 'admin' ? (
              <DropdownMenuItem onSelect={() => void patch(u, { role: 'user' }, `${u.name} 님을 회원으로 바꿨어요.`)}>
                <ShieldOff /> 관리자 권한 빼기
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                onSelect={() =>
                  onConfirm({
                    title: `${u.name} 님을 관리자로 만들까요?`,
                    description: '관리자는 모든 폴더를 보고, 올리고, 지우고, 회원을 관리할 수 있어요.',
                    label: '관리자로',
                    run: () => patch(u, { role: 'admin' }, `${u.name} 님이 관리자가 됐어요.`),
                  })
                }
              >
                <ShieldCheck /> 관리자로 만들기
              </DropdownMenuItem>
            )}
            {u.status === 'active' ? (
              <DropdownMenuItem onSelect={() => void patch(u, { status: 'disabled' }, `${u.name} 님을 정지했어요.`)}>
                <UserX /> 정지
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => void patch(u, { status: 'active' }, `${u.name} 님 정지를 풀었어요.`)}>
                <UserCheck /> 정지 풀기
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              danger
              onSelect={() =>
                onConfirm({
                  title: `${u.name} 님 계정을 지울까요?`,
                  description: '계정과 설정, 이 사람이 만든 공유 링크가 지워져요. 올린 파일은 그대로 남아요. 이 아이디로는 다시 가입할 수 없어요.',
                  label: '계정 지우기',
                  run: () => api.del(`/api/admin/users/${u.id}`).then(refresh),
                })
              }
            >
              <Trash2 /> 계정 지우기
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "전에 가입했던 이메일이에요": the same e-mail belonged to accounts that left or were deleted. */
function PastAccounts({ list }: { list: NonNullable<User['pastAccounts']> }) {
  return (
    <div className="mt-1.5 rounded-lg border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-xs text-danger-soft">
      전에 가입했던 이메일이에요.{' '}
      {list
        .map((g) => `@${g.username} (${new Date(g.at).toLocaleDateString('ko-KR')} ${g.how === 'withdraw' ? '본인이 탈퇴' : '관리자가 삭제'})`)
        .join(', ')}
    </div>
  );
}
