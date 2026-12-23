import { useMutation, useQuery } from '@tanstack/react-query';
import { Copy, Link2, Lock, LogOut, Pencil, QrCode, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar } from '@/components/AppShell';
import { FileIcon } from '@/components/FileIcon';
import { ConfirmDialog, copyText, errorMessage } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Label } from '@/components/ui/input';
import { Badge, EmptyState, Progress, Skeleton } from '@/components/ui/misc';
import { api, inParts, type Share, type TrashItem, type Usage, type User } from '@/lib/api';
import { logOut, queryClient, refreshFiles, usePageTitle, useUser, type MeResponse } from '@/lib/query';
import { formatBytes, formatDate, roleLabel, whereLabel } from '@/lib/utils';
import { Ago } from '@/components/Ago';
import { permSummary } from '@/lib/perms';
import { ActivityLog } from '@/components/ActivityLog';
import { WithdrawDialog } from '@/components/Legal';
import { CodeStep } from '@/components/EmailCode';
import { DiscordRow } from '@/components/Discord';
import { EditShareDialog, QrDialog } from '@/components/ShareTools';
import { DriveSection } from '@/components/Drive';
import { MyDevicesSection, PasskeySection } from '@/components/MyDevices';
import { TwoFactorSection } from '@/components/TwoFactor';

function PageHead({ title, sub, children }: { title: string; sub: string; children?: React.ReactNode }) {
  usePageTitle(title);
  return (
    <section className="mb-6 flex flex-wrap items-end gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-muted-foreground">{sub}</p>
        <h1 className="mt-0.5 text-[22px] font-bold tracking-tight sm:text-[24px]">{title}</h1>
      </div>
      {children}
    </section>
  );
}

const Page = ({ children }: { children: React.ReactNode }) => <div className="mx-auto w-full max-w-[1080px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>;

export function SharesPage() {
  const { data, isLoading } = useQuery({ queryKey: ['shares'], queryFn: () => api.get<{ shares: Share[] }>('/api/shares') });
  const [edit, setEdit] = useState<Share | null>(null);
  const [qr, setQr] = useState<Share | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/api/shares/${id}`),
    onSuccess: () => {
      toast.success('링크를 껐어요.');
      void queryClient.invalidateQueries({ queryKey: ['shares'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Page>
      <PageHead title="공유 링크" sub="로그인 없이 볼 수 있게 내보낸 파일과 폴더" />
      {isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : !data?.shares.length ? (
        <div className="glass rounded-2xl">
          <EmptyState art="link" icon={<Link2 />} title="만든 공유 링크가 없어요.">
            파일이나 폴더 메뉴에서 ‘공유 링크 만들기’를 눌러 보세요.
          </EmptyState>
        </div>
      ) : (
        <ul className="stagger glass divide-y divide-border/60 overflow-hidden rounded-2xl">
          {data.shares.map((s) => {
            const expired = (!!s.expiresAt && s.expiresAt < Date.now()) || s.used || s.trashed;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <FileIcon kind={s.kind} name={s.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{s.name}</div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span className="truncate">/{s.path}</span>
                    <span>· {s.trashed ? '파일이 휴지통에 있음' : s.used ? (s.receive ? '다 받음' : '횟수를 다 씀') : expired ? '만료됨' : s.expiresAt ? `${formatDate(s.expiresAt)}까지` : '기한 없음'}</span>
                    <span>· {s.receive ? `받은 파일 ${s.downloads}${s.maxDownloads ? `/${s.maxDownloads}` : ''}개${s.maxBytes ? ` · ${formatBytes(s.gotBytes)} / ${formatBytes(s.maxBytes)}` : ''}` : `다운로드 ${s.downloads}${s.maxDownloads ? `/${s.maxDownloads}` : ''}번`}</span>
                    {s.maker && <span>· {s.maker} 님이 만듦</span>}
                  </div>
                </div>
                {s.receive && (
                  <Badge tone="violet">
                    <Upload className="size-3" /> 받기
                  </Badge>
                )}
                {s.hasPassword && (
                  <Badge tone="warn">
                    <Lock className="size-3" /> 비밀번호
                  </Badge>
                )}
                {expired && <Badge>{s.trashed ? '멈춤' : '만료'}</Badge>}
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon-sm" onClick={() => setEdit(s)}>
                    <Pencil />
                    <span className="sr-only">링크 고치기</span>
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => setQr(s)} disabled={expired}>
                    <QrCode />
                    <span className="sr-only">QR 코드</span>
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => void copyText(s.url)} disabled={expired}>
                    <Copy />
                    <span className="sr-only">링크 복사</span>
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => del.mutate(s.id)}>
                    <X />
                    <span className="sr-only">링크 끄기</span>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <EditShareDialog share={edit} onClose={() => setEdit(null)} />
      <QrDialog share={qr} onClose={() => setQr(null)} />
    </Page>
  );
}

export function TrashPage() {
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const { data, isLoading } = useQuery({ queryKey: ['trash'], queryFn: () => api.get<{ items: TrashItem[]; days: number }>('/api/trash') });
  const [confirm, setConfirm] = useState<string[] | 'all' | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const items = data?.items ?? [];
  const chosen = items.filter((t) => picked.has(t.id)).map((t) => t.id);
  const reload = () => {
    setPicked(new Set());
    void queryClient.invalidateQueries({ queryKey: ['trash'] });
    refreshFiles();
  };
  const restore = useMutation({
    mutationFn: async (ids: string[]) => {
      const done = await inParts(ids, (part) => api.post<{ paths: string[]; failed?: number }>('/api/trash/restore', { ids: part }));
      return { paths: done.flatMap((d) => d.paths), failed: done.reduce((n, d) => n + (d.failed ?? 0), 0) };
    },
    onSuccess: (r) => {
      toast.success(r.paths.length === 1 ? `${whereLabel(r.paths[0], !isAdmin)} 으로 되살렸어요.` : `${r.paths.length}개를 되살렸어요.`);
      if (r.failed) toast.error(`${r.failed}개는 되살리지 못했어요. 하나씩 해 보면 까닭이 나와요.`);
      reload();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Page>
      <PageHead title="휴지통" sub={`${isAdmin ? '' : '내가 지운 것만 보여요. '}지운 파일은 ${data?.days ?? 30}일 뒤에 완전히 사라져요.`}>
        {!!data?.items.length && (
          <Button variant="danger-ghost" onClick={() => setConfirm('all')}>
            <Trash2 /> 휴지통 비우기
          </Button>
        )}
      </PageHead>
      {isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : !data?.items.length ? (
        <div className="glass rounded-2xl">
          <EmptyState art="trash" icon={<Trash2 />} title="휴지통이 비어 있어요." />
        </div>
      ) : (
        <>
        <div className="mb-2 flex min-h-9 flex-wrap items-center gap-2 px-4 text-sm">
          <label className="flex cursor-pointer items-center gap-3 text-muted-foreground">
            <Checkbox
              checked={chosen.length === items.length ? true : chosen.length ? 'indeterminate' : false}
              onCheckedChange={(c) => setPicked(c === true ? new Set(items.map((t) => t.id)) : new Set())}
            />
            {chosen.length ? `${chosen.length}개 고름` : '모두 고르기'}
          </label>
          {!!chosen.length && (
            <span className="ml-auto flex gap-2">
              <Button variant="glass" size="sm" disabled={restore.isPending} onClick={() => restore.mutate(chosen)}>
                <RotateCcw /> 고른 것 되살리기
              </Button>
              <Button variant="danger-ghost" size="sm" onClick={() => setConfirm(chosen)}>
                <Trash2 /> 완전히 지우기
              </Button>
            </span>
          )}
        </div>
        <ul className="stagger glass divide-y divide-border/60 overflow-hidden rounded-2xl">
          {data.items.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Checkbox
                checked={picked.has(t.id)}
                onCheckedChange={(c) =>
                  setPicked((s) => {
                    const n = new Set(s);
                    if (c === true) n.add(t.id);
                    else n.delete(t.id);
                    return n;
                  })
                }
                aria-label={`${t.name} 고르기`}
              />
              <FileIcon kind={t.kind} name={t.name} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{t.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {whereLabel(t.originalPath, !isAdmin)} · {formatBytes(t.size)} · <Ago ms={t.deletedAt} /> 지움 · {formatDate(t.expiresAt)} 삭제 예정
                </div>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => restore.mutate([t.id])}>
                  <RotateCcw /> 되살리기
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => setConfirm([t.id])}>
                  <X />
                  <span className="sr-only">완전히 지우기</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
        </>
      )}
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === 'all' ? '휴지통을 비울까요?' : confirm && confirm.length > 1 ? `${confirm.length}개를 완전히 지울까요?` : '완전히 지울까요?'}
        description="되살릴 수 없어요."
        confirmLabel="완전히 지우기"
        danger
        onConfirm={async () => {
          if (confirm === 'all') await api.post('/api/trash/purge', { all: true });
          else if (confirm) await inParts(confirm, (part) => api.post('/api/trash/purge', { ids: part }));
          toast.success('완전히 지웠어요.');
          reload();
        }}
      />
    </Page>
  );
}

function EmailRow() {
  const user = useUser();
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (to: string) => api.post<{ email?: string; sent: boolean }>('/api/me/email', { email: to, password: pw || undefined }),
    onSuccess: (r, to) => {
      if (r.sent) setSentTo(r.email ?? to);
      else {
        toast.success('이메일을 저장했어요.');
        setEditing(false);
        void queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const reset = () => {
    setEditing(false);
    setSentTo(null);
    setEmail('');
    setPw('');
  };
  return (
    <div className="grid gap-2">
      <span className="text-[13px] font-medium text-text-2">이메일</span>
      {sentTo ? (
        <div className="rounded-xl border border-border p-4">
          <CodeStep
            compact
            email={sentTo}
            onVerify={async (code) => {
              const r = await api.post<{ user: User }>('/api/me/email/verify', { code });
              queryClient.setQueryData<MeResponse>(['me'], (old) => (old ? { ...old, user: r.user } : old));
              toast.success('이메일을 바꿨어요.');
              reset();
            }}
            onResend={() => api.post('/api/me/email', { email: sentTo, password: pw || undefined })}
          />
          <button type="button" className="mt-2 w-full text-xs text-muted-foreground hover:underline" onClick={reset}>
            취소
          </button>
        </div>
      ) : editing ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate(email.trim());
          }}
        >
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="새 이메일" className="h-11 min-w-[200px] flex-1" autoFocus />
          {user.emailVerified && <Input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="지금 비밀번호" className="h-11 min-w-[140px] flex-1" />}
          <Button type="submit" variant="glass" className="h-11" disabled={!email.includes('@') || (user.emailVerified && !pw) || send.isPending}>
            코드 받기
          </Button>
          <Button type="button" variant="ghost" onClick={reset}>
            취소
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={user.email ? 'text-text-2' : 'text-muted-foreground'}>{user.email ?? '등록 안 함'}</span>
          {user.email && (user.emailVerified ? <Badge tone="ok">인증됨</Badge> : <Badge tone="warn">인증 전</Badge>)}
          <Button variant="ghost" size="sm" onClick={() => (setEditing(true), setEmail(user.email ?? ''))}>
            {user.email ? '바꾸기' : '등록하기'}
          </Button>
        </div>
      )}
    </div>
  );
}

function UsageBar({ label, used, limit, note }: { label: string; used: number; limit: number | null; note?: string }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-text-2">{label}</span>
        <span className="tabular text-xs text-muted-foreground">
          {formatBytes(used)} {limit ? `/ ${formatBytes(limit)}` : '· 제한 없음'}
        </span>
      </div>
      {limit ? <Progress value={pct} tone={pct >= 90 ? 'danger' : 'primary'} /> : null}
      {note && <p className="text-[11px] text-muted-foreground">{note}</p>}
    </div>
  );
}

export function MePage() {
  const user = useUser();
  const navigate = useNavigate();
  const usage = useQuery({ queryKey: ['me-usage'], queryFn: () => api.get<Usage>('/api/me/usage'), refetchInterval: 60_000 });
  const [withdrawing, setWithdrawing] = useState(false);
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const saveName = useMutation({
    mutationFn: () => api.post<{ user: User }>('/api/me/profile', { name }),
    onSuccess: (r) => {
      queryClient.setQueryData<MeResponse>(['me'], (old) => ({ ...old, siteName: old?.siteName ?? 'Aurora', user: r.user }));
      toast.success('이름을 바꿨어요.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const savePw = useMutation({
    mutationFn: () => api.post('/api/me/password', { current: pw.current, next: pw.next }),
    onSuccess: () => {
      setPw({ current: '', next: '', confirm: '' });
      // Other devices were logged out and the app passwords deleted: both lists are on this page.
      for (const k of ['my-sessions', 'my-app-passwords']) void queryClient.invalidateQueries({ queryKey: [k] });
      toast.success('비밀번호를 바꿨어요. 다른 기기는 로그아웃됐어요.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const logout = async () => {
    await logOut();
    navigate('/login');
  };
  return (
    <Page>
      <PageHead title="내 정보" sub={`@${user.username} · ${roleLabel(user)}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass grid content-start gap-4 rounded-2xl p-5">
          <div className="flex items-center gap-3">
            <Avatar name={user.name} className="size-12 text-lg" />
            <div>
              <div className="font-semibold">{user.name}</div>
              <div className="text-xs text-muted-foreground">{formatDate(user.createdAt)} 가입</div>
            </div>
          </div>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveName.mutate();
            }}
          >
            <Label htmlFor="me-name">이름</Label>
            <div className="flex gap-2">
              <Input id="me-name" value={name} onChange={(e) => setName(e.target.value)} className="h-11" />
              <Button type="submit" variant="glass" disabled={saveName.isPending || !name.trim() || name === user.name}>
                저장
              </Button>
            </div>
          </form>
          <EmailRow />
          <DiscordRow />
          {!!user.groups?.length && (
            <div className="grid gap-2">
              <span className="text-[13px] font-medium text-text-2">내 그룹</span>
              <div className="flex flex-wrap gap-1.5">
                {user.groups.map((g) => (
                  <Badge key={g.id} tone="violet">
                    {g.name}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          {user.role !== 'admin' && (
            <div className="grid gap-2">
              <span className="text-[13px] font-medium text-text-2">내 폴더 권한</span>
              <div className="flex flex-wrap gap-1.5">
                {(user.grants ?? user.folders)?.length ? (user.grants ?? user.folders)!.map((f) => <Badge key={f.path}>{f.path} · {permSummary(f)}</Badge>) : <span className="text-sm text-muted-foreground">아직 없어요.</span>}
              </div>
            </div>
          )}
          {user.termsAgreedAt && (
            <p className="text-xs text-muted-foreground">
              {formatDate(user.termsAgreedAt, true)}에{' '}
              <Link to="/terms" className="text-link hover:underline">
                이용약관
              </Link>
              과{' '}
              <Link to="/privacy" className="text-link hover:underline">
                개인정보 처리방침
              </Link>
              에 동의했어요.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="danger-ghost" onClick={() => void logout()}>
              <LogOut /> 로그아웃
            </Button>
            {user.role !== 'admin' && (
              <Button variant="ghost" className="text-muted-foreground" onClick={() => setWithdrawing(true)}>
                회원 탈퇴
              </Button>
            )}
          </div>
          <WithdrawDialog open={withdrawing} onOpenChange={setWithdrawing} />
        </section>
        <section className="glass rounded-2xl p-5">
          <h2 className="mb-4 font-semibold">비밀번호 바꾸기</h2>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (pw.next.length < 8) return toast.error('새 비밀번호는 8자 이상이어야 해요.');
              if (pw.next !== pw.confirm) return toast.error('새 비밀번호가 서로 달라요.');
              savePw.mutate();
            }}
          >
            <Input type="password" placeholder="지금 비밀번호" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className="h-11" />
            <Input type="password" placeholder="새 비밀번호 (8자 이상)" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className="h-11" />
            <Input type="password" placeholder="새 비밀번호 확인" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} className="h-11" />
            <Button type="submit" variant="primary" disabled={savePw.isPending || !pw.current}>
              바꾸기
            </Button>
          </form>
        </section>
      </div>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <TwoFactorSection />
        <PasskeySection />
        <DriveSection />
        <MyDevicesSection />
      </div>
      {usage.data?.container && (
        <section className="glass mt-4 grid gap-4 rounded-2xl p-5">
          <h2 className="font-semibold">컨테이너</h2>
          <UsageBar label="쓰고 있는 양" used={usage.data.container.used} limit={usage.data.container.quota} note="나만 쓰는 폴더예요. 올리기, 수정, 삭제, 공유를 마음대로 할 수 있어요. 관리자는 안을 볼 수 있어요." />
        </section>
      )}
      {user.role !== 'admin' && usage.data && (
        <section className="glass mt-4 grid gap-4 rounded-2xl p-5">
          <h2 className="font-semibold">사용량</h2>
          <UsageBar label="오늘 내려받은 양" used={usage.data.downloadToday} limit={usage.data.downloadLimit} note="내려받기와 zip 합계예요. 한국 시간 자정에 다시 채워져요." />
          <UsageBar label="내가 올린 파일" used={usage.data.uploaded} limit={usage.data.uploadQuota} />
          <p className="text-sm text-text-2">
            속도 · 다운로드 {usage.data.speedDown ? `${+(usage.data.speedDown / 1024 / 1024).toFixed(2)} MB/s` : '제한 없음'} · 업로드{' '}
            {usage.data.speedUp ? `${+(usage.data.speedUp / 1024 / 1024).toFixed(2)} MB/s` : '제한 없음'}
          </p>
        </section>
      )}
      <section className="mt-4 grid gap-3">
        <h2 className="font-semibold">내 활동 기록</h2>
        <ActivityLog mine />
      </section>
    </Page>
  );
}
