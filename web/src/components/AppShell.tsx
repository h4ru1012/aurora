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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu';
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
    <div className="grid grid-cols-[44px_1fr_34px] items-center gap-2 text-[11px] text-sidebar-muted">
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
    <div className="mt-3 grid gap-1.5 border-t border-sidebar-line pt-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-semibold">서버</span>
        <span className="flex items-center gap-1.5 text-[11px] text-sidebar-muted">
          <span className="size-1.5 rounded-full bg-[#34D399]" />
          켜진 지 {span(data.osUptime)}
        </span>
      </div>
      <Meter label="CPU" pct={data.cpu} />
      <Meter label="메모리" pct={mem} />
      <div className="text-[11px] text-sidebar-muted">사이트를 다시 켠 지 {span(data.uptime)}</div>
      <div className="tabular border-t border-sidebar-line pt-2 text-[11px] text-sidebar-muted" title={data.version}>{versionLabel(data.version)}</div>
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
    <div className="rounded-xl bg-white/[0.06] p-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-semibold">저장 공간</span>
        <span className="tabular text-xs text-sidebar-muted">{pct.toFixed(0)}%</span>
      </div>
      <div className="tabular mt-1 text-xs text-sidebar-muted">
        {formatBytes(used)} / {formatBytes(data.total)}
      </div>
      <div className="anim-fill mt-3 flex h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
        {k ? (
          <>
            {parts.map((p) => (
              <div key={p.label} className={p.c} style={{ width: `${data.total ? (p.v / data.total) * 100 : 0}%` }} />
            ))}
            <div className="bg-white/25" style={{ width: `${data.total ? (Math.max(0, used - known) / data.total) * 100 : 0}%` }} />
          </>
        ) : (
          <div className="bg-[#a5b4fc]" style={{ width: `${pct}%` }} />
        )}
      </div>
      {k && (
        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1">
          {parts.map((p) => (
            <span key={p.label} className="flex items-center gap-1.5 text-[11px] text-sidebar-muted">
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
          'hover-wiggle relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium text-sidebar-muted outline-none transition-[background-color,color,transform] duration-200 hover:translate-x-0.5 hover:bg-white/[0.07] hover:text-white focus-visible:ring-2 focus-visible:ring-white/40 [&_svg]:size-[17px]',
          isActive && 'bg-sidebar-active text-white before:absolute before:left-0 before:top-2 before:h-5 before:w-[3px] before:rounded-full before:bg-[#a5b4fc] before:anim-pop',
        )
      }
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {!!badge && <span className="anim-pop tabular grid h-5 min-w-5 place-items-center rounded-full bg-warn px-1.5 text-[11px] font-bold text-[#2a1a00]">{badge}</span>}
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
    <div className="flex h-full flex-col gap-4 p-3 text-sidebar-fg" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavigate?.()}>
      <Link to="/files" className="px-1.5 pt-1.5 outline-none">
        <Logo name={me?.siteName} className="[&>span:first-child]:size-8 [&>span:first-child]:rounded-[9px] [&>span:last-child]:text-[16px]" />
      </Link>
      <nav className="stagger grid gap-0.5 [&>*]:[animation-name:aurora-slide]">
        <NavItem to="/files" icon={<HardDrive />} label="스토리지" />
        {user.container && (
          // Its own place, not a 스토리지 folder. Things dragged onto it land in my 컨테이너.
          <div {...drop.props(user.container)} className={cn('rounded-lg', drop.over === user.container && 'shadow-[inset_0_0_0_2px_#a5b4fc]')}>
            <NavItem to="/container" icon={<Box />} label="컨테이너" />
          </div>
        )}
        <NavItem to="/recent" icon={<Clock />} label="최근 파일" />
        {hasAnywhere(user, 'share') && <NavItem to="/shares" icon={<Link2 />} label="공유 링크" />}
        {(isAdmin || hasAnywhere(user, 'delete')) && <NavItem to="/trash" icon={<Trash2 />} label="휴지통" />}
        {isAdmin && <NavItem to="/admin" icon={<Settings />} label="관리" badge={stats?.pending} />}
      </nav>
      {!!favs?.favorites.length && (
        <div className="grid gap-0.5">
          <div className="px-2.5 pb-1 text-[11px] font-semibold text-sidebar-muted">즐겨찾기</div>
          {favs.favorites.map((f) => (
            <NavLink
              key={f.path}
              to={hrefOf(f.path)}
              className={({ isActive }) =>
                cn('flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] text-sidebar-muted hover:bg-white/[0.07] hover:text-white', isActive && 'bg-sidebar-active text-white')
              }
            >
              <span className={cn('ml-1 size-2 rounded-[3px]', DOT[f.color] ?? DOT.violet)} />
              <span className="truncate">{f.path.split('/').pop()}</span>
            </NavLink>
          ))}
        </div>
      )}
      <div className="anim-rise mt-auto [animation-delay:250ms]">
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
    <div className="flex shrink-0 items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex h-10 items-center gap-2.5 rounded-full p-1 outline-none ring-white/30 hover:bg-white/10 focus-visible:ring-2 lg:pr-3 lg:ring-ring lg:hover:bg-hover">
            <Avatar name={user.name} className="size-8 text-[13px] ring-2 ring-white/25 lg:ring-0" />
            <span className="hidden max-w-[180px] text-left lg:block">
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
          <DropdownMenuSeparator />
          <DropdownMenuItem danger onSelect={() => void logout()}>
            <LogOut /> 로그아웃
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
      className="relative w-full lg:max-w-[440px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-white/60 lg:text-muted-foreground" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="모든 폴더에서 찾기"
        className="h-10 w-full rounded-lg border border-white/10 bg-white/10 pl-9 pr-3 text-sm text-white outline-none transition-[border,box-shadow] placeholder:text-white/60 focus:border-white/30 lg:h-9 lg:border-border lg:bg-input lg:pr-16 lg:text-foreground lg:placeholder:text-muted-foreground lg:focus:border-primary/60 lg:focus:ring-4 lg:focus:ring-primary/15"
      />
      <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-background px-1.5 py-px text-[10.5px] text-muted-foreground lg:block">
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
        cn(
          'grid h-16 flex-1 place-items-center content-center gap-1 text-[10.5px] font-medium text-muted-foreground transition-colors [&_svg]:size-[21px] [&_svg]:transition-transform [&_svg]:duration-300 active:[&_svg]:scale-90',
          isActive && 'font-semibold text-link [&_svg]:anim-jelly [&_svg]:-translate-y-0.5',
        )
      }
    >
      {icon}
      {label}
    </NavLink>
  );
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-background px-1 pb-[env(safe-area-inset-bottom)] lg:hidden">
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
        <aside className="sticky top-0 hidden h-dvh w-[236px] shrink-0 bg-sidebar lg:block">
          <Sidebar />
        </aside>
        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="anim-fade absolute inset-0 bg-black/70" onClick={() => setDrawer(false)} />
            <aside className="anim-rise absolute inset-y-0 left-0 w-[272px] max-w-[85vw] bg-sidebar">
              <button className="absolute right-2 top-3 grid size-10 place-items-center rounded-lg text-sidebar-muted hover:bg-white/10" onClick={() => setDrawer(false)}>
                <X className="size-5" />
                <span className="sr-only">메뉴 닫기</span>
              </button>
              <Sidebar onNavigate={() => setDrawer(false)} />
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Phones: an indigo bar (menu · search · account). Wide screens: a plain bar under the indigo sidebar. */}
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-sidebar px-2 text-sidebar-fg lg:h-[60px] lg:gap-4 lg:border-b lg:border-border lg:bg-background lg:px-6 lg:text-foreground">
            <Button variant="ghost" size="icon" className="text-sidebar-fg hover:bg-white/10 hover:text-white lg:hidden" onClick={() => setDrawer(true)}>
              <Menu />
              <span className="sr-only">메뉴</span>
            </Button>
            <div className="min-w-0 flex-1">
              <SearchBox />
            </div>
            <UserMenu />
          </header>
          <UpdateBanner />
          <main className="relative min-w-0 flex-1 pb-24 lg:pb-10">
            {/* The indigo wash behind every page's title (lights drift through it on mouse devices). */}
            <div className="hero-band" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <div key={location.pathname} className="anim-page relative z-[1]">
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

