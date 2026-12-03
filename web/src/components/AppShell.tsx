import { useQuery } from '@tanstack/react-query';
import {
  Box,
  Clock,
  HardDrive,
  Link2,
  LogOut,
  Search,
  Trash2,
  UserRound,

  Menu,
  Settings,
  X,
} from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { queryClient, refreshFiles, useMe, useUser } from '@/lib/query';
import { useMoveDrop } from '@/lib/dragmove';
import { filesFromInput, uploads } from '@/lib/upload';
import { cn, formatBytes, hrefOf, roleLabel, versionLabel } from '@/lib/utils';
import { Logo } from './FileIcon';
import { UploadPanel } from './UploadPanel';
import { UpdateBanner } from './UpdateNotice';
import { Button } from './ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from './ui/dropdown-menu';
import { hasAnywhere } from '@/lib/perms';

interface ShellApi {
  /** Folder that "업로드" puts files into (the folder being viewed). */
  uploadDir: string;
  setUploadDir: (dir: string) => void;
  pick: (kind: 'files' | 'folder') => void;
}
const ShellContext = createContext<ShellApi>({ uploadDir: '', setUploadDir: () => {}, pick: () => {} });
export const useShell = () => useContext(ShellContext);

interface Usage {
  total: number;
  free: number;
  byKind: Record<string, number> | null;
}

interface ServerStatsData {
  uptime: number;
  osUptime: number;
  cpu: number;
  memTotal: number;
  memFree: number;
  version: string;
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  // Stable hue per name.
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span
      className={cn('grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold text-white', className)}
      style={{ background: `linear-gradient(135deg, hsl(${h} 70% 60%), hsl(${(h + 40) % 360} 70% 45%))` }}
    >
      {initial}
    </span>
  );
}

/** "12일 3시간", "4시간 20분", "7분" */
function span(ms: number): string {
  const m = Math.floor(ms / 60_000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d) return `${d}일 ${h}시간`;
  if (h) return `${h}시간 ${m % 60}분`;
  return `${Math.max(1, m)}분`;
}

function Meter({ label, pct }: { label: string; pct: number }) {
  return (
    <div className="grid grid-cols-[44px_1fr_34px] items-center gap-2 text-[11px] text-muted-foreground">
      <span>{label}</span>
      <span className="h-1 overflow-hidden rounded-full bg-white/[0.07]">
        <span className={cn('block h-full rounded-full', pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-warn' : 'bg-[#34D399]')} style={{ width: `${pct}%` }} />
      </span>
      <span className="tabular text-right">{pct.toFixed(0)}%</span>
    </div>
  );
}

function ServerStats() {
  const { data } = useQuery({ queryKey: ['server-stats'], queryFn: () => api.get<ServerStatsData>('/api/server/stats'), refetchInterval: 15_000 });
  if (!data) return null;
  const mem = data.memTotal ? ((data.memTotal - data.memFree) / data.memTotal) * 100 : 0;
  return (
    <div className="mt-3 grid gap-1.5 border-t border-border pt-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-semibold">서버</span>
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="size-1.5 rounded-full bg-[#34D399]" />
          켜진 지 {span(data.osUptime)}
        </span>
      </div>
      <Meter label="CPU" pct={data.cpu} />
      <Meter label="메모리" pct={mem} />
      <div className="text-[11px] text-muted-foreground">사이트를 다시 켠 지 {span(data.uptime)}</div>
      <div className="tabular border-t border-border pt-2 text-[11px] text-muted-foreground" title={data.version}>{versionLabel(data.version)}</div>
    </div>
  );
}

function StorageCard() {
  const { data } = useQuery({ queryKey: ['usage'], queryFn: () => api.get<Usage>('/api/fs/usage'), staleTime: 60_000, refetchInterval: (q) => (q.state.data?.byKind ? false : 15_000) });
  if (!data) return null;
  const used = data.total - data.free;
  const pct = data.total ? (used / data.total) * 100 : 0;
  const k = data.byKind;
  const parts = k
    ? [
        { label: '영상', v: k.video ?? 0, c: 'bg-[#5B7FE6]' },
        { label: '사진', v: k.image ?? 0, c: 'bg-[#EC4899]' },
        { label: '음악', v: k.audio ?? 0, c: 'bg-[#34D399]' },
        { label: '문서', v: k.doc ?? 0, c: 'bg-[#F59E0B]' },
        { label: '압축', v: k.archive ?? 0, c: 'bg-[#22D3EE]' },
        { label: '기타', v: k.other ?? 0, c: 'bg-[#5A4FCF]' },
      ]
    : [];
  // Whatever else is on the disk (other shared folders, the system) is the grey rest of the bar.
  const known = parts.reduce((n, p) => n + p.v, 0);
  return (
    <div className="rounded-2xl border border-border bg-white/[0.03] p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-semibold">저장 공간</span>
        <span className="tabular text-xs text-muted-foreground">{pct.toFixed(0)}%</span>
      </div>
      <div className="tabular mt-1 text-xs text-muted-foreground">
        {formatBytes(used)} / {formatBytes(data.total)}
      </div>
      <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
        {k ? (
          <>
            {parts.map((p) => (
              <div key={p.label} className={p.c} style={{ width: `${data.total ? (p.v / data.total) * 100 : 0}%` }} />
            ))}
            <div className="bg-white/25" style={{ width: `${data.total ? (Math.max(0, used - known) / data.total) * 100 : 0}%` }} />
          </>
        ) : (
          <div className="bg-logo-gradient" style={{ width: `${pct}%` }} />
        )}
      </div>
      {k && (
        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1">
          {parts.map((p) => (
            <span key={p.label} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className={cn('size-1.5 shrink-0 rounded-full', p.c)} />
              {p.label} <span className="tabular ml-auto">{formatBytes(p.v, 0)}</span>
            </span>
          ))}
        </div>
      )}
      <ServerStats />
    </div>
  );
}

const DOT: Record<string, string> = {
  violet: 'bg-[#5A4FCF]',
  cyan: 'bg-[#5B7FE6]',
  pink: 'bg-[#EC4899]',
  amber: 'bg-[#F59E0B]',
  green: 'bg-[#34D399]',
};

/** decodeURI throws on a hand-typed broken address; the menu shouldn't break over that. */
function NavItem({ to, icon, label, badge, end }: { to: string; icon: ReactNode; label: string; badge?: number; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'group relative flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-text-2 outline-none transition-[background,color,box-shadow,scale] duration-300 ease-[var(--ease-spring)] hover:bg-white/[0.06] hover:text-foreground active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-[18px]',
          isActive && 'bg-gradient-to-r from-primary/30 via-primary/12 to-white/[0.03] text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.14),inset_0_0_0_1px_var(--selected-ring),0_6px_20px_rgba(90,79,207,0.22)] [&_svg]:text-link',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="anim-pop absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-logo-gradient shadow-[0_0_12px_var(--primary-light)]" />}
          <span className={cn('grid transition-[rotate,scale] duration-300 ease-[var(--ease-spring)] group-hover:-rotate-8 group-hover:scale-115', isActive && 'anim-jelly')}>{icon}</span>
          <span className="flex-1 truncate">{label}</span>
          {!!badge && <span className="tabular grid h-5 min-w-5 animate-pulse place-items-center rounded-full bg-warn px-1.5 text-[11px] font-bold text-[#2a1a00]">{badge}</span>}
        </>
      )}
    </NavLink>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const user = useUser();
  const { data: me } = useMe();
  const isAdmin = user.role === 'admin';
  const drop = useMoveDrop(refreshFiles);
  const { data: favs } = useQuery({ queryKey: ['favorites'], queryFn: () => api.get<{ favorites: { path: string; color: string }[] }>('/api/favorites') });
  const { data: stats } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: () => api.get<{ pending: number }>('/api/admin/stats'),
    enabled: isAdmin,
    refetchInterval: 60_000,
  });

  return (
    <div className="flex h-full flex-col gap-5 p-4" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavigate?.()}>
      <Link to="/files" className="px-2 pt-1 outline-none">
        <Logo name={me?.siteName} />
      </Link>
      <nav className="grid gap-1">
        <NavItem to="/files" icon={<HardDrive />} label="스토리지" />
        {user.container && (
          // Its own place, not a 스토리지 folder. Things dragged onto it land in my 컨테이너.
          <div {...drop.props(user.container)} className={cn('rounded-xl', drop.over === user.container && 'shadow-[inset_0_0_0_2px_var(--primary)]')}>
            <NavItem to="/container" icon={<Box />} label="컨테이너" />
          </div>
        )}
        <NavItem to="/recent" icon={<Clock />} label="최근 파일" />
        {hasAnywhere(user, 'share') && <NavItem to="/shares" icon={<Link2 />} label="공유 링크" />}
        {(isAdmin || hasAnywhere(user, 'delete')) && <NavItem to="/trash" icon={<Trash2 />} label="휴지통" />}
        {isAdmin && <NavItem to="/admin" icon={<Settings />} label="관리" badge={stats?.pending} />}
      </nav>
      {!!favs?.favorites.length && (
        <div className="grid gap-1">
          <div className="px-3 pb-1 text-xs font-semibold text-muted-foreground">즐겨찾는 폴더</div>
          {favs.favorites.map((f) => (
            <NavLink
              key={f.path}
              to={hrefOf(f.path)}
              className={({ isActive }) =>
                cn('flex h-10 items-center gap-3 rounded-xl px-3 text-sm text-text-2 hover:bg-hover hover:text-foreground', isActive && 'bg-hover text-foreground')
              }
            >
              <span className={cn('size-2 rounded-full', DOT[f.color] ?? DOT.violet)} />
              <span className="truncate">{f.path.split('/').pop()}</span>
            </NavLink>
          ))}
        </div>
      )}
      <div className="mt-auto">
        <StorageCard />
      </div>
    </div>
  );
}

function UserMenu() {
  const user = useUser();
  const navigate = useNavigate();
  const logout = async () => {
    await api.post('/api/auth/logout').catch(() => {});
    queryClient.clear();
    queryClient.setQueryData(['me'], (old: object | undefined) => ({ ...(old ?? {}), user: null }));
    navigate('/login');
  };
  return (
    <div className="flex shrink-0 items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex h-11 items-center gap-2.5 rounded-full border border-border bg-white/[0.03] pl-1 pr-1 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring md:pr-3.5">
            <Avatar name={user.name} />
            <span className="hidden max-w-[180px] text-left md:block">
              <span className="block truncate text-[13px] font-semibold leading-tight">{user.name}</span>
              <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                @{user.username} · {roleLabel(user)}
              </span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>@{user.username}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => navigate('/me')}>
            <UserRound /> 내 정보
          </DropdownMenuItem>
          {user.role === 'admin' && (
            <DropdownMenuItem onSelect={() => navigate('/admin')}>
              <Settings /> 관리
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="danger" size="icon-sm" className="rounded-full" title="로그아웃" onClick={() => void logout()}>
        <LogOut />
        <span className="sr-only">로그아웃</span>
      </Button>
    </div>
  );
}

function SearchBox() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const [q, setQ] = useState(location.pathname === '/search' ? (params.get('q') ?? '') : '');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ref.current?.focus();
        ref.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (location.pathname !== '/search') setQ('');
  }, [location.pathname]);
  return (
    <form
      role="search"
      className="relative w-full max-w-[560px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
      }}
    >
      <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="모든 폴더에서 찾기"
        className="h-11 w-full rounded-xl border border-border bg-white/[0.04] pl-11 pr-16 text-sm outline-none transition-[border,box-shadow] placeholder:text-muted-foreground focus:border-primary/60 focus:ring-4 focus:ring-primary/15"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-border bg-white/[0.04] px-1.5 py-0.5 text-[11px] text-muted-foreground sm:block">
        Ctrl K
      </kbd>
    </form>
  );
}

function MobileNav() {
  const user = useUser();
  const item = (to: string, icon: ReactNode, label: string) => (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn('grid h-14 flex-1 place-items-center content-center gap-0.5 rounded-2xl text-[11px] font-semibold text-muted-foreground transition-[background,color,scale] duration-300 ease-[var(--ease-spring)] active:scale-90 [&_svg]:size-[21px] [&_svg]:transition-transform', isActive && 'bg-white/[0.09] text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_4px_16px_rgba(0,0,0,0.25)] [&_svg]:text-link [&_svg]:anim-jelly')
      }
    >
      {icon}
      {label}
    </NavLink>
  );
  return (
    <nav className="floating anim-rise fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 flex gap-1 rounded-[26px] p-1.5 lg:hidden">
      {item('/files', <HardDrive />, '파일')}
      {item('/recent', <Clock />, '최근')}
      {user.container && item('/container', <Box />, '컨테이너')}
      {hasAnywhere(user, 'share') && item('/shares', <Link2 />, '공유')}
      {user.role === 'admin' && item('/admin', <Settings />, '관리')}
      {item('/me', <UserRound />, '내 정보')}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [uploadDir, setUploadDir] = useState('');
  const [drawer, setDrawer] = useState(false);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const location = useLocation();
  useEffect(() => setDrawer(false), [location.pathname]);

  const pick = (kind: 'files' | 'folder') => (kind === 'files' ? filesInput : folderInput).current?.click();
  const onPicked = (list: FileList | null) => {
    if (list?.length) uploads.add(filesFromInput(list), uploadDir);
  };

  return (
    <ShellContext.Provider value={{ uploadDir, setUploadDir, pick }}>
      <div className="flex min-h-dvh">
        <aside className="glass-strong sticky top-0 hidden h-dvh w-[260px] shrink-0 border-y-0 border-l-0 lg:block">
          <Sidebar />
        </aside>
        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="anim-fade absolute inset-0 bg-black/50 backdrop-blur-md" onClick={() => setDrawer(false)} />
            <aside className="anim-rise glass-strong absolute inset-y-0 left-0 w-[280px] max-w-[85vw] border-y-0 border-l-0">
              <button className="absolute right-3 top-4 grid size-10 place-items-center rounded-lg text-muted-foreground hover:bg-hover" onClick={() => setDrawer(false)}>
                <X className="size-5" />
                <span className="sr-only">메뉴 닫기</span>
              </button>
              <Sidebar onNavigate={() => setDrawer(false)} />
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Wide screens: search in the middle (three columns: empty · search · account). Narrow: menu · search · account in a row. */}
          <header className="'sticky top-0 z-30 flex h-[72px] items-center gap-3 border-b border-white/[0.07] bg-[rgba(8,9,16,0.38)] px-4 shadow-[inset_0_-1px_0_rgba(255,255,255,0.03),0_8px_30px_rgba(0,0,0,0.18)] backdrop-blur-2xl backdrop-saturate-200 sm:px-6 lg:grid lg:grid-cols-[1fr_minmax(0,560px)_1fr]">
            <Button variant="ghost" size="icon" className="-ml-2 lg:hidden" onClick={() => setDrawer(true)}>
              <Menu />
              <span className="sr-only">메뉴</span>
            </Button>
            <div className="hidden lg:block" />
            <div className="flex min-w-0 flex-1 justify-center">
              <SearchBox />
            </div>
            <div className="flex justify-end">
              <UserMenu />
            </div>
          </header>
          <UpdateBanner />
          <main className="min-w-0 flex-1 pb-28 lg:pb-10">
            {/* Every page comes in softly (keyed by path, so moving between folders plays it too). */}
            <div key={location.pathname} className="anim-page">
              {children}
            </div>
          </main>
        </div>
      </div>
      <MobileNav />
      <UploadPanel />
      <input ref={filesInput} type="file" multiple hidden onChange={(e) => (onPicked(e.target.files), (e.target.value = ''))} />
      <input
        ref={folderInput}
        type="file"
        hidden
        webkitdirectory=""
        onChange={(e) => (onPicked(e.target.files), (e.target.value = ''))}
      />
    </ShellContext.Provider>
  );
}

