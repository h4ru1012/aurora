import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  Activity,
  Download,
  Eye,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Gauge,
  Globe,
  KeyRound,
  Link2,
  LogIn,
  LogOut,
  Mail,
  PanelsTopLeft,
  Pencil,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  Wrench,
  X,
  FileArchive,
  Laptop,
  MessageCircle,
  Database,
  AppWindow,
  Copy,
  HardDrive,
  FilePen,
  PackageOpen,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Avatar } from './AppShell';
import { Button } from './ui/button';
import { EmptyState, Skeleton, Spinner } from './ui/misc';
import { Input } from './ui/input';
import { api, startDownload, type ActivityRow, type User } from '@/lib/api';
import { countryName, describeUA, isLanIp } from '@/lib/ua';
import { cn, formatBytes } from '@/lib/utils';

type Tone = 'auth' | 'read' | 'write' | 'share' | 'cdn' | 'admin' | 'fail';

const ACTIONS: Record<string, { label: string; icon: ReactNode; tone: Tone }> = {
  visit: { label: '사이트 접속', icon: <Globe />, tone: 'auth' },
  preview: { label: '링크 미리보기', icon: <Globe />, tone: 'read' },
  login: { label: '로그인', icon: <LogIn />, tone: 'auth' },
  'login-fail': { label: '로그인 실패', icon: <ShieldAlert />, tone: 'fail' },
  logout: { label: '로그아웃', icon: <LogOut />, tone: 'auth' },
  signup: { label: '가입 신청', icon: <UserPlus />, tone: 'auth' },
  password: { label: '비밀번호 변경', icon: <KeyRound />, tone: 'auth' },
  'find-id': { label: '아이디 찾기', icon: <KeyRound />, tone: 'auth' },
  'password-reset-request': { label: '비밀번호 찾기 코드 보냄', icon: <KeyRound />, tone: 'auth' },
  'password-reset': { label: '비밀번호 찾기로 새로 정함', icon: <KeyRound />, tone: 'auth' },
  profile: { label: '이름 변경', icon: <Pencil />, tone: 'auth' },
  consent: { label: '약관 동의', icon: <ShieldCheck />, tone: 'auth' },
  withdraw: { label: '회원 탈퇴', icon: <UserX />, tone: 'auth' },
  'email-verified': { label: '메일 인증 완료', icon: <Mail />, tone: 'auth' },
  'email-change': { label: '이메일 변경', icon: <Mail />, tone: 'auth' },
  'discord-link': { label: '디스코드 연결', icon: <MessageCircle />, tone: 'auth' },
  '2fa-on': { label: '2단계 인증 켬', icon: <ShieldCheck />, tone: 'auth' },
  '2fa-off': { label: '2단계 인증 끔', icon: <ShieldAlert />, tone: 'auth' },
  '2fa-recovery': { label: '복구 코드 새로 받음', icon: <ShieldCheck />, tone: 'auth' },
  'passkey-add': { label: '패스키 만듦', icon: <KeyRound />, tone: 'auth' },
  'passkey-delete': { label: '패스키 지움', icon: <KeyRound />, tone: 'auth' },
  'app-password-add': { label: '앱 비밀번호 만듦', icon: <KeyRound />, tone: 'auth' },
  'app-password-delete': { label: '앱 비밀번호 지움', icon: <KeyRound />, tone: 'auth' },
  browse: { label: '폴더 열기', icon: <FolderOpen />, tone: 'read' },
  page: { label: '화면 열기', icon: <AppWindow />, tone: 'read' },
  view: { label: '열어 보기', icon: <Eye />, tone: 'read' },
  download: { label: '내려받기', icon: <Download />, tone: 'read' },
  zip: { label: 'zip 내려받기', icon: <FileArchive />, tone: 'read' },
  search: { label: '검색', icon: <Search />, tone: 'read' },
  upload: { label: '올리기', icon: <Upload />, tone: 'write' },
  'upload-cancel': { label: '올리기 취소', icon: <X />, tone: 'write' },
  mkdir: { label: '새 폴더', icon: <FolderPlus />, tone: 'write' },
  rename: { label: '이름 바꾸기', icon: <Pencil />, tone: 'write' },
  move: { label: '옮기기', icon: <FolderInput />, tone: 'write' },
  copy: { label: '복사', icon: <Copy />, tone: 'write' },
  unzip: { label: '압축 풀기', icon: <PackageOpen />, tone: 'write' },
  edit: { label: '글 고치기', icon: <FilePen />, tone: 'write' },
  delete: { label: '휴지통으로', icon: <Trash2 />, tone: 'write' },
  restore: { label: '되살리기', icon: <RotateCcw />, tone: 'write' },
  purge: { label: '완전히 삭제', icon: <Trash2 />, tone: 'write' },
  share: { label: '공유 링크 만들기', icon: <Link2 />, tone: 'share' },
  'share-edit': { label: '공유 링크 수정', icon: <Link2 />, tone: 'share' },
  'share-delete': { label: '공유 링크 끄기', icon: <Link2 />, tone: 'share' },
  'share-view': { label: '공유 링크로 열어 보기', icon: <Eye />, tone: 'share' },
  'share-download': { label: '공유 링크로 내려받기', icon: <Download />, tone: 'share' },
  'share-zip': { label: '공유 링크 zip', icon: <FileArchive />, tone: 'share' },
  'share-upload': { label: '받기 링크로 받음', icon: <Upload />, tone: 'share' },
  'share-unlock': { label: '공유 링크 비밀번호 통과', icon: <ShieldCheck />, tone: 'share' },
  'share-unlock-fail': { label: '공유 링크 비밀번호 틀림', icon: <ShieldAlert />, tone: 'fail' },
  cdn: { label: 'CDN 으로 가져감', icon: <Globe />, tone: 'cdn' },
  'member-approve': { label: '가입 승인', icon: <UserCheck />, tone: 'admin' },
  'member-reject': { label: '가입 거절', icon: <UserX />, tone: 'admin' },
  'member-role': { label: '권한 변경', icon: <ShieldCheck />, tone: 'admin' },
  'member-status': { label: '정지/해제', icon: <UserX />, tone: 'admin' },
  'member-edit': { label: '회원 정보 변경', icon: <Pencil />, tone: 'admin' },
  'member-folders': { label: '볼 수 있는 폴더 변경', icon: <FolderOpen />, tone: 'admin' },
  'member-password': { label: '비밀번호 새로 정함', icon: <KeyRound />, tone: 'admin' },
  'member-discord': { label: '디스코드 연결 끊음', icon: <MessageCircle />, tone: 'admin' },
  'member-delete': { label: '계정 삭제', icon: <UserX />, tone: 'admin' },
  'member-groups': { label: '회원의 그룹 변경', icon: <Users />, tone: 'admin' },
  'member-limits': { label: '용량·속도 제한 변경', icon: <Gauge />, tone: 'admin' },
  'member-screens': { label: '볼 수 있는 화면 변경', icon: <PanelsTopLeft />, tone: 'admin' },
  'group-create': { label: '그룹 만들기', icon: <Users />, tone: 'admin' },
  'group-edit': { label: '그룹 수정', icon: <Users />, tone: 'admin' },
  'group-delete': { label: '그룹 지우기', icon: <Users />, tone: 'admin' },
  'ip-blocked': { label: 'IP 차단', icon: <ShieldAlert />, tone: 'fail' },
  'ip-unblock': { label: 'IP 차단 풀기', icon: <ShieldCheck />, tone: 'admin' },
  'invite-create': { label: '초대 코드 만들기', icon: <Ticket />, tone: 'admin' },
  'invite-delete': { label: '초대 코드 지우기', icon: <Ticket />, tone: 'admin' },
  settings: { label: '설정 변경', icon: <Settings />, tone: 'admin' },
  'session-end': { label: '기기 로그아웃시킴', icon: <Laptop />, tone: 'admin' },
  'session-end-all': { label: '모든 기기 로그아웃', icon: <Laptop />, tone: 'admin' },
  maintenance: { label: '유지보수 실행', icon: <Wrench />, tone: 'admin' },
  backup: { label: '백업 내려받기', icon: <Database />, tone: 'admin' },
  'export-log': { label: '활동 기록 저장', icon: <Download />, tone: 'admin' },
  'disk-low': { label: '디스크가 거의 참', icon: <HardDrive />, tone: 'fail' },
  'disk-ok': { label: '디스크에 여유 생김', icon: <HardDrive />, tone: 'admin' },
  '2fa-reset': { label: '2단계 인증 풀어 줌', icon: <ShieldAlert />, tone: 'admin' },
  setup: { label: '설치 마법사 완료', icon: <Settings />, tone: 'admin' },
  'clear-log': { label: '활동 기록 지움', icon: <Trash2 />, tone: 'admin' },
};

const TONE: Record<Tone, string> = {
  auth: 'bg-primary/15 text-link',
  read: 'bg-[#3b82f6]/12 text-[#2563eb] dark:text-[#AFC3F8]',
  write: 'bg-[#8b5cf6]/14 text-[#7c3aed] dark:text-[#C3A7EE]',
  share: 'bg-ok/12 text-ok-soft',
  cdn: 'bg-accent-2/14 text-accent-2',
  admin: 'bg-warn/12 text-warn-soft',
  fail: 'bg-danger/15 text-danger-soft',
};

const KINDS: { value: string; label: string }[] = [
  { value: '', label: '전체' },
  { value: 'auth', label: '로그인' },
  { value: 'read', label: '읽기' },
  { value: 'write', label: '편집' },
  { value: 'share', label: '공유' },
  { value: 'cdn', label: 'CDN' },
  { value: 'admin', label: '관리' },
  { value: 'fail', label: '실패' },
];

/** The action picker: every action, under the same headings as the buttons. */
const TONE_LABEL: Record<Tone, string> = { auth: '로그인·계정', read: '읽기', write: '편집', share: '공유', cdn: 'CDN', admin: '관리', fail: '실패·차단' };
const ACTION_GROUPS = (Object.keys(TONE_LABEL) as Tone[]).map((tone) => ({
  tone,
  label: TONE_LABEL[tone],
  items: Object.entries(ACTIONS).filter(([, a]) => a.tone === tone).map(([value, a]) => [value, a.label] as const),
}));

const time = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const full = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full', timeStyle: 'medium' });
const day = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });

function dayLabel(ms: number) {
  const d = new Date(ms).toDateString();
  if (d === new Date().toDateString()) return '오늘';
  if (d === new Date(Date.now() - 86_400_000).toDateString()) return '어제';
  return day.format(ms);
}

function Where({ ip, country }: { ip: string | null; country: string | null }) {
  if (!ip) return <span className="text-muted-foreground">—</span>;
  const lan = isLanIp(ip);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="tabular truncate">{ip}</span>
      {lan ? (
        <span className="rounded border border-border px-1 text-[10px] font-semibold text-muted-foreground">LAN</span>
      ) : country ? (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <Globe className="size-3" />
          {countryName(country)}
        </span>
      ) : null}
    </span>
  );
}

function Row({ r }: { r: ActivityRow }) {
  const [open, setOpen] = useState(false);
  const known = ACTIONS[r.action] ?? { label: r.action, icon: <Activity />, tone: 'read' as Tone };
  // Opening a place rather than a folder: 스토리지 itself, the 컨테이너 list, or someone's 컨테이너 (same as server/notify.ts).
  const place =
    r.action === 'page' && r.detail ? `${r.detail} 접속`
    : r.action !== 'browse' ? null
    : r.userId === null && r.path.startsWith('s/') ? '공유 링크 열기'
    : r.path === '' ? '스토리지 접속'
    : r.path === '컨테이너' ? '컨테이너 접속'
    : /^컨테이너\/[^/]+$/.test(r.path) ? (r.role === 'admin' ? '컨테이너 열기' : '컨테이너 접속')
    : null;
  const a = place ? { ...known, label: place } : known;
  const who = r.name ?? (r.action === 'login-fail' ? '알 수 없는 사람' : r.action.startsWith('disk-') ? '서버' : '방문자');
  return (
    <li className={cn('border-b border-border/60 last:border-b-0', open && 'bg-tint/[0.02]')}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="grid w-full grid-cols-[52px_1fr] items-start gap-x-3 px-4 py-2.5 text-left outline-none hover:bg-hover focus-visible:bg-hover xl:grid-cols-[70px_minmax(120px,160px)_minmax(240px,1fr)_minmax(150px,210px)_minmax(110px,160px)] xl:items-center"
      >
        <span className="tabular pt-0.5 text-xs text-muted-foreground xl:pt-0">{time.format(r.at)}</span>
        <span className="flex min-w-0 items-center gap-2 xl:order-none">
          {r.name ? <Avatar name={r.name} className="size-6 text-[11px]" /> : <span className="grid size-6 place-items-center rounded-full bg-tint/[0.06] text-[11px] text-muted-foreground">?</span>}
          <span className={cn('truncate text-sm font-medium', !r.name && 'text-muted-foreground')}>{who}</span>
        </span>
        <span className="col-start-2 mt-1 flex min-w-0 items-center gap-2 xl:col-start-auto xl:mt-0">
          <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold [&_svg]:size-3.5', TONE[a.tone])}>
            {a.icon}
            {a.label}
          </span>
          <span className="min-w-0 truncate text-[13px] text-text-2">
            {r.path && <span>/{r.path}</span>}
            {r.path && r.detail && <span className="text-muted-foreground"> · </span>}
            {/* A tab's name is already in the label. */}
            {r.detail && r.action !== 'page' && <span className="text-muted-foreground">{r.detail}</span>}
          </span>
        </span>
        <span className="col-start-2 mt-1 min-w-0 truncate text-xs text-text-2 xl:col-start-auto xl:mt-0">
          <Where ip={r.ip} country={r.country} />
        </span>
        <span className="col-start-2 truncate text-xs text-muted-foreground xl:col-start-auto">{describeUA(r.ua)}</span>
      </button>
      {open && (
        <div className="grid gap-1.5 px-4 pb-3 text-xs text-muted-foreground xl:pl-[94px]">
          <div>
            <span className="text-text-2">시각</span> · {full.format(r.at)}
          </div>
          {r.username && (
            <div>
              <span className="text-text-2">계정</span> · @{r.username}
            </div>
          )}
          {r.path && (
            <div className="break-all">
              <span className="text-text-2">위치</span> · /{r.path}
            </div>
          )}
          {r.detail && (
            <div className="break-all">
              <span className="text-text-2">내용</span> · {r.detail}
            </div>
          )}
          {r.bytes > 0 && (
            <div>
              <span className="text-text-2">크기</span> · {formatBytes(r.bytes)}
            </div>
          )}
          <div>
            <span className="text-text-2">IP</span> · {r.ip ?? '—'}
            {r.country && ` (${countryName(r.country)})`}
            {isLanIp(r.ip) && ' (LAN)'}
          </div>
          <div className="break-all">
            <span className="text-text-2">기기</span> · {r.ua ?? '—'}
          </div>
        </div>
      )}
    </li>
  );
}

/** The whole site's log (관리), or with `mine` just the logged-in member's own (내 정보). */
export function ActivityLog({ mine = false }: { mine?: boolean } = {}) {
  const [kind, setKind] = useState('');
  const [action, setAction] = useState('');
  const [user, setUser] = useState('');
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 300);
    return () => clearTimeout(t);
  }, [qInput]);

  const { data: users } = useQuery({ queryKey: ['admin-users'], queryFn: () => api.get<{ users: User[] }>('/api/admin/users'), enabled: !mine });
  // The chosen days as this browser's midnights ("to" up to the end of that day).
  const midnight = (day: string, plus: number) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8)) + plus).getTime();
  const filters: [string, string][] = Object.entries({ kind, action, user, q, from: from && String(midnight(from, 0)), to: to && String(midnight(to, 1)) }).filter(([, v]) => v);
  const log = useInfiniteQuery({
    queryKey: ['admin-activity', mine, kind, action, user, q, from, to],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: '100' });
      if (pageParam) p.set('before', String(pageParam));
      for (const [k, v] of filters) p.set(k, v);
      return api.get<{ activity: ActivityRow[]; more: boolean }>(mine ? `/api/me/activity?${p}` : `/api/admin/activity?${p}`);
    },
    getNextPageParam: (last) => (last.more ? last.activity[last.activity.length - 1]?.id : undefined),
    // New lines show up within a few seconds (only while this page is open and the tab is in front).
    refetchInterval: 5_000,
  });
  const rows = log.data?.pages.flatMap((p) => p.activity) ?? [];

  // Group by day.
  const groups: { label: string; rows: ActivityRow[] }[] = [];
  for (const r of rows) {
    const label = dayLabel(r.at);
    if (groups[groups.length - 1]?.label !== label) groups.push({ label, rows: [] });
    groups[groups.length - 1].rows.push(r);
  }

  return (
    <div className="grid gap-3">
      {!mine && (
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-tint/[0.03] p-1">
          {KINDS.map((k) => (
            <button
              key={k.value}
              onClick={() => (setKind(k.value), setAction(''))}
              className={cn(
                'h-8 rounded-lg px-3 text-[13px] font-semibold text-muted-foreground hover:text-foreground',
                kind === k.value && 'bg-tint/[0.08] text-foreground',
                kind === k.value && k.value === 'fail' && 'bg-danger/15 text-danger-soft',
              )}
            >
              {k.label}
            </button>
          ))}
        </div>
        <label className="relative">
          <Activity className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <select
            value={action}
            onChange={(e) => setAction(e.target.value)}
            aria-label="행동"
            className="h-10 max-w-[220px] appearance-none rounded-xl border border-border bg-tint/[0.03] pl-9 pr-8 text-[13px] text-text-2 outline-none focus-visible:border-primary/60"
          >
            <option value="">모든 행동</option>
            {ACTION_GROUPS.map((g) => (
              <optgroup key={g.tone} label={g.label}>
                {g.items.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="relative">
          <Users className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <select
            value={user}
            onChange={(e) => setUser(e.target.value)}
            className="h-10 appearance-none rounded-xl border border-border bg-tint/[0.03] pl-9 pr-8 text-[13px] text-text-2 outline-none focus-visible:border-primary/60"
          >
            <option value="">모든 사람</option>
            <option value="guest">방문자 (로그인 안 함)</option>
            {users?.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} (@{u.username})
              </option>
            ))}
          </select>
        </label>
        <label className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="경로, IP, 이름으로 찾기"
            className="h-10 w-full rounded-xl border border-border bg-tint/[0.03] pl-9 pr-3 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-primary/60"
          />
        </label>
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="이날부터" className="h-10 w-[142px] rounded-xl text-[13px]" />~
          <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="이날까지" className="h-10 w-[142px] rounded-xl text-[13px]" />
        </span>
        <Button variant="glass" className="h-10 rounded-xl" onClick={() => startDownload(`/api/admin/activity.csv?${new URLSearchParams(filters)}`)} title="지금 고른 기록을 엑셀에서 열 수 있는 파일로 받아요">
          <Download /> 저장
        </Button>
        {log.isFetching && !log.isFetchingNextPage && <Spinner className="size-4" />}
      </div>
      )}

      {log.isLoading ? (
        <Skeleton className="h-80 rounded-2xl" />
      ) : !rows.length ? (
        <div className="glass rounded-2xl">
          <EmptyState icon={<Activity />} title="기록이 없어요." />
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="hidden h-10 grid-cols-[70px_minmax(120px,160px)_minmax(240px,1fr)_minmax(150px,210px)_minmax(110px,160px)] items-center gap-x-3 border-b border-border px-4 text-xs font-medium text-muted-foreground xl:grid">
            <span>시각</span>
            <span>누가</span>
            <span>무엇을</span>
            <span>어디서 (IP)</span>
            <span>기기</span>
          </div>
          {groups.map((g) => (
            <section key={g.label}>
              <h3 className="border-b border-border/60 bg-tint/[0.025] px-4 py-1.5 text-xs font-semibold text-text-2">{g.label}</h3>
              <ul>
                {g.rows.map((r) => (
                  <Row key={r.id} r={r} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {log.hasNextPage && (
        <Button variant="glass" className="justify-self-center" disabled={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
          {log.isFetchingNextPage ? <Spinner className="size-4" /> : null} 더 보기
        </Button>
      )}
    </div>
  );
}
