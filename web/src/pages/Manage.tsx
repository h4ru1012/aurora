import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CloudSun,
  Mail,
  FileText,
  Bell,
  Send,
  ShieldAlert,
  Activity,
  BrushCleaning,
  CheckCircle2,
  Cpu,
  Database,
  Gauge,
  HardDrive,
  Images,
  Laptop,
  Link2,
  LogOut,
  RefreshCw,
  Save,
  Server,
  Trash2,
  Users,
  XCircle,
  Globe,
  Upload,
  DatabaseBackup,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar } from '@/components/AppShell';
import { ConfirmDialog, copyText, errorMessage } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Badge, Progress, Skeleton } from '@/components/ui/misc';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, startDownload } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { queryClient, useMe, usePageTitle, useUser } from '@/lib/query';
import { MembersPanel } from '@/pages/Admin';
import { cn, formatBytes, formatDate, versionLabel } from '@/lib/utils';
import { Ago } from '@/components/Ago';
import { ScreensPanel } from '@/components/ScreensPanel';
import { ActivityLog } from '@/components/ActivityLog';
import { UpdateSteps, useUpdateInfo } from '@/components/UpdateNotice';
import { countryName, describeUA, isLanIp } from '@/lib/ua';

interface System {
  version: string;
  node: string;
  platform: string;
  startedAt: number;
  uptime: number;
  memory: number;
  tools: { ffmpeg: string | null; ffprobe: string | null };
  publicUrl: string;
  cdnUrl: string;
  paths: { files: string; data: string };
  disk: { total: number; free: number };
  db: { bytes: number };
  backups: { name: string; size: number; at: number }[];
  thumbs: { bytes: number; files: number };
  counts: {
    users: number;
    pending: number;
    disabled: number;
    sessions: number;
    shares: number;
    trash: number;
    trashBytes: number;
    invites: number;
    uploadsActive: number;
  };
  week: { day: string; downloads: number; uploads: number; downBytes: number; upBytes: number }[];
}

interface Settings {
  siteName: string;
  signupOpen: boolean;
  loginNotice: string;
  previewText: string;
  previewShareText: string;
  loginTitle: string;
  trashDays: number;
  cdnEnabled: boolean;
  cdnFolder: string;
  cdnDomain: string;
  cdnSitePath: boolean;
  maxUploadGB: number;
  shareDefaultDays: number;
  loginMaxFailures: number;
  loginFailWindowMinutes: number;
  blockLan: boolean;
  blockWholeSite: boolean;
  discordWebhook: string;
  discordEvents: string[];
  folderQuotas: Record<string, number>;
  speedDownloadMBps: number;
  speedUploadMBps: number;
  speedShareMBps: number;
  speedLimitViewing: boolean;
  legalTerms: string;
  legalPrivacy: string;
  legalOperator: string;
  legalContact: string;
  legalDate: string;
  legalVersion: number;
  legalRequired: boolean;
  emailVerification: boolean;
  discordLinkRequired: boolean;
  updateCheck: boolean;
  webdav: boolean;
  backupKeep: number;
  diskAlertPercent: number;
  skyCity: string;
  skyName: string;
  skyLat: number;
  skyLon: number;
  skyTz: string;
  skyWeather: boolean;
  skyViewer: boolean;
}

interface SessionRow {
  id: string;
  userId: number;
  username: string;
  name: string;
  role: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  ip: string | null;
  country: string | null;
  ua: string | null;
  current: boolean;
}

function duration(ms: number) {
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 ${m % 60}분`;
  return `${Math.floor(h / 24)}일 ${h % 24}시간`;
}

function Card({ title, icon, children, className, action }: { title: string; icon: ReactNode; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={cn('glass rounded-2xl p-5', className)}>
      <header className="mb-4 flex items-center gap-2.5">
        <span className="grid size-8 place-items-center rounded-lg bg-selected text-link [&_svg]:size-4">{icon}</span>
        <h2 className="flex-1 text-[15px] font-semibold">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

/** 최고관리자 only: is there a newer Aurora, with a button to ask again now. */
function NewVersionRow() {
  const { data } = useUpdateInfo();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const ask = async () => {
    setAsking(true);
    try {
      queryClient.setQueryData(['update'], await api.get<NonNullable<typeof data>>('/api/admin/update?fresh=1'));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setAsking(false);
    }
  };
  let text: ReactNode = '확인하는 중';
  if (data && !data.enabled) text = <span className="text-muted-foreground">끔 (설정에서 켤 수 있어요)</span>;
  else if (data?.newer && data.latest)
    text = (
      <button type="button" onClick={() => setOpen(!open)} className="font-semibold text-link hover:underline">
        {versionLabel(data.latest)} 나옴 · 업데이트 방법
      </button>
    );
  else if (data?.failed) text = <span className="text-muted-foreground">확인 못 함 (인터넷 연결을 확인해 주세요)</span>;
  else if (data) text = <span className="text-muted-foreground">지금이 최신이에요</span>;
  return (
    <>
      <Row label="새 버전">
        <span className="inline-flex flex-wrap items-center justify-end gap-2">
          {text}
          {data?.enabled && (
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => void ask()} disabled={asking} title="지금 다시 확인">
              <RefreshCw className={cn(asking && 'animate-spin')} />
              <span className="sr-only">지금 다시 확인</span>
            </Button>
          )}
        </span>
      </Row>
      {open && <UpdateSteps className="py-3" />}
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="tabular min-w-0 truncate text-right text-text-2">{children}</span>
    </div>
  );
}

function Metric({ to, icon, label, value, sub, tone }: { to?: string; icon: ReactNode; label: string; value: ReactNode; sub?: string; tone: string }) {
  const body = (
    <>
      <span className={cn('grid size-10 place-items-center rounded-xl [&_svg]:size-[18px]', tone)}>{icon}</span>
      <div className="min-w-0">
        <div className="tabular text-[22px] font-bold leading-tight">{value}</div>
        <div className="truncate text-xs text-muted-foreground">
          {label}
          {sub && ` · ${sub}`}
        </div>
      </div>
    </>
  );
  const cls = 'glass flex items-center gap-3.5 rounded-2xl p-4';
  return to ? (
    <Link to={to} className={cn(cls, 'transition-colors hover:border-border-strong')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Last 7 days of downloads/uploads as paired bars. */
function WeekChart({ week }: { week: System['week'] }) {
  const days: System['week'] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    days.push(week.find((w) => w.day === key) ?? { day: key, downloads: 0, uploads: 0, downBytes: 0, upBytes: 0 });
  }
  const max = Math.max(1, ...days.map((d) => Math.max(d.downloads, d.uploads)));
  return (
    <div>
      <div className="flex h-36 items-end gap-2">
        {days.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end justify-center gap-1">
            <div className="w-full max-w-3 rounded-t-[4px] bg-[#8AA6F5]" style={{ height: `${(d.downloads / max) * 100}%`, minHeight: d.downloads ? 3 : 0 }} />
            <div className="w-full max-w-3 rounded-t-[4px] bg-[#5A4FCF]" style={{ height: `${(d.uploads / max) * 100}%`, minHeight: d.uploads ? 3 : 0 }} />
            <div className="floating pointer-events-none absolute bottom-full z-10 mb-2 hidden whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs group-hover:block">
              다운로드 {d.downloads}번 · {formatBytes(d.downBytes)}
              <br />
              업로드 {d.uploads}개 · {formatBytes(d.upBytes)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2 border-t border-border pt-2">
        {days.map((d) => (
          <span key={d.day} className="tabular flex-1 text-center text-[11px] text-muted-foreground">
            {Number(d.day.slice(8))}일
          </span>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-[#8AA6F5]" /> 다운로드
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-[#5A4FCF]" /> 업로드
        </span>
      </div>
    </div>
  );
}

/** 백업 내려받기: the 최고관리자 types their password again, then the zip downloads. */
function BackupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [pw, setPw] = useState('');
  const make = useMutation({
    mutationFn: () => api.post<{ url: string }>('/api/admin/backup', { password: pw }),
    onSuccess: (r) => {
      startDownload(r.url);
      toast.success('백업을 내려받고 있어요. 안전한 곳에 보관해 주세요.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  useEffect(() => {
    if (!open) setPw('');
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>백업 내려받기</DialogTitle>
          <DialogDescription>
            회원·권한·공유 링크·설정·활동 기록이 든 데이터베이스와 되살리는 방법을 zip 으로 받아요. 실제 파일은 들어 있지 않아요. 회원 메일 주소 같은 개인정보가 들어 있어서, 비밀번호를 한 번 더 넣어 주세요.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            make.mutate();
          }}
        >
          <Input type="password" autoComplete="current-password" placeholder="내 비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} className="h-11" autoFocus />
          <Button type="submit" variant="primary" disabled={!pw || make.isPending}>
            <DatabaseBackup /> 백업 받기
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Overview() {
  const { data: s, isLoading, refetch, isFetching } = useQuery({ queryKey: ['admin-system'], queryFn: () => api.get<System>('/api/admin/system'), refetchInterval: 30_000 });
  const [confirm, setConfirm] = useState<null | { action: string; title: string; description: string; label: string }>(null);
  const [backup, setBackup] = useState(false);
  const me = useUser();
  const run = async (action: string) => {
    const r = await api.post<{ message: string }>('/api/admin/maintenance', { action });
    toast.success(r.message);
    void queryClient.invalidateQueries();
  };
  if (isLoading || !s) return <Skeleton className="h-[480px] rounded-2xl" />;
  const used = s.disk.total - s.disk.free;
  const pct = s.disk.total ? (used / s.disk.total) * 100 : 0;

  const tasks = [
    { action: 'cleanup', icon: <BrushCleaning />, title: '지금 정리하기', desc: '오래된 휴지통, 멈춘 업로드, 만료된 링크와 초대 코드를 지워요. (매시간 자동으로도 해요)' },
    { action: 'usage', icon: <RefreshCw />, title: '저장 공간 다시 계산', desc: '사이드바의 종류별 용량을 새로 계산해요.' },
    { action: 'thumbs', icon: <Images />, title: '썸네일 캐시 비우기', desc: `${formatBytes(s.thumbs.bytes)} (${s.thumbs.files}개). 다시 볼 때 새로 만들어요.`, confirm: true },
    { action: 'vacuum', icon: <Database />, title: '데이터베이스 정리', desc: `지금 ${formatBytes(s.db.bytes)}. 지운 기록이 차지하던 자리를 돌려받아요.` },
    // Only the 최고관리자 may wipe the log (the server refuses anyone else).
    ...(me.top
      ? [{ action: 'activity', icon: <Trash2 />, title: '활동 기록 지우기', desc: '누가 무엇을 받았는지 기록을 모두 지워요. (180일 지난 기록은 자동으로 지워져요)', confirm: true, danger: true }]
      : []),
  ];

  return (
    <div className="grid gap-4">
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric to="/admin?tab=members" icon={<Users />} label="활성 회원" value={s.counts.users} sub={s.counts.pending ? `대기 ${s.counts.pending}` : undefined} tone="bg-primary/15 text-link" />
        <Metric icon={<Laptop />} label="로그인된 기기" value={s.counts.sessions} tone="bg-accent-2/15 text-accent-2" />
        <Metric to="/shares" icon={<Link2 />} label="활성 공유 링크" value={s.counts.shares} tone="bg-ok/15 text-ok-soft" />
        <Metric to="/trash" icon={<Trash2 />} label="휴지통" value={s.counts.trash} sub={formatBytes(s.counts.trashBytes)} tone="bg-danger/15 text-danger-soft" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card title="최근 7일" icon={<Activity />}>
          <WeekChart week={s.week} />
        </Card>
        <Card title="저장 공간" icon={<HardDrive />}>
          <div className="tabular text-[26px] font-bold leading-tight">{pct.toFixed(1)}%</div>
          <div className="tabular mb-3 text-xs text-muted-foreground">
            {formatBytes(used)} 사용 · {formatBytes(s.disk.free)} 남음 · 전체 {formatBytes(s.disk.total)}
          </div>
          <Progress value={pct} tone={pct > 90 ? 'danger' : 'primary'} className="h-2" />
          <div className="mt-4 divide-y divide-border">
            <Row label="데이터베이스">{formatBytes(s.db.bytes)}</Row>
            <Row label="자동 백업">{s.backups.length ? <>{s.backups.length}개 · 마지막 <Ago ms={s.backups[0].at} /></> : '아직 없음'}</Row>
            <Row label="썸네일 캐시">{formatBytes(s.thumbs.bytes)}</Row>
            <Row label="올리는 중인 파일">{s.counts.uploadsActive}개</Row>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="서버"
          icon={<Server />}
          action={
            <Button variant="ghost" size="icon-sm" onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw className={cn(isFetching && 'animate-spin')} />
              <span className="sr-only">새로 고침</span>
            </Button>
          }
        >
          <div className="divide-y divide-border">
            <Row label="버전">
              {versionLabel(s.version)} <span className="text-muted-foreground">({s.version})</span>
            </Row>
            {me.top && <NewVersionRow />}
            <Row label="켜진 지">
              {duration(s.uptime)} <span className="text-muted-foreground">({formatDate(s.startedAt, true)})</span>
            </Row>
            <Row label="Node.js">{s.node}</Row>
            <Row label="환경">{s.platform}</Row>
            <Row label="메모리">{formatBytes(s.memory)}</Row>
            <Row label="주소">{s.publicUrl}</Row>
            <Row label="파일 위치">{s.paths.files}</Row>
            <Row label="데이터 위치">{s.paths.data}</Row>
          </div>
        </Card>
        <Card title="도구" icon={<Cpu />}>
          <div className="grid gap-2">
            {(
              [
                ['ffmpeg', s.tools.ffmpeg, '영상 썸네일'],
                ['ffprobe', s.tools.ffprobe, '영상 길이·해상도'],
              ] as const
            ).map(([name, v, use]) => (
              <div key={name} className="flex items-center gap-3 rounded-xl border border-border bg-tint/[0.02] px-3.5 py-3">
                {v ? <CheckCircle2 className="size-[18px] text-ok" /> : <XCircle className="size-[18px] text-danger-soft" />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{name}</div>
                  <div className="text-xs text-muted-foreground">{use}</div>
                </div>
                <span className="tabular truncate text-xs text-muted-foreground">{v ?? '없음'}</span>
              </div>
            ))}
          </div>
          <h3 className="mb-2 mt-5 text-[13px] font-semibold text-text-2">유지보수</h3>
          <ul className="stagger grid gap-1">
            {tasks.map((t) => (
              <li key={t.action} className="flex items-center gap-3 rounded-xl px-1 py-2">
                <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg bg-tint/[0.05] text-muted-foreground [&_svg]:size-4', t.danger && 'text-danger-soft')}>{t.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{t.title}</div>
                  <div className="text-xs leading-snug text-muted-foreground">{t.desc}</div>
                </div>
                <Button
                  variant={t.danger ? 'danger-ghost' : 'glass'}
                  size="sm"
                  onClick={() =>
                    t.confirm
                      ? setConfirm({ action: t.action, title: `${t.title}?`, description: t.desc, label: '진행' })
                      : run(t.action).catch((e) => toast.error(errorMessage(e)))
                  }
                >
                  실행
                </Button>
              </li>
            ))}
            {/* Only the 최고관리자 may take the whole database home (the server refuses anyone else). */}
            {me.top && (
              <li className="flex items-center gap-3 rounded-xl px-1 py-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-tint/[0.05] text-muted-foreground [&_svg]:size-4">
                  <DatabaseBackup />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">백업 내려받기</div>
                  <div className="text-xs leading-snug text-muted-foreground">회원·설정·기록이 든 데이터베이스를 zip 으로 받아요. 옮기거나 되살릴 때 써요.</div>
                </div>
                <Button variant="glass" size="sm" onClick={() => setBackup(true)}>
                  받기
                </Button>
              </li>
            )}
          </ul>
        </Card>
      </div>
      <BackupDialog open={backup} onOpenChange={setBackup} />
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.title ?? ''}
        description={confirm?.description}
        confirmLabel={confirm?.label ?? ''}
        danger
        onConfirm={() => run(confirm!.action)}
      />
    </div>
  );
}

/** Which of the two Discord app values the site actually received from the container, and the redirect to register. */
function DiscordSetup({ d }: { d: { clientId: boolean; clientSecret: boolean; redirectUri: string; publicUrlSet: boolean } }) {
  const row = (ok: boolean, name: string) => (
    <li className="flex items-center gap-2">
      {ok ? <CheckCircle2 className="size-4 shrink-0 text-ok" /> : <XCircle className="size-4 shrink-0 text-danger-soft" />}
      <code className="text-[12px]">{name}</code>
      <span className={ok ? 'text-ok-soft' : 'text-danger-soft'}>{ok ? '받음' : '못 받음'}</span>
    </li>
  );
  return (
    <div className="grid max-w-xl gap-2 rounded-xl border border-border p-3 text-xs text-text-2">
      <span className="font-medium">사이트가 컨테이너에서 받은 값</span>
      <ul className="stagger grid gap-1">
        {row(d.clientId, 'DISCORD_CLIENT_ID')}
        {row(d.clientSecret, 'DISCORD_CLIENT_SECRET')}
        {row(d.publicUrlSet, 'PUBLIC_URL')}
      </ul>
      {(!d.clientId || !d.clientSecret) && (
        <p className="text-muted-foreground">
          '못 받음'이면 사이트가 그 값을 모르는 거예요. 이름 철자, = 앞뒤 띄어쓰기를 확인하고, 저장한 뒤 Container Manager 에서 프로젝트를 다시 빌드해 주세요.
        </p>
      )}
      <span className="mt-1 font-medium">디스코드 앱 OAuth2 → Redirects 에 넣을 주소</span>
      <div className="flex flex-wrap items-center gap-2">
        <code className="break-all rounded-md bg-muted/40 px-2 py-1 text-[12px]">{d.redirectUri}</code>
        <Button type="button" variant="ghost" size="sm" onClick={() => void copyText(d.redirectUri, '주소')}>
          복사
        </Button>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[220px_1fr] sm:gap-6">
      <div>
        <Label>{label}</Label>
        {hint && <p className="mt-1 text-xs leading-snug text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const NOTIFY_GROUPS = [
  { value: 'server', label: '사이트 켜짐·꺼짐', hint: '켜질 때, 멈출 때, 제대로 꺼지지 않았다가 다시 켜졌을 때, 디스크가 거의 찼을 때' },
  { value: 'visit', label: '사이트 접속', hint: '누가 사이트를 열었을 때 (같은 사람은 30분에 한 번)' },
  { value: 'fail', label: '로그인 실패', hint: '비밀번호 틀림, 공유 링크 비밀번호 틀림' },
  { value: 'block', label: 'IP 차단', hint: '너무 많이 틀려서 IP 가 막혔을 때' },
  { value: 'signup', label: '가입 신청', hint: '승인할 사람이 생겼을 때' },
  { value: 'login', label: '로그인·로그아웃', hint: '비밀번호·이름·이메일 변경, 2단계 인증, 아이디·비밀번호 찾기도 여기서 알려요' },
  { value: 'write', label: '편집', hint: '올리기, 새 폴더, 이름 바꾸기, 옮기기, 삭제, 되살리기' },
  { value: 'share', label: '공유', hint: '공유 링크 만들기·끄기, 방문자가 열거나 내려받음' },
  { value: 'cdn', label: 'CDN', hint: 'CDN 폴더의 파일을 누가 가져갔을 때 (같은 곳에서 같은 파일은 30분에 한 번)' },
  { value: 'admin', label: '관리', hint: '승인·거절, 권한, 초대 코드, 설정 변경, IP 차단 풀기, 활동 기록 지우기' },
  { value: 'read', label: '읽기', hint: '화면·폴더 열기, 파일 열기·내려받기, 검색' },
];

function minutesInWords(m: number) {
  if (!m) return '—';
  if (m < 60) return `${m}분`;
  if (m < 1440) return `${(m / 60).toFixed(m % 60 ? 1 : 0)}시간`;
  const d = m / 1440;
  return d >= 365 ? `약 ${(d / 365).toFixed(d % 365 < 2 ? 0 : 1)}년 (${Math.round(d)}일)` : `${d.toFixed(d % 1 ? 1 : 0)}일`;
}

/**
 * A number box that takes decimals: keeps what is being typed ("1.", "0.") as text, and passes on the number
 * (0 = empty = no limit). It only takes the outside value back when that is a different number.
 */
function DecimalInput({ value, onChange, className }: { value: number; onChange: (v: number) => void; className?: string }) {
  const [text, setText] = useState(value ? String(value) : '');
  useEffect(() => {
    setText((t) => ((Number(t) || 0) === value ? t : value ? String(value) : ''));
  }, [value]);
  return (
    <Input
      inputMode="decimal"
      placeholder="제한 없음"
      value={text}
      onChange={(e) => {
        // Digits and one point.
        const v = e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/^\./, '0.');
        setText(v);
        onChange(Number(v) > 0 ? Number(v) : 0);
      }}
      className={className}
    />
  );
}

function FolderQuotas({ value, onChange }: { value: Record<string, number>; onChange: (v: Record<string, number>) => void }) {
  const { data } = useQuery({ queryKey: ['admin-folders'], queryFn: () => api.get<{ folders: string[] }>('/api/admin/folders') });
  const folders = [...new Set([...(data?.folders ?? []), ...Object.keys(value)])];
  if (!folders.length) return <p className="text-sm text-muted-foreground">폴더가 없어요.</p>;
  return (
    <div className="grid max-w-md gap-1.5">
      {folders.map((name) => (
        <label key={name} className="flex items-center gap-3 rounded-lg px-1 py-0.5">
          <span className="min-w-0 flex-1 truncate text-sm text-text-2">{name}</span>
          <DecimalInput
            value={value[name] ?? 0}
            onChange={(v) => {
              const next = { ...value };
              if (v <= 0) delete next[name];
              else next[name] = v;
              onChange(next);
            }}
            className="h-10 w-32 text-right"
          />
          <span className="w-6 text-sm text-muted-foreground">GB</span>
        </label>
      ))}
    </div>
  );
}

function MailSettings() {
  const me = useUser();
  const required = !!useMe().data?.emailRequired;
  const { data: mail } = useQuery({ queryKey: ['admin-mail'], queryFn: () => api.get<{ configured: boolean; host: string | null; port: number; from: string | null }>('/api/admin/mail') });
  const [to, setTo] = useState(me.email ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Field label="메일 서버" hint="NAS 컨테이너 환경 변수(SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM)로 정해요. 비밀번호를 화면에 두지 않으려고요.">
        {mail?.configured ? (
          <div className="grid gap-2 text-sm">
            <span className="text-text-2">
              {mail.host}:{mail.port} · 보내는 주소 {mail.from}
            </span>
            <div className="flex max-w-md gap-2">
              <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="받을 주소" className="h-10" />
              <Button
                type="button"
                variant="glass"
                disabled={busy || !to.includes('@')}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await api.post<{ ok: boolean; message: string }>('/api/admin/mail/test', { to });
                    (r.ok ? toast.success : toast.error)(r.message);
                  } catch (e) {
                    toast.error(errorMessage(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Send /> 테스트 메일
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-warn-soft">아직 설정되지 않았어요. 설정하면 이메일 인증이 저절로 켜져요.</p>
        )}
      </Field>
      <Field label="가입할 때 이메일 인증" hint="메일 서버가 연결돼 있으면 항상 켜져요. 새 회원은 메일로 받은 8자리 코드를 넣어야 승인 대기에 올라가요. 이메일이 없는 기존 회원은 다음 로그인 때 등록해요. 관리자는 제외.">
        <p className={cn('text-sm', required ? 'text-ok-soft' : 'text-muted-foreground')}>{required ? '켜져 있어요.' : '꺼져 있어요. 메일 서버를 연결하면 켜져요.'}</p>
      </Field>
    </>
  );
}

interface PlaceHit {
  name: string;
  where: string;
  lat: number;
  lon: number;
  tz: string | null;
}

/** 서버 위치: shows the place now, finds towns anywhere (Open-Meteo, through the server), or takes coordinates. */
function SkyPlacePicker({
  f,
  cities,
  onPick,
  set,
}: {
  f: Settings;
  cities: { key: string; name: string }[];
  onPick: (p: PlaceHit) => void;
  set: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PlaceHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  /** Another spot than the town picked before: its clock doesn't belong to it any more. */
  const byHand = (k: 'skyLat' | 'skyLon', v: number) => {
    set(k, v);
    set('skyTz', '');
    if (f.skyCity !== 'custom') set('skyCity', 'custom');
  };
  const now = f.skyCity === 'custom' ? f.skyName || '직접 정한 곳' : (cities.find((c) => c.key === f.skyCity)?.name ?? '서울');
  const find = async () => {
    if (!q.trim()) return;
    setBusy(true);
    try {
      setHits((await api.get<{ results: PlaceHit[] }>(`/api/admin/sky/search?q=${encodeURIComponent(q.trim())}`)).results);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid max-w-md gap-2">
      <div className="text-[13px] text-text-2">
        지금: <b className="font-semibold text-foreground">{now}</b>
        {f.skyCity === 'custom' && (
          <span className="tabular text-muted-foreground">
            {' '}
            · {f.skyLat.toFixed(2)}, {f.skyLon.toFixed(2)}
            {f.skyTz ? ` · ${f.skyTz}` : ''}
          </span>
        )}
      </div>
      {/* Not a <form>: this sits inside the settings form, and a form in a form sends its submit on to the outer
          one too (React passes it up), which saved every setting and reloaded the page. Enter is handled here. */}
      <div className="flex gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void find();
          }}
          placeholder="도시·마을 이름 (예: 담양, 파리, Reykjavik)"
          aria-label="위치 찾기"
          enterKeyHint="search"
          className="h-11"
        />
        <Button type="button" variant="outline" disabled={busy || !q.trim()} onClick={() => void find()} className="h-11 shrink-0">
          찾기
        </Button>
      </div>
      {hits && (
        <ul className="max-h-64 overflow-y-auto rounded-xl border border-border" data-lenis-prevent>
          {!hits.length && <li className="px-3 py-3 text-[13px] text-muted-foreground">찾은 곳이 없어요. 다른 이름이나 영어로 찾아 보세요.</li>}
          {hits.map((h, i) => (
            <li key={`${h.lat},${h.lon},${i}`}>
              <button
                type="button"
                onClick={() => {
                  onPick(h);
                  setHits(null);
                  setQ('');
                }}
                className="flex w-full items-baseline gap-2 border-b border-border/60 px-3 py-2.5 text-left last:border-b-0 hover:bg-hover"
              >
                <span className="font-semibold">{h.name}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">{h.where}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!!hits?.length && (
        <p className="text-[11.5px] text-muted-foreground">
          도시 이름:{' '}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="hover:underline">
            Open-Meteo
          </a>
          ,{' '}
          <a href="https://www.geonames.org/" target="_blank" rel="noreferrer" className="hover:underline">
            GeoNames
          </a>{' '}
          (CC BY 4.0)
        </p>
      )}
      <button type="button" onClick={() => setManual(!manual)} className="justify-self-start text-[12.5px] text-link hover:underline">
        {manual ? '위도·경도 닫기' : '위도·경도로 직접 넣기'}
      </button>
      {manual && (
        <div className="grid grid-cols-3 gap-2">
          <Input value={f.skyName} onChange={(e) => set('skyName', e.target.value)} placeholder="이름 (예: 우리 집)" maxLength={40} className="h-11" aria-label="위치 이름" />
          <Input
            type="number"
            step="0.0001"
            min={-90}
            max={90}
            value={f.skyLat}
            onChange={(e) => byHand('skyLat', Number(e.target.value))}
            aria-label="위도"
            className="h-11"
          />
          <Input
            type="number"
            step="0.0001"
            min={-180}
            max={180}
            value={f.skyLon}
            onChange={(e) => byHand('skyLon', Number(e.target.value))}
            aria-label="경도"
            className="h-11"
          />
        </div>
      )}
    </div>
  );
}

function SectionTitle({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <h3 className="flex items-center gap-2 pb-1 pt-6 text-sm font-semibold text-text-2 [&_svg]:size-4 [&_svg]:text-link">
      {icon}
      {title}
    </h3>
  );
}

function SettingsForm() {
  const me = useUser();
  const discordOn = !!me.discordOn;
  // Only the 최고관리자 changes what is public (the server refuses it from other admins too).
  const cdnLocked = !me.top;
  const { data } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () =>
      api.get<{
        settings: Settings;
        defaults: { legalTerms: string; legalPrivacy: string };
        discord?: { clientId: boolean; clientSecret: boolean; redirectUri: string; publicUrlSet: boolean };
        publicUrl: string;
        skyCities: { key: string; name: string }[];
      }>('/api/admin/settings'),
  });
  const [f, setF] = useState<Settings | null>(null);
  const [bump, setBump] = useState(false);
  const [testing, setTesting] = useState(false);
  // What the form was filled from. When the settings change meanwhile (another admin, a renamed folder), only what
  // wasn't touched here follows, and only what was touched here is saved.
  const base = useRef<Settings | null>(null);
  const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  useEffect(() => {
    if (!data) return;
    const was = base.current;
    base.current = data.settings;
    setF((cur) => {
      if (!cur || !was) return data.settings;
      const next = { ...data.settings } as Record<string, unknown>;
      for (const k of Object.keys(cur) as (keyof Settings)[]) if (differs(cur[k], was[k])) next[k] = cur[k];
      return next as unknown as Settings;
    });
  }, [data]);
  const save = useMutation({
    mutationFn: () =>
      api.patch<{ settings: Settings }>('/api/admin/settings', {
        ...Object.fromEntries(
          Object.entries(f!)
            // The built-in draft is stored as '' so it keeps following the site name etc.
            .map(([k, v]) => [k, (k === 'legalTerms' || k === 'legalPrivacy') && v === data?.defaults[k] ? '' : v] as const)
            .filter(([k, v]) => differs(v, base.current?.[k as keyof Settings])),
        ),
        ...(bump ? { bumpLegalVersion: true } : {}),
      }),
    onSuccess: (r) => {
      setBump(false);
      // What was really saved (the server tidies some values up, "  a " → "a"): shown at once, or a value tidied
      // back to what it was would look like a change that isn't saved.
      base.current = r.settings;
      setF(r.settings);
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['legal'] });
      void queryClient.invalidateQueries({ queryKey: ['update'] });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      toast.success('설정을 저장했어요.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!f || !data) return <Skeleton className="h-[480px] rounded-2xl" />;
  const dirty = JSON.stringify(f) !== JSON.stringify(data.settings) || bump;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF((cur) => (cur ? { ...cur, [k]: v } : cur)); // (several in a row all count)
  const num = (k: 'backupKeep' | 'diskAlertPercent' | 'trashDays' | 'maxUploadGB' | 'shareDefaultDays' | 'loginMaxFailures' | 'loginFailWindowMinutes') => (e: React.ChangeEvent<HTMLInputElement>) => set(k, Number(e.target.value.replace(/\D/g, '')) || 0);

  return (
    <form
      className="glass rounded-2xl px-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="divide-y divide-border">
        <Field label="사이트 이름" hint="로고 옆, 브라우저 탭, zip 파일 이름에 쓰여요.">
          <Input value={f.siteName} onChange={(e) => set('siteName', e.target.value)} className="h-11 max-w-sm" />
        </Field>
        <Field label="로그인 화면 제목" hint="로그인 화면 왼쪽의 큰 글씨. 줄을 바꾸면 넓은 화면에서 그대로 줄이 바뀌어요.">
          <textarea
            value={f.loginTitle}
            onChange={(e) => set('loginTitle', e.target.value)}
            rows={2}
            maxLength={60}
            className="w-full max-w-sm resize-none rounded-xl border border-border bg-input px-4 py-3 text-[15px] font-semibold outline-none focus-visible:border-primary/70 focus-visible:ring-4 focus-visible:ring-primary/15"
          />
        </Field>
        <Field label="로그인 화면 안내" hint="제목 아래 작은 글씨. 비우면 기본 문구가 나와요.">
          <textarea
            value={f.loginNotice}
            onChange={(e) => set('loginNotice', e.target.value)}
            rows={3}
            maxLength={300}
            className="w-full max-w-lg resize-none rounded-xl border border-border bg-input px-4 py-3 text-sm outline-none focus-visible:border-primary/70 focus-visible:ring-4 focus-visible:ring-primary/15"
          />
        </Field>
        <Field label="링크 미리보기 설명" hint="디스코드·카카오톡 같은 곳에 이 사이트 링크를 올리면 나오는 카드에서 사이트 이름 아래 글이에요. 비우면 설명 없이 제목과 아이콘만 나와요. 메신저가 카드를 한동안 기억해서, 바꾼 글은 새로 올린 링크부터 보일 수 있어요.">
          <div className="grid w-full max-w-lg gap-2">
            <Input value={f.previewText} onChange={(e) => set('previewText', e.target.value)} maxLength={200} placeholder="비우면 설명 없음" className="h-11" aria-label="사이트 링크 설명" />
            <Input value={f.previewShareText} onChange={(e) => set('previewShareText', e.target.value)} maxLength={200} placeholder="비우면 설명 없음" className="h-11" aria-label="공유 링크 설명" />
            <p className="text-xs text-muted-foreground">위: 사이트 링크, 아래: 공유 링크(/s/...)</p>
          </div>
        </Field>
        <Field label="누구나 가입 신청" hint="끄면 초대 코드가 있는 사람만 가입 신청할 수 있어요. 어느 쪽이든 관리자가 승인해야 들어와요.">
          <Switch checked={f.signupOpen} onCheckedChange={(v) => set('signupOpen', v)} />
        </Field>
        <Field label="CDN 공개 폴더" hint="이 최상위 폴더의 파일(사진·영상·문서 무엇이든)은 로그인 없이 링크로 열려요. 끄면 모든 CDN 링크가 바로 막혀요. 이 폴더는 파일 화면에서 이름을 바꾸거나 옮기거나 지울 수 없고, 여기서만 바꿀 수 있어요. 없는 이름을 넣으면 새로 만들어요.">
          <div className="flex flex-wrap items-center gap-3">
            <Switch checked={f.cdnEnabled} onCheckedChange={(v) => set('cdnEnabled', v)} disabled={cdnLocked} />
            <Input value={f.cdnFolder} onChange={(e) => set('cdnFolder', e.target.value)} disabled={cdnLocked || !f.cdnEnabled} className="h-11 max-w-[220px]" />
            <Globe className="size-4 text-muted-foreground" />
          </div>
          {cdnLocked && <p className="mt-2 text-xs text-muted-foreground">공개 폴더와 CDN 주소는 최고관리자만 바꿀 수 있어요.</p>}
        </Field>
        <Field
          label="CDN 주소"
          hint="비워 두면 이 사이트 주소 뒤에 /cdn/ 이 붙은 링크예요. 다른 도메인을 넣으면 링크가 그 도메인으로 바뀌고, 그 도메인에서는 CDN 파일만 열려요(로그인 화면·관리 화면은 안 열림). 먼저 그 도메인이 이 서버로 오게 DNS 와 리버스 프록시를 설정해 주세요."
        >
          <Input
            value={f.cdnDomain}
            onChange={(e) => set('cdnDomain', e.target.value)}
            placeholder="https://cdn.example.com"
            disabled={cdnLocked || !f.cdnEnabled}
            className="h-11 max-w-sm"
            inputMode="url"
            autoCapitalize="off"
            spellCheck={false}
          />
          <p className="mt-2 break-all text-xs text-muted-foreground">
            링크 모양:{' '}
            <span className="tabular text-foreground/80">
              {f.cdnDomain.trim() ? `${/^[a-z]+:\/\//i.test(f.cdnDomain.trim()) ? '' : 'https://'}${f.cdnDomain.trim().replace(/\/+$/, '')}/파일이름` : `${data.publicUrl}/cdn/파일이름`}
            </span>
          </p>
        </Field>
        <Field
          label="사이트 주소로도 열기"
          hint={`켜 두면 ${data.publicUrl}/cdn/파일이름 링크도 열려요. 끄면 CDN 주소로만 열려요. CDN 주소가 비어 있으면 항상 켜져 있어요.`}
        >
          <Switch checked={f.cdnSitePath || !f.cdnDomain.trim()} onCheckedChange={(v) => set('cdnSitePath', v)} disabled={cdnLocked || !f.cdnEnabled || !f.cdnDomain.trim()} />
        </Field>
        <Field label="업로드 최대 크기" hint="파일 하나당.">
          <div className="flex items-center gap-2">
            <Input inputMode="numeric" value={f.maxUploadGB} onChange={num('maxUploadGB')} className="h-11 w-28" />
            <span className="text-sm text-muted-foreground">GB</span>
            <Upload className="ml-1 size-4 text-muted-foreground" />
          </div>
        </Field>
        <Field label="휴지통 보관 기간" hint="지난 파일은 자동으로 완전히 지워져요.">
          <div className="flex items-center gap-2">
            <Input inputMode="numeric" value={f.trashDays} onChange={num('trashDays')} className="h-11 w-28" />
            <span className="text-sm text-muted-foreground">일</span>
          </div>
        </Field>
        <Field label="공유 링크 기본 기간" hint="링크를 만들 때 먼저 골라져 있는 기간.">
          <div className="grid max-w-sm grid-cols-4 gap-1.5">
            {[1, 7, 30, 0].map((d) => (
              <button
                type="button"
                key={d}
                onClick={() => set('shareDefaultDays', d)}
                className={cn(
                  'h-10 rounded-lg border border-border text-[13px] font-semibold text-text-2 hover:bg-hover',
                  f.shareDefaultDays === d && 'border-primary/50 bg-selected text-foreground',
                )}
              >
                {d ? `${d}일` : '무기한'}
              </button>
            ))}
          </div>
        </Field>

        <Field label="새 버전 알림" hint="서버가 매시 정각에 ghcr.io 에 Aurora 새 버전이 있는지 물어봐요(이 사이트에 대한 것은 보내지 않아요). 새 버전이 나오면 최고관리자 화면 위쪽에 알려요.">
          <Switch checked={f.updateCheck} onCheckedChange={(v) => set('updateCheck', v)} />
        </Field>

        <Field label="드라이브 연결 (WebDAV)" hint="윈도우 탐색기나 다른 앱에서 이 사이트를 네트워크 드라이브처럼 써요. 켜면 회원마다 내 정보에서 앱 비밀번호를 만들어 연결해요. 권한과 용량·속도 제한은 사이트와 똑같아요. 안 쓰면 꺼 두세요.">
          <Switch checked={f.webdav} onCheckedChange={(v) => set('webdav', v)} aria-label="드라이브 연결" />
        </Field>

        <Field label="자동 백업" hint="하루에 한 번 회원·설정·기록이 든 데이터베이스를 데이터 폴더의 backups 에 복사해 둬요. 0 이면 만들지 않아요. 실제 파일은 들어 있지 않고, 같은 디스크에 있으니 데이터 폴더는 NAS 백업으로도 지켜 주세요.">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            최근 <Input inputMode="numeric" value={f.backupKeep} onChange={num('backupKeep')} className="h-11 w-20" aria-label="남길 개수" /> 개 남기기
          </div>
        </Field>
        <Field label="디스크 알림" hint="디스크가 이만큼 차면 활동 기록에 남기고 디스코드로 알려요('사이트 켜짐·꺼짐' 알림을 켰을 때). 0 이면 알리지 않아요.">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Input inputMode="numeric" value={f.diskAlertPercent} onChange={num('diskAlertPercent')} className="h-11 w-20" aria-label="디스크 알림 퍼센트" /> % 이상 찼을 때
          </div>
        </Field>

        <SectionTitle icon={<CloudSun />} title="하늘 배너" />
        <Field
          label="보는 사람 위치 따라가기"
          hint="켜면 각자 있는 곳의 하늘·날씨·시각이 보여요. 먼저 브라우저가 위치를 물어보고(허락하면 약 1km 단위로만 씀), 거절하면 접속 IP 로 대략적인 도시를 찾고, 그것도 안 되면 아래 '서버 위치'를 써요. 위치는 저장하지 않아요."
        >
          <Switch checked={f.skyViewer} onCheckedChange={(v) => set('skyViewer', v)} />
        </Field>
        <Field label="서버 위치" hint="위치를 모를 때(또는 위 스위치를 끄면 모두에게) 하늘이 따라가는 곳이에요. 외국 도시나 작은 마을도 찾을 수 있어요.">
          <SkyPlacePicker
            f={f}
            cities={data.skyCities}
            onPick={(p) => setF((cur) => (cur ? { ...cur, skyCity: 'custom', skyName: p.name, skyLat: p.lat, skyLon: p.lon, skyTz: p.tz ?? '' } : cur))}
            set={set}
          />
        </Field>
        <Field label="날씨 반영" hint="켜면 서버가 30분마다 Open-Meteo 에 그 위치의 날씨를 물어봐요(보내는 건 위치 좌표뿐, 회원 정보는 보내지 않아요). 구름·비·눈·안개가 하늘에 나타나요. 끄면 맑은 하늘로 보여요.">
          <Switch checked={f.skyWeather} onCheckedChange={(v) => set('skyWeather', v)} />
        </Field>

        <SectionTitle icon={<Mail />} title="이메일 인증" />
        <MailSettings />

        <SectionTitle icon={<FileText />} title="약관·개인정보 처리방침" />
        <Field label="운영자" hint="처리방침의 '개인정보 보호책임자'에 들어가요. 실명이 아니어도 돼요.">
          <div className="grid max-w-md gap-2">
            <Input value={f.legalOperator} onChange={(e) => set('legalOperator', e.target.value)} placeholder="이름 (예: 홍길동)" className="h-11" />
            <Input value={f.legalContact} onChange={(e) => set('legalContact', e.target.value)} placeholder="연락처 (이메일, 디스코드 아이디 등)" className="h-11" />
          </div>
        </Field>
        <Field label="시행일" hint="약관과 처리방침 끝의 '부칙'에 들어가는 날짜예요. '다시 동의 받기'를 켜고 저장하면 오늘로 바뀌어요. 같이 날짜를 고르면 고른 날짜가 들어가요.">
          <Input type="date" value={f.legalDate} onChange={(e) => e.target.value && set('legalDate', e.target.value)} className="h-11 max-w-[200px]" />
        </Field>
        <Field label="동의 받기" hint="켜면 가입할 때와, 약관이 바뀐 뒤 로그인할 때 동의해야 이용할 수 있어요. 관리자는 제외.">
          <Switch checked={f.legalRequired} onCheckedChange={(v) => set('legalRequired', v)} />
        </Field>
        {(
          [
            ['legalTerms', '이용약관', '/terms'],
            ['legalPrivacy', '개인정보 처리방침', '/privacy'],
          ] as const
        ).map(([k, label, href]) => (
          <Field
            key={k}
            label={label}
            hint="# 제목, ## 소제목, - 목록. {{site}} {{operator}} {{contact}} {{trashDays}} {{logDays}} {{failDays}} {{backupKeep}} {{date}} 는 실제 값으로 바뀌어요. {{date}} 는 위의 시행일이에요."
          >
            <textarea
              value={f[k] || data.defaults[k]}
              onChange={(e) => set(k, e.target.value)}
              rows={10}
              className="w-full resize-y rounded-xl border border-border bg-input px-4 py-3 font-mono text-[13px] leading-relaxed outline-none focus-visible:border-primary/70 focus-visible:ring-4 focus-visible:ring-primary/15"
            />
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
              <a href={href} target="_blank" rel="noreferrer" className="text-link hover:underline">
                지금 공개된 내용 보기
              </a>
              <button type="button" className="text-muted-foreground hover:text-foreground hover:underline" onClick={() => set(k, data.defaults[k])}>
                기본 초안으로 되돌리기
              </button>
            </div>
          </Field>
        ))}
        <Field label="회원에게 다시 동의 받기" hint={`지금 버전 ${f.legalVersion} (${data.settings.legalDate} 시행). 켜고 저장하면 버전이 올라가고, 회원은 다음 로그인 때 다시 동의해야 해요. 오타만 고쳤으면 끄고 저장하세요.`}>
          <Switch checked={bump} onCheckedChange={setBump} />
        </Field>

        <SectionTitle icon={<Gauge />} title="속도 제한" />
        <Field label="기본 속도" hint="회원마다 따로 정하지 않았을 때 적용돼요. 비우면 제한 없음. 관리자는 제한되지 않아요. 여러 개를 동시에 받거나 올려도 합쳐서 이 속도예요.">
          <div className="grid max-w-md gap-1.5">
            {(
              [
                ['speedDownloadMBps', '회원 다운로드'],
                ['speedUploadMBps', '회원 업로드'],
                ['speedShareMBps', '공유 링크 방문자 다운로드 (IP 마다)'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-3 rounded-lg px-1 py-0.5">
                <span className="min-w-0 flex-1 truncate text-sm text-text-2">{label}</span>
                <DecimalInput value={f[k] || 0} onChange={(v) => set(k, v)} className="h-10 w-28 text-right" />
                <span className="w-10 text-sm text-muted-foreground">MB/s</span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">참고: 1 MB/s ≈ 8 Mbps. 영상 1080p 재생은 보통 1~2 MB/s 면 충분해요.</p>
        </Field>
        <Field label="열어 보기·재생에도 적용" hint="끄면 미리보기와 영상 재생은 빠르게 돼요. 켜면 속도가 낮을 때 영상이 끊길 수 있어요.">
          <Switch checked={f.speedLimitViewing} onCheckedChange={(v) => set('speedLimitViewing', v)} />
        </Field>

        <SectionTitle icon={<HardDrive />} title="폴더 용량 제한" />
        <Field label="폴더별 최대 용량" hint="이 크기를 넘게 올리려 하면 막아요. 관리자도 똑같이 적용돼요. 비우면 제한 없음.">
          <FolderQuotas value={f.folderQuotas} onChange={(v) => set('folderQuotas', v)} />
        </Field>

        <SectionTitle icon={<ShieldAlert />} title="보안" />
        <Field
          label="로그인 실패 차단"
          hint="같은 IP, 또는 같은 기기(브라우저)에서 이 기간 안에 이만큼 틀리면, 관리자가 풀어 줄 때까지 그 IP 와 기기를 막아요. (관리 → 접속 기기) 따로, 한 아이디가 어디서든 15분 안에 10번 틀리면 그 아이디는 15분 동안 잠겨요."
        >
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Input inputMode="numeric" value={f.loginFailWindowMinutes} onChange={num('loginFailWindowMinutes')} className="h-11 w-32" aria-label="기간(분)" />
            <span>분 안에</span>
            <Input inputMode="numeric" value={f.loginMaxFailures} onChange={num('loginMaxFailures')} className="h-11 w-20" aria-label="횟수" />
            <span>번 이상 틀리면 차단</span>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">= {minutesInWords(f.loginFailWindowMinutes)}</p>
        </Field>
        <Field label="LAN 도 차단" hint="꺼 두면 집 안(LAN·Tailscale)에서는 아무리 틀려도 막히지 않아요. 내가 갇히지 않게 꺼 두는 걸 추천해요.">
          <Switch checked={f.blockLan} onCheckedChange={(v) => set('blockLan', v)} />
        </Field>
        <Field label="차단되면 사이트 전체 막기" hint="끄면 로그인·가입·공유 비밀번호만 막혀요. 켜면 그 IP 는 아무것도 못 열어요.">
          <Switch checked={f.blockWholeSite} onCheckedChange={(v) => set('blockWholeSite', v)} />
        </Field>

        <SectionTitle icon={<Bell />} title="디스코드" />
        <Field
          label="회원 디스코드 연결 받기"
          hint={
            discordOn
              ? '켜면 회원은 디스코드 계정을 연결해야 사이트를 쓸 수 있어요(지금 회원은 다음에 들어올 때). 다른 관리자도 해야 하고, 최고관리자만 제외. 회원 목록에서 누가 어떤 계정인지 보여요.'
              : '아직 디스코드 앱이 설정되지 않아서 꺼져 있는 것과 같아요. NAS 컨테이너 환경 변수에 DISCORD_CLIENT_ID 와 DISCORD_CLIENT_SECRET 을 넣으면 켜져요.'
          }
        >
          <div className="grid gap-3">
            <Switch checked={f.discordLinkRequired} onCheckedChange={(v) => set('discordLinkRequired', v)} />
            {data?.discord && <DiscordSetup d={data.discord} />}
          </div>
        </Field>
        <Field label="웹훅 주소" hint="디스코드 채널 설정 → 연동 → 웹후크 → 새 웹후크 → 'Webhook URL 복사'. 비우면 알림을 보내지 않아요.">
          <div className="flex max-w-xl flex-wrap gap-2">
            <Input
              value={f.discordWebhook}
              onChange={(e) => set('discordWebhook', e.target.value.trim())}
              placeholder="https://discord.com/api/webhooks/…"
              className="h-11 min-w-0 flex-1 font-mono text-[13px]"
              autoComplete="off"
            />
            <Button
              type="button"
              variant="glass"
              disabled={!f.discordWebhook || testing}
              onClick={async () => {
                setTesting(true);
                try {
                  const r = await api.post<{ ok: boolean; message: string }>('/api/admin/notify/test', { webhook: f.discordWebhook });
                  (r.ok ? toast.success : toast.error)(r.message);
                } catch (e) {
                  toast.error(errorMessage(e));
                } finally {
                  setTesting(false);
                }
              }}
            >
              <Send /> 테스트 보내기
            </Button>
          </div>
        </Field>
        <Field label="알림 보낼 일" hint="활동 기록에 남는 일 중에서 골라요. '읽기'는 아주 많아질 수 있어요.">
          <div className="flex max-w-xl flex-wrap gap-1.5">
            {NOTIFY_GROUPS.map((g) => {
              const on = f.discordEvents.includes(g.value);
              return (
                <label
                  key={g.value}
                  className={cn('flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-hover', on && 'border-primary/50 bg-selected')}
                  title={g.hint}
                >
                  <Checkbox
                    checked={on}
                    onCheckedChange={(c) => set('discordEvents', c === true ? [...f.discordEvents, g.value] : f.discordEvents.filter((x) => x !== g.value))}
                  />
                  {g.label}
                </label>
              );
            })}
          </div>
        </Field>
      </div>
      <div className="sticky bottom-[96px] -mx-5 flex items-center justify-end gap-3 rounded-b-2xl border-t border-border bg-[var(--glass-strong)] px-5 py-4 lg:bottom-0">
        {dirty && <span className="mr-auto text-xs text-warn-soft">저장하지 않은 변경이 있어요.</span>}
        <Button type="button" variant="ghost" disabled={!dirty} onClick={() => setF(data.settings)}>
          되돌리기
        </Button>
        <Button type="submit" variant="primary" disabled={!dirty || save.isPending}>
          <Save /> 저장
        </Button>
      </div>
    </form>
  );
}

function Sessions() {
  const { data, isLoading } = useQuery({ queryKey: ['admin-sessions'], queryFn: () => api.get<{ sessions: SessionRow[] }>('/api/admin/sessions') });
  const [confirmAll, setConfirmAll] = useState(false);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-sessions'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-system'] });
  };
  const kick = useMutation({
    mutationFn: (id: string) => api.del(`/api/admin/sessions/${id}`),
    onSuccess: () => {
      toast.success('로그아웃시켰어요.');
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const blocks = useQuery({
    queryKey: ['admin-blocks'],
    queryFn: () =>
      api.get<{ blocks: { kind: 'ip' | 'device'; id: string; label: string; ip: string | null; blockedAt: number; failures: number; country: string | null; usernames: string[] }[] }>(
        '/api/admin/blocks',
      ),
  });
  const lift = useMutation({
    mutationFn: (id: string) => api.del(`/api/admin/blocks/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast.success('차단을 풀었어요.');
      void queryClient.invalidateQueries({ queryKey: ['admin-blocks'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (isLoading) return <Skeleton className="h-64 rounded-2xl" />;
  const list = data?.sessions ?? [];
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-muted-foreground">지금 로그인된 기기 {list.length}개. 비밀번호가 새어 나간 것 같으면 모두 로그아웃시키세요.</p>
        <Button variant="danger-ghost" onClick={() => setConfirmAll(true)} disabled={list.length <= 1}>
          <LogOut /> 나 빼고 모두 로그아웃
        </Button>
      </div>
      <ul className="stagger glass divide-y divide-border/60 overflow-hidden rounded-2xl">
        {list.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <Avatar name={s.name} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <span className="truncate">{s.name}</span>
                {s.role === 'admin' && <Badge tone="violet">관리자</Badge>}
                {s.current && <Badge tone="ok">지금 이 기기</Badge>}
              </div>
              <div className="tabular truncate text-xs text-muted-foreground">
                @{s.username} · {describeUA(s.ua)} · {s.ip ?? 'IP 모름'}
                {isLanIp(s.ip) ? ' (LAN)' : s.country ? ` (${countryName(s.country)})` : ''}
              </div>
              <div className="tabular truncate text-xs text-muted-foreground">
                마지막 활동 <Ago ms={s.lastSeenAt} /> · <Ago ms={s.createdAt} /> 로그인 · {formatDate(s.expiresAt)}까지
              </div>
            </div>
            {!s.current && (
              <Button variant="ghost" size="sm" onClick={() => kick.mutate(s.id)}>
                <LogOut /> 로그아웃
              </Button>
            )}
          </li>
        ))}
      </ul>
      <h3 className="mt-5 flex items-center gap-2 text-[15px] font-semibold">
        <ShieldAlert className="size-4 text-danger-soft" /> 차단된 IP·기기 {blocks.data?.blocks.length ? <span className="text-muted-foreground">{blocks.data.blocks.length}개</span> : null}
      </h3>
      {!blocks.data?.blocks.length ? (
        <p className="text-sm text-muted-foreground">차단된 IP 나 기기가 없어요.</p>
      ) : (
        <ul className="stagger glass divide-y divide-border/60 overflow-hidden rounded-2xl">
          {blocks.data.blocks.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-danger/15 text-danger-soft">
                <ShieldAlert className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="tabular truncate text-sm font-semibold">
                  {b.kind === 'device' ? `기기 ${b.label}…` : b.label}
                  {b.kind === 'device' && b.ip && <span className="font-normal text-muted-foreground"> · 마지막 IP {b.ip}</span>}
                  {b.country && <span className="font-normal text-muted-foreground"> · {countryName(b.country)}</span>}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {formatDate(b.blockedAt, true)} 차단 · {b.failures}번 틀림{b.usernames.length ? ` · 넣은 아이디: ${b.usernames.join(', ')}` : ''}
                </div>
              </div>
              <Button variant="ghost" size="sm" disabled={lift.isPending} onClick={() => lift.mutate(b.id)}>
                차단 풀기
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title="나 빼고 모두 로그아웃시킬까요?"
        description="다른 사람과 다른 기기는 다시 로그인해야 해요."
        confirmLabel="모두 로그아웃"
        danger
        onConfirm={async () => {
          const r = await api.post<{ removed: number }>('/api/admin/sessions/revoke-others');
          toast.success(`${r.removed}개 기기를 로그아웃시켰어요.`);
          refresh();
        }}
      />
    </div>
  );
}

const TABS = ['overview', 'members', 'screens', 'settings', 'sessions', 'activity'];

export function ManagePage() {
  usePageTitle('관리');
  // The open tab lives in the address (?tab=members) so links and the back button work.
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab') ?? '') ? params.get('tab')! : 'overview';
  const { data: stats } = useQuery({ queryKey: ['admin-stats'], queryFn: () => api.get<{ pending: number }>('/api/admin/stats'), refetchInterval: 30_000 });
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8">
      <section className="mb-6">
        <p className="text-[13px] text-muted-foreground">서버 상태, 회원, 화면 권한, 설정, 로그인된 기기, 활동 기록</p>
        <h1 className="mt-0.5 text-[22px] font-bold tracking-tight sm:text-[24px]">관리</h1>
      </section>
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'overview' ? {} : { tab: v }, { replace: true })}>
        <TabsList className="mb-4 inline-grid w-full max-w-[760px]">
          <TabsTrigger value="overview">개요</TabsTrigger>
          <TabsTrigger value="members">
            <span className="inline-flex items-center gap-1.5">
              회원
              {!!stats?.pending && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-warn px-1 text-[11px] font-bold text-[#2a1a00]">{stats.pending}</span>}
            </span>
          </TabsTrigger>
          <TabsTrigger value="screens">화면 권한</TabsTrigger>
          <TabsTrigger value="settings">설정</TabsTrigger>
          <TabsTrigger value="sessions">접속 기기</TabsTrigger>
          <TabsTrigger value="activity">활동 기록</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="outline-none">
          <Overview />
        </TabsContent>
        <TabsContent value="members" className="outline-none">
          <MembersPanel />
        </TabsContent>
        <TabsContent value="screens" className="outline-none">
          <ScreensPanel />
        </TabsContent>
        <TabsContent value="settings" className="outline-none">
          <SettingsForm />
        </TabsContent>
        <TabsContent value="sessions" className="outline-none">
          <Sessions />
        </TabsContent>
        <TabsContent value="activity" className="outline-none">
          <ActivityLog />
        </TabsContent>
      </Tabs>
    </div>
  );
}
