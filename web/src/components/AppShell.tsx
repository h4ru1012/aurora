import { useQuery } from '@tanstack/react-query';
import {
  Box,
  Clock,
  HardDrive,
  Images,
  Link2,
  LogOut,
  Search,
  Trash2,
  UserRound,
  Menu,
  PieChart,
  Settings,
  X,
  Check,
  Monitor,
  MoonStar,
  SunMedium,
} from 'lucide-react';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { logOut, refreshFiles, seesScreen, useMe, useUser } from '@/lib/query';
import { useLiveUpdates } from '@/lib/live';
import { useMoveDrop } from '@/lib/dragmove';
import { filesFromInput } from '@/lib/upload';
import { addUploads, SameNamesDialog } from './SameNames';
import { cn, formatBytes, hrefOf, roleLabel, versionLabel } from '@/lib/utils';
import { Logo } from './FileIcon';
import { StorageHero } from '@/pages/Storage';
import { greetingLine, weatherNote } from '@/lib/greeting';
import { useSkyTest } from '@/lib/sky/test';
import { useNow } from './Ago';
import { placeNow, SkyBanner, SkyCredit, useSky } from './SkyBanner';
import { UploadPanel } from './UploadPanel';
import { UpdateBanner } from './UpdateNotice';
import { Button } from './ui/button';
import { setTheme, useTheme, type Theme } from '@/lib/theme';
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
  version: string;
  /** Admins only. */
  cpu?: number;
  memTotal?: number;
  memFree?: number;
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
      <span className="h-1 overflow-hidden rounded-full bg-tint/[0.08]">
        <span className={cn('block h-full rounded-full', pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-warn' : 'bg-[#34D399]')} style={{ width: `${pct}%` }} />
      </span>
      <span className="tabular text-right">{pct.toFixed(0)}%</span>
    </div>
  );
}

function ServerStats() {
  const { data } = useQuery({ queryKey: ['server-stats'], queryFn: () => api.get<ServerStatsData>('/api/server/stats'), refetchInterval: 15_000 });
  if (!data) return null;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-semibold">서버</span>
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="size-1.5 rounded-full bg-[#34D399]" />
          켜진 지 {span(data.osUptime)}
        </span>
      </div>
      {data.cpu !== undefined && <Meter label="CPU" pct={data.cpu} />}
      {!!data.memTotal && <Meter label="메모리" pct={((data.memTotal - (data.memFree ?? 0)) / data.memTotal) * 100} />}
      <div className="text-[11px] text-muted-foreground">사이트를 다시 켠 지 {span(data.uptime)}</div>
      <div className="tabular border-t border-border pt-2 text-[11px] text-muted-foreground" title={data.version}>
        {versionLabel(data.version)} ·{' '}
        <a href="/licenses.txt" target="_blank" rel="noreferrer" className="hover:text-link hover:underline">
          라이선스
        </a>
      </div>
    </div>
  );
}

/** Under the menu: the disk and the server for admins; for members only how long the server has been up. */
function SideCard() {
  if (useUser().role === 'admin') return <StorageCard />;
  return (
    <div className="rounded-xl border border-border bg-glass-strong p-3">
      <ServerStats />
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
    <div className="rounded-xl border border-border bg-glass-strong p-3">
      <div className="flex items-baseline justify-between">
        <Link to="/storage" className="text-[13px] font-semibold hover:text-link hover:underline">
          저장 공간
        </Link>
        <span className="tabular text-xs text-muted-foreground">{pct.toFixed(0)}%</span>
      </div>
      <div className="tabular mt-1 text-xs text-muted-foreground">
        {formatBytes(used)} / {formatBytes(data.total)}
      </div>
      <div className="anim-fill mt-3 flex h-1.5 overflow-hidden rounded-full bg-tint/[0.08]">
        {k ? (
          <>
            {parts.map((p) => (
              <div key={p.label} className={p.c} style={{ width: `${data.total ? (p.v / data.total) * 100 : 0}%` }} />
            ))}
            <div className="bg-tint/20" style={{ width: `${data.total ? (Math.max(0, used - known) / data.total) * 100 : 0}%` }} />
          </>
        ) : (
          <div className="bg-[#a5b4fc]" style={{ width: `${pct}%` }} />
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
      <div className="mt-3 border-t border-border pt-3">
        <ServerStats />
      </div>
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

function NavItem({ to, icon, label, badge, end }: { to: string; icon: ReactNode; label: string; badge?: number; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'hover-wiggle relative flex h-10 items-center gap-2.5 rounded-xl px-3 text-[14px] font-medium text-text-2 outline-none transition-[background-color,color,transform] duration-200 hover:translate-x-0.5 hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-[18px] [&_svg]:text-muted-foreground',
          isActive && 'bg-selected font-semibold text-link [&_svg]:!text-link',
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
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3 text-foreground" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavigate?.()}>
      <Link to="/files" className="px-1.5 pt-1.5 outline-none">
        <Logo name={me?.siteName} className="[&>span:first-child]:size-8 [&>span:first-child]:rounded-[9px] [&>span:last-child]:text-[16px]" />
      </Link>
      <nav className="stagger grid gap-0.5 [&>*]:[animation-name:aurora-slide]">
        <NavItem to="/files" icon={<HardDrive />} label="스토리지" />
        {user.container && (
          // Its own place, not a 스토리지 folder. Things dragged onto it land in my 컨테이너.
          <div {...drop.props(user.container)} className={cn('rounded-lg', drop.over === user.container && 'shadow-[inset_0_0_0_2px_var(--primary)]')}>
            <NavItem to="/container" icon={<Box />} label="컨테이너" />
          </div>
        )}
        {seesScreen(user, 'recent') && <NavItem to="/recent" icon={<Clock />} label="최근 파일" />}
        {seesScreen(user, 'photos') && <NavItem to="/photos" icon={<Images />} label="갤러리" />}
        {isAdmin && <NavItem to="/storage" icon={<PieChart />} label="저장 공간" />}
        {seesScreen(user, 'shares') && hasAnywhere(user, 'share') && <NavItem to="/shares" icon={<Link2 />} label="공유 링크" />}
        {seesScreen(user, 'trash') && (isAdmin || hasAnywhere(user, 'delete')) && <NavItem to="/trash" icon={<Trash2 />} label="휴지통" />}
        {isAdmin && <NavItem to="/admin" icon={<Settings />} label="관리" badge={stats?.pending} />}
      </nav>
      {!!favs?.favorites.length && (
        <div className="grid gap-0.5">
          <div className="px-3 pb-1 text-[11px] font-semibold text-muted-foreground">즐겨찾기</div>
          {favs.favorites.map((f) => (
            <NavLink
              key={f.path}
              to={hrefOf(f.path)}
              className={({ isActive }) =>
                cn('flex h-9 items-center gap-2.5 rounded-xl px-3 text-[13.5px] text-text-2 hover:bg-hover hover:text-foreground', isActive && 'bg-selected font-semibold text-link')
              }
            >
              <span className={cn('ml-1 size-2 rounded-[3px]', DOT[f.color] ?? DOT.violet)} />
              <span className="truncate">{f.path.split('/').pop()}</span>
            </NavLink>
          ))}
        </div>
      )}
      <div className="anim-rise mt-auto [animation-delay:250ms]">
        <SideCard />
      </div>
    </div>
  );
}

const THEMES: [Theme, string, ReactNode][] = [
  ['system', '기기 설정 따라가기', <Monitor key="m" />],
  ['light', '밝게', <SunMedium key="s" />],
  ['dark', '어둡게', <MoonStar key="d" />],
];

function UserMenu() {
  const user = useUser();
  const theme = useTheme();
  const navigate = useNavigate();
  const logout = async () => {
    await logOut();
    navigate('/login');
  };
  return (
    <div className="flex shrink-0 items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button aria-label={`${user.name} 계정 메뉴`} className="flex h-10 items-center gap-2.5 rounded-full border border-white/20 bg-white/10 p-1 text-white shadow-[0_6px_24px_rgba(8,12,32,0.28)] outline-none ring-white/50 backdrop-blur-md backdrop-saturate-150 transition-colors hover:bg-white/20 focus-visible:ring-2 sm:pr-3">
            <Avatar name={user.name} className="size-8 text-[13px] ring-2 ring-white/40" />
            <span className="hidden max-w-[180px] text-left sm:block">
              <span className="block truncate text-[13px] font-semibold leading-tight">{user.name}</span>
              <span className="block truncate text-[11px] leading-tight text-white/75">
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
          <DropdownMenuLabel>화면</DropdownMenuLabel>
          {THEMES.map(([value, label, icon]) => (
            <DropdownMenuItem key={value} onSelect={() => setTheme(value)} aria-checked={theme === value} role="menuitemradio">
              {icon} {label}
              {theme === value && <Check className="ml-auto !text-link" />}
            </DropdownMenuItem>
          ))}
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
        ref.current?.focus({ preventScroll: true });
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
      className="relative h-full w-full"
      onSubmit={(e) => {
        e.preventDefault();
        if (!q.trim()) return;
        // On the search page the chosen filters stay.
        const p = new URLSearchParams(location.pathname === '/search' ? location.search : '');
        p.set('q', q.trim());
        navigate(`/search?${p}`);
      }}
    >
      <Search className="pointer-events-none absolute left-[var(--search-icon,1rem)] top-1/2 size-5 -translate-y-1/2 text-link sm:left-5" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="모든 폴더에서 찾기"
        aria-label="모든 폴더에서 찾기"
        className="h-full w-full scroll-mt-[-200px] rounded-2xl border border-border bg-background pl-[var(--search-pl,3rem)] pr-[var(--search-pr,1rem)] text-[15px] text-foreground shadow-[0_14px_34px_rgba(30,40,90,0.16)] outline-none transition-[border,box-shadow] placeholder:text-muted-foreground placeholder:opacity-[var(--search-hint,1)] focus:border-primary/60 focus:ring-4 focus:ring-primary/15 sm:pl-14 lg:pr-20 dark:shadow-[0_14px_34px_rgba(0,0,0,0.45)]"
      />
      <kbd className="pointer-events-none absolute right-4 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-background px-1.5 py-px text-[10.5px] text-muted-foreground lg:block">
        Ctrl K
      </kbd>
    </form>
  );
}

/**
 * The search bar under the sky. It scrolls up with the page, and over its last stretch it slides into the sky's
 * strip, to the right of the date line (on a phone it becomes a round button left of the account, and opens
 * across the strip when tapped). The wrapper is sticky, so the up-and-down movement is the browser's own; only
 * the bar's left, width and height follow the scroll, eased, inside a wrapper whose size never changes.
 */
function SearchDock() {
  const wrap = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const w = wrap.current;
    const m = mark.current;
    const bar = w?.firstElementChild as HTMLElement | null;
    if (!w || !m || !bar) return;
    /** How much scrolling the slide into the strip takes. */
    const RANGE = 120;
    const H = 56;
    let frame = 0;
    let y0 = 0;
    let stick = 0;
    let phone = false;
    let focused = false;
    let hDock = 40;
    let from = { l: 0, w: 0 };
    let to = { l: 0, w: 0 };
    let open = { l: 0, w: 0 };
    let date: HTMLElement | null = null;
    const field = bar.querySelector('input');
    const measure = () => {
      const sky = document.querySelector<HTMLElement>('section[aria-label="하늘"]');
      date = sky?.querySelector<HTMLElement>('[data-sky-when-small]') ?? null;
      const account = sky?.querySelector<HTMLElement>('[data-sky-account]');
      const wr = w.getBoundingClientRect();
      const cs = getComputedStyle(w);
      const pl = parseFloat(cs.paddingLeft);
      from = { l: pl, w: w.clientWidth - pl - parseFloat(cs.paddingRight) };
      y0 = m.getBoundingClientRect().top + window.scrollY - 28;
      if (!sky || !date || !account) {
        stick = -9999;
        to = open = from;
        return;
      }
      phone = window.innerWidth < 640;
      hDock = phone ? 36 : 40;
      // Where the strip's row sits once the banner is a strip (the banner's content is held still while it slides).
      const row = date.parentElement!.getBoundingClientRect();
      const slid = parseFloat(sky.style.getPropertyValue('--sky-s')) || 0;
      // Stuck, the banner's top is pulled up by exactly as much as its content is pushed down.
      const rowTop = row.top - sky.getBoundingClientRect().top - slid;
      stick = Math.round(rowTop + row.height / 2 - H / 2);
      const d = date.getBoundingClientRect();
      const right = account.getBoundingClientRect().left - (phone ? 8 : 12) - wr.left;
      // The line stretches across the row; where its words end is what counts.
      const words = document.createRange();
      words.selectNodeContents(date);
      const textEnd = d.left + words.getBoundingClientRect().width - wr.left;
      if (phone) {
        to = { l: right - hDock, w: hDock };
        open = { l: d.left - wr.left, w: right - (d.left - wr.left) };
        date.style.maxWidth = `${Math.max(0, to.l - (d.left - wr.left) - 8)}px`;
      } else {
        let l = Math.max(textEnd + 20, right - 440);
        if (right - l < 220) l = right - 220;
        to = open = { l, w: right - l };
        date.style.maxWidth = `${Math.max(0, l - (d.left - wr.left) - 16)}px`;
      }
    };
    const update = () => {
      frame = 0;
      const natural = y0 - window.scrollY;
      const t = Math.min(1, Math.max(0, (stick + RANGE - natural) / RANGE));
      const e = t * t * (3 - 2 * t);
      const goal = focused ? open : to;
      bar.style.left = `${from.l + (goal.l - from.l) * e}px`;
      bar.style.width = `${from.w + (goal.w - from.w) * e}px`;
      bar.style.height = `${H - (H - hDock) * e}px`;
      // On a phone the bar ends as a round button: its magnifier moves to the middle.
      const round = phone && !focused ? e : 0;
      bar.style.setProperty('--search-icon', `${16 - 8 * round}px`);
      // Room for the words shrinks away with it, and the hint fades, so only the magnifier is left.
      const tight = Math.max(0, round * 2 - 1);
      bar.style.setProperty('--search-pl', `${48 * (1 - tight)}px`);
      bar.style.setProperty('--search-pr', `${16 * (1 - tight)}px`);
      bar.style.setProperty('--search-hint', `${Math.max(0, 1 - round * 2)}`);
      // What was typed (on the search page) would sit under the magnifier: hidden while it is a button.
      if (field) field.style.color = round > 0.5 ? 'transparent' : '';
      w.toggleAttribute('data-docked', e > 0.5);
    };
    const soon = () => void (frame ||= requestAnimationFrame(update));
    const again = () => {
      measure();
      w.style.top = `${stick}px`;
      update();
    };
    // Opening (on a phone) and closing glide instead of jumping.
    const glide = (on: boolean) => {
      focused = on;
      bar.style.transition = 'left 0.28s var(--ease-out), width 0.28s var(--ease-out)';
      update();
      window.setTimeout(() => (bar.style.transition = ''), 300);
    };
    const onIn = () => glide(true);
    const onOut = () => glide(false);
    again();
    // Fonts and the sky's own measuring settle a moment later.
    const late = window.setTimeout(again, 400);
    window.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', again);
    bar.addEventListener('focusin', onIn);
    bar.addEventListener('focusout', onOut);
    const ro = new ResizeObserver(again);
    const sky = document.querySelector<HTMLElement>('section[aria-label="하늘"]');
    if (sky) ro.observe(sky);
    const acc = sky?.querySelector('[data-sky-account]');
    if (acc) ro.observe(acc);
    if (sky?.parentElement) ro.observe(sky.parentElement);
    // The date line changes every minute (and with the place): its end moves.
    const mo = new MutationObserver(again);
    if (date) mo.observe(date, { childList: true, characterData: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(late);
      window.removeEventListener('scroll', soon);
      window.removeEventListener('resize', again);
      bar.removeEventListener('focusin', onIn);
      bar.removeEventListener('focusout', onOut);
      ro.disconnect();
      mo.disconnect();
      if (date) date.style.maxWidth = '';
    };
  }, []);
  return (
    <>
      <div ref={mark} aria-hidden="true" className="h-0" />
      {/* The wrapper spans the whole row, over the strip's menu button and date once docked: only the bar takes clicks. */}
      <div ref={wrap} className="pointer-events-none sticky z-10 mx-auto -mt-7 h-14 w-full max-w-[1280px] px-3 sm:px-6 lg:px-8">
        <div className="pointer-events-auto absolute top-1/2 h-14 -translate-y-1/2">
          <SearchBox />
        </div>
      </div>
    </>
  );
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];


const SHADOW = '[text-shadow:0_1px_10px_rgba(8,12,32,0.6)]';

/**
 * The sky across the top: tall with a greeting (the disk on 저장 공간), shrinking into a strip that stays as the page scrolls.
 * The search bar under it overlaps its bottom edge.
 */
function SkyHeader({ onMenu }: { onMenu: () => void }) {
  const location = useLocation();
  const user = useUser();
  const { data: sky } = useSky();
  const { data: usage } = useQuery({ queryKey: ['usage'], queryFn: () => api.get<Usage>('/api/fs/usage'), staleTime: 60_000, enabled: user.role === 'admin' });
  // Turns over with the wall clock's minute (the same clock as every "N분 전").
  const now = useNow() + useSkyTest().shift;
  const storage = /^\/storage\/?$/.test(location.pathname);
  const k = placeNow(now, sky?.place.tz ?? null);
  const hh = k.hour === 0 ? '밤 12시' : k.hour < 12 ? `오전 ${k.hour}시` : k.hour === 12 ? '낮 12시' : `오후 ${k.hour - 12}시`;
  const w = sky?.weather;
  const where = sky ? ` · ${sky.place.name}${w ? ` ${w.name}${w.temp != null ? ` ${w.temp}°C` : ''}` : ''}` : '';
  const when = `${k.month}월 ${k.day}일 ${DAYS[k.weekday]}요일 · ${hh}${k.minute ? ` ${k.minute}분` : ''}${where}`;
  // Many greetings and notes by time, weather and day (lib/greeting.ts); the same within an hour.
  const g = { name: user.name, month: k.month, day: k.day, weekday: k.weekday, hour: k.hour, weather: w };
  const notes = [weatherNote(g), user.role === 'admin' && usage ? `${formatBytes(usage.free)} 비어 있어요` : ''].filter(Boolean);
  return (
    // Every tab starts with the tall sky and shrinks it into a strip that stays at the top as the page scrolls.
    <SkyBanner tall collapse>
      <div className="mx-auto flex h-full w-full max-w-[1280px] flex-col px-3 pb-12 pt-[env(safe-area-inset-top)] text-white sm:px-6 lg:px-8 lg:pb-14">
        {/* The account sits at the far right of the sky (not the content column), so the row leaves it room. */}
        <div data-sky-account className="absolute right-3 top-[calc(env(safe-area-inset-top)+30px)] z-10 -translate-y-1/2 sm:right-6 sm:top-[calc(env(safe-area-inset-top)+36px)] lg:right-8">
          <UserMenu />
        </div>
        <div className="flex h-[60px] shrink-0 items-center gap-2 pr-12 sm:h-[72px] sm:pr-[230px]">
          <Button variant="ghost" size="icon" className="text-white hover:bg-black/25 hover:text-white lg:hidden" onClick={onMenu}>
            <Menu />
            <span className="sr-only">메뉴</span>
          </Button>
          {/* The strip's date line: the big one glides up into this spot and they swap at the very end. */}
          <span data-sky-when-small className={cn('min-w-0 flex-1 truncate text-[12.5px] font-semibold sm:text-[14px]', SHADOW)} aria-hidden="true">
            {when}
          </span>
        </div>
        {storage && (
          <div data-sky-big className="mt-auto flex min-w-0">
            <StorageHero when={when} />
          </div>
        )}
        {!storage && (
          <div data-sky-big className="mt-auto min-w-0">
            <div className="anim-rise min-w-0">
              <div data-sky-when-big className={cn('truncate text-[12.5px] font-semibold sm:text-[14px]', SHADOW)}>
                {when}
              </div>
              <div data-sky-fade>
                <p className={cn('mt-1 break-keep text-[26px] font-black leading-tight tracking-[-0.02em] sm:text-[34px] lg:text-[40px]', SHADOW)}>{greetingLine(g)}</p>
                {!!notes.length && <div className={cn('mt-1.5 text-[13.5px] font-semibold sm:text-[15px]', SHADOW)}>{notes.join(' · ')}</div>}
                <SkyCredit sky={sky} className="mt-1" />
              </div>
            </div>
          </div>
        )}
      </div>
    </SkyBanner>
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
      {seesScreen(user, 'recent') && item('/recent', <Clock />, '최근')}
      {user.container && item('/container', <Box />, '컨테이너')}
      {seesScreen(user, 'shares') && hasAnywhere(user, 'share') && item('/shares', <Link2 />, '공유')}
      {user.role === 'admin' && item('/admin', <Settings />, '관리')}
      {item('/me', <UserRound />, '내 정보')}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const user = useUser();
  const [uploadDir, setUploadDir] = useState('');
  const [drawer, setDrawer] = useState(false);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const location = useLocation();
  useEffect(() => setDrawer(false), [location.pathname]);
  // For the activity log: which tab was opened. Folders (스토리지, 컨테이너) are logged when they load.
  const page = location.pathname.replace(/\/+$/, '');
  useEffect(() => {
    if (!/^\/(files|container|search)(\/|$)/.test(page)) void api.post('/api/me/page', { page }).catch(() => {});
  }, [page]);
  // New files, sign-ups, setting changes... show without reloading.
  useLiveUpdates();

  const pick = (kind: 'files' | 'folder') => (kind === 'files' ? filesInput : folderInput).current?.click();
  const onPicked = (list: FileList | null) => {
    if (list?.length) void addUploads(filesFromInput(list), uploadDir);
  };

  return (
    <ShellContext.Provider value={{ uploadDir, setUploadDir, pick }}>
      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-[236px] shrink-0 border-r border-border bg-background lg:block">
          <Sidebar />
        </aside>
        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="anim-fade absolute inset-0 bg-black/70" onClick={() => setDrawer(false)} />
            <aside className="anim-rise absolute inset-y-0 left-0 w-[272px] max-w-[85vw] bg-background">
              <button className="absolute right-2 top-3 grid size-10 place-items-center rounded-lg text-muted-foreground hover:bg-hover" onClick={() => setDrawer(false)}>
                <X className="size-5" />
                <span className="sr-only">메뉴 닫기</span>
              </button>
              <Sidebar onNavigate={() => setDrawer(false)} />
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* A new version: told above everything, the sky included. */}
          <UpdateBanner />
          <SkyHeader onMenu={() => setDrawer(true)} />
          {seesScreen(user, 'search') && <SearchDock />}
          {/* At least a screen tall, so even a short page scrolls far enough for the sky and search to settle into the strip. */}
          <main className="relative min-h-[100dvh] min-w-0 flex-1 pb-24 lg:pb-10">
            <div key={location.pathname} className="anim-page relative z-[1]">
              {children}
            </div>
          </main>
        </div>
      </div>
      <MobileNav />
      <UploadPanel />
      <SameNamesDialog />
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

