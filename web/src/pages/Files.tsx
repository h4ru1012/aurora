import { useQuery } from '@tanstack/react-query';
import { useRefreshMark } from '@/lib/refresh';
import {
  ArrowDownUp,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FolderInput,
  FilePlus,
  FolderPlus,
  FolderUp,
  Globe,
  LayoutGrid,
  Link2,
  List,
  MoreVertical,
  PackageOpen,
  Pencil,
  Shapes,
  Plus,
  Star,
  StarOff,
  Trash2,
  Upload,
  UploadCloud,
  X,
  FolderOpen,
  Search, SearchX,
  Clock,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useShell } from '@/components/AppShell';
import { FileIcon } from '@/components/FileIcon';
import { HomeSummary } from '@/components/HomeSummary';
import { imgLoaded } from '@/lib/motion';
import { ConfirmDialog, copyText, errorMessage, FolderIconDialog, MoveDialog, NameDialog, ShareDialog, SharePanel } from '@/components/dialogs';
import { Preview, type PreviewSource } from '@/components/Preview';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { Tooltip } from '@/components/ui/tooltip';
import { api, downloadZip, eachPath, startDownload, urls, type Entry, type MediaInfo } from '@/lib/api';
import { PREVIEWABLE } from '@/lib/kind';
import { queryClient, refreshFiles, useMe, useUser, usePageTitle } from '@/lib/query';
import { filesFromDrop } from '@/lib/upload';
import { addUploads } from '@/components/SameNames';
import { runJob } from '@/lib/jobs';
import { BOX, cn, formatBytes, hrefOf, inBox, parentOf, whereLabel } from '@/lib/utils';
import { Ago } from '@/components/Ago';

/** One member's own 컨테이너 (컨테이너/<name>): named after the member, so its icon never guesses from the name. */
const isBoxRoot = (p: string) => inBox(p) && p.split('/').length === 2;
import { beginDrag, draggedPaths, endDrag, useMoveDrop } from '@/lib/dragmove';
import { canChange, canCopy, canReplace, capsAt } from '@/lib/perms';

type SortKey = 'name' | 'mtime' | 'size' | 'kind';
type View = 'list' | 'grid';

function usePref<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      return (localStorage.getItem(key) as T) || fallback;
    } catch {
      return fallback;
    }
  });
  return [
    v,
    (next: T) => {
      setV(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        // ignore
      }
    },
  ];
}

/** The view a folder was last shown in (null = never chosen there). */
function readFolderView(key: string | null): View | null {
  if (!key) return null;
  try {
    const v = localStorage.getItem(key);
    return v === 'list' || v === 'grid' ? v : null;
  } catch {
    return null;
  }
}

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });

function sortEntries(list: Entry[], key: SortKey, desc: boolean): Entry[] {
  const out = [...list].sort((a, b) => {
    // Folders first, always.
    if ((a.kind === 'folder') !== (b.kind === 'folder')) return a.kind === 'folder' ? -1 : 1;
    let c = 0;
    if (key === 'name') c = collator.compare(a.name, b.name);
    else if (key === 'mtime') c = a.mtime - b.mtime;
    else if (key === 'size') c = a.size - b.size;
    else c = a.kind.localeCompare(b.kind) || collator.compare(a.name, b.name);
    return desc ? -c : c;
  });
  return out;
}

export const fsPreviewSource: PreviewSource = {
  file: (rel, dl) => urls.file(rel, dl),
  thumb: (rel, size) => urls.thumb(rel, size),
  info: (rel) => api.get<{ media: MediaInfo }>(`/api/fs/info?path=${encodeURIComponent(rel)}`),
  subtitles: (rel) => api.get(`/api/fs/subtitles?path=${encodeURIComponent(rel)}`),
  subtitle: (rel, from = 0) => `/api/fs/subtitle?path=${encodeURIComponent(rel)}${from ? `&from=${Math.round(from)}` : ''}`,
  play: (rel, t) => `/api/fs/play?path=${encodeURIComponent(rel)}&t=${Math.round(t)}`,
};

const hasThumb = (e: Entry) => e.kind === 'image' || e.kind === 'video';

interface BrowserProps {
  title: ReactNode;
  crumbs?: ReactNode;
  entries: Entry[] | undefined;
  loading: boolean;
  error?: string;
  /** Folder being viewed (enables upload, new folder, drag & drop). */
  dir?: string;
  /** Search/recent: show where each file lives. */
  showLocation?: boolean;
  empty: ReactNode;
  /** Shown between the title and the list (the 스토리지 home's summary cards). */
  top?: ReactNode;
}

function FileBrowser({ title, crumbs, entries, loading, error, dir, showLocation, empty, top }: BrowserProps) {
  const navigate = useNavigate();
  const user = useUser();
  const trashDays = useMe().data?.trashDays ?? 30;
  const { pick, setUploadDir } = useShell();
  const [viewPref, setViewPref] = usePref<View>('aurora:view', 'list');
  // Each folder remembers its own view. A folder never set opens as a gallery when it is mostly photos and videos.
  const folderKey = dir !== undefined ? `aurora:view:${dir}` : null;
  const [folderView, setFolderView] = useState<View | null>(() => readFolderView(folderKey));
  useEffect(() => setFolderView(readFolderView(folderKey)), [folderKey]);
  const mediaShare = entries?.length ? entries.filter((e) => e.kind === 'image' || e.kind === 'video').length / entries.length : 0;
  const view: View = folderView ?? (entries && entries.length >= 3 && mediaShare >= 0.6 ? 'grid' : viewPref);
  // A choice made in a folder stays with that folder; only search / recent change the general default.
  const setView = (v: View) => {
    if (!folderKey) return setViewPref(v);
    setFolderView(v);
    try {
      localStorage.setItem(folderKey, v);
    } catch {
      // private window: remembered for now only
    }
  };
  const [sortKey, setSortKey] = usePref<SortKey>('aurora:sort', 'name');
  const [sortDir, setSortDir] = usePref<'asc' | 'desc'>('aurora:sortDir', 'asc');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // The open file by its path, not its place: the list may change under it (someone uploads, sorts, deletes).
  const [preview, setPreview] = useState<string | null>(null);
  const [editNow, setEditNow] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dialog, setDialog] = useState<
    | { type: 'mkdir' }
    | { type: 'newfile' }
    | { type: 'rename'; entry: Entry }
    | { type: 'icon'; entry: Entry }
    | { type: 'move'; paths: string[] }
    | { type: 'copy'; paths: string[] }
    | { type: 'delete'; paths: string[] }
    | { type: 'share'; entry: Entry }
    | null
  >(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    if (dir !== undefined) setUploadDir(dir);
  }, [dir, setUploadDir]);
  useEffect(() => setSelected(new Set()), [dir, entries === undefined]);

  const sorted = useMemo(() => (entries ? (showLocation ? entries : sortEntries(entries, sortKey, sortDir === 'desc')) : []), [entries, sortKey, sortDir, showLocation]);
  // What this user may do: in this folder (toolbar) and per entry (menus).
  // The list of everyone's 컨테이너 is not a folder: nothing is uploaded or made there.
  const here = dir !== undefined && dir !== BOX ? capsAt(user, dir) : null;
  const capsOf = (e: Entry) => capsAt(user, e.path);
  const previewable = useMemo(() => sorted.filter((e) => PREVIEWABLE.includes(e.kind) && capsAt(user, e.path).open), [sorted, user]);
  const previewAt = preview === null ? -1 : previewable.findIndex((e) => e.path === preview);
  useEffect(() => {
    if (preview !== null && previewAt < 0) setPreview(null); // deleted or moved away meanwhile
  }, [preview, previewAt]);
  // Picked files that are gone from the list aren't picked any more.
  useEffect(() => {
    if (!entries) return;
    const there = new Set(entries.map((e) => e.path));
    setSelected((s) => ([...s].every((p) => there.has(p)) ? s : new Set([...s].filter((p) => there.has(p)))));
  }, [entries]);
  const picked = sorted.filter((e) => selected.has(e.path));
  const pickedOneFile = picked.length === 1 && picked[0].kind !== 'folder';
  const canPickedDownload = picked.length > 0 && (pickedOneFile ? capsOf(picked[0]).download : picked.every((e) => capsOf(e).zip));
  const canPickedMove = picked.length > 0 && picked.every((e) => canChange(user, e, 'move'));
  const canPickedDelete = picked.length > 0 && picked.every((e) => canChange(user, e, 'delete'));
  // Files inside the CDN folder: their public addresses, one per line when several are picked.
  const pickedCdn = picked.length > 0 && picked.every((e) => e.cdn) ? picked.map((e) => e.cdn!) : null;
  const favs = useQuery({ queryKey: ['favorites'], queryFn: () => api.get<{ favorites: { path: string; color: string }[] }>('/api/favorites') });
  const favSet = new Set(favs.data?.favorites.map((f) => f.path));

  const open = (e: Entry) => {
    if (e.kind === 'folder') return navigate(hrefOf(e.path));
    const c = capsOf(e);
    if (previewable.some((p) => p.path === e.path)) setPreview(e.path);
    else if (c.download) startDownload(urls.file(e.path, true));
    else toast.error(c.open ? '이 파일은 미리 볼 수 없고, 내려받을 권한도 없어요.' : '이 파일을 열어 볼 권한이 없어요.');
  };

  const toggle = (path: string, on?: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on ?? !n.has(path)) n.add(path);
      else n.delete(path);
      return n;
    });
  // Shift: everything from the last one touched to this one.
  const anchor = useRef<string | null>(null);
  const rangeTo = (path: string) => {
    const a = sorted.findIndex((e) => e.path === anchor.current);
    const b = sorted.findIndex((e) => e.path === path);
    if (a < 0 || b < 0) return toggle(path, true);
    setSelected((s) => new Set([...s, ...sorted.slice(Math.min(a, b), Math.max(a, b) + 1).map((e) => e.path)]));
  };
  /** A click on a row or its box: true when it was about picking (Ctrl, Shift), not opening. */
  const pickClick = (ev: React.MouseEvent, path: string): boolean => {
    if (ev.shiftKey) rangeTo(path);
    else if (ev.ctrlKey || ev.metaKey) toggle(path);
    anchor.current = path;
    return ev.shiftKey || ev.ctrlKey || ev.metaKey;
  };
  const boxClick = (ev: React.MouseEvent, path: string) => {
    if (ev.shiftKey && anchor.current) {
      ev.preventDefault();
      ev.stopPropagation();
      rangeTo(path);
    }
    anchor.current = path;
  };
  const noText = (ev: React.MouseEvent) => ev.shiftKey && ev.preventDefault(); // Shift would mark the names as text
  const allChecked = sorted.length > 0 && selected.size === sorted.length ? true : selected.size ? 'indeterminate' : false;

  const download = async (paths: string[]) => {
    const one = sorted.find((e) => e.path === paths[0]);
    if (paths.length === 1 && one && one.kind !== 'folder') return startDownload(urls.file(one.path, true));
    try {
      await downloadZip(paths);
      toast.success('zip 파일을 만드는 대로 내려받아요.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const unzip = async (e: Entry) => {
    try {
      const done = await runJob<{ paths: string[] }>('/api/fs/unzip', { path: e.path }, '압축을 푸는 중');
      if (done) toast.success(`'${done.paths[0].split('/').pop()}' 폴더에 풀었어요.`);
      refreshFiles();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const toggleFav = async (e: Entry) => {
    try {
      if (favSet.has(e.path)) await api.del(`/api/favorites?path=${encodeURIComponent(e.path)}`);
      else {
        const colors = ['violet', 'cyan', 'pink', 'amber', 'green'];
        await api.post('/api/favorites', { path: e.path, color: colors[(favs.data?.favorites.length ?? 0) % colors.length] });
      }
      void queryClient.invalidateQueries({ queryKey: ['favorites'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  // Ctrl+A everything, Delete to the trash, F2 a new name, Esc nothing picked. Only for the list itself: not while
  // typing, and not under an open window, menu or preview.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.defaultPrevented || e.altKey || (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]') || document.querySelector('[role="dialog"], [role="menu"]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && sorted.length) setSelected(new Set(sorted.map((x) => x.path)));
    else if (e.ctrlKey || e.metaKey) return;
    else if (e.key === 'Delete' && canPickedDelete) setDialog({ type: 'delete', paths: picked.map((x) => x.path) });
    else if (e.key === 'F2' && picked.length === 1 && canChange(user, picked[0], 'rename')) setDialog({ type: 'rename', entry: picked[0] });
    else if (e.key === 'Escape' && selected.size) setSelected(new Set());
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const menu = (e: Entry) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="grid size-10 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-hover"
          onClick={(ev) => ev.stopPropagation()}
        >
          <MoreVertical className="size-[18px]" />
          <span className="sr-only">메뉴</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(ev) => ev.stopPropagation()}>
        {(e.kind === 'folder' || capsOf(e).open) && (
          <DropdownMenuItem onSelect={() => open(e)}>
            {e.kind === 'folder' ? <FolderOpen /> : <Eye />} 열기
          </DropdownMenuItem>
        )}
        {(e.kind === 'folder' ? capsOf(e).zip : capsOf(e).download) && (
          <DropdownMenuItem onSelect={() => void download([e.path])}>
            <Download /> {e.kind === 'folder' ? 'zip 으로 내려받기' : '내려받기'}
          </DropdownMenuItem>
        )}
        {showLocation && (
          <DropdownMenuItem onSelect={() => navigate(hrefOf(parentOf(e.path)))}>
            <FolderOpen /> 있는 폴더로 가기
          </DropdownMenuItem>
        )}
        {e.kind === 'folder' && (
          <DropdownMenuItem onSelect={() => void toggleFav(e)}>
            {favSet.has(e.path) ? <StarOff /> : <Star />} {favSet.has(e.path) ? '즐겨찾기에서 빼기' : '즐겨찾기에 추가'}
          </DropdownMenuItem>
        )}
        {e.cdn && (
          <DropdownMenuItem onSelect={() => void copyText(e.cdn!, 'CDN 링크')}>
            <Globe /> CDN 링크 복사
          </DropdownMenuItem>
        )}
        {(capsOf(e).share || canChange(user, e, 'rename') || canChange(user, e, 'move')) && <DropdownMenuSeparator />}
        {capsOf(e).share && (
          <DropdownMenuItem onSelect={() => setDialog({ type: 'share', entry: e })}>
            <Link2 /> 공유 링크 만들기
          </DropdownMenuItem>
        )}
        {canChange(user, e, 'rename') && (
          <DropdownMenuItem onSelect={() => setDialog({ type: 'rename', entry: e })}>
            <Pencil /> 이름 바꾸기
          </DropdownMenuItem>
        )}
        {e.kind === 'folder' && !isBoxRoot(e.path) && canChange(user, e, 'rename') && (
          <DropdownMenuItem onSelect={() => setDialog({ type: 'icon', entry: e })}>
            <Shapes /> 아이콘 바꾸기
          </DropdownMenuItem>
        )}
        {canChange(user, e, 'move') && (
          <DropdownMenuItem onSelect={() => setDialog({ type: 'move', paths: [e.path] })}>
            <FolderInput /> 옮기기
          </DropdownMenuItem>
        )}
        {canCopy(user, e) && (
          <DropdownMenuItem onSelect={() => setDialog({ type: 'copy', paths: [e.path] })}>
            <Copy /> 복사
          </DropdownMenuItem>
        )}
        {/\.zip$/i.test(e.name) && e.kind === 'archive' && capsOf(e).download && capsAt(user, parentOf(e.path)).upload && (
          <DropdownMenuItem onSelect={() => void unzip(e)}>
            <PackageOpen /> 여기에 압축 풀기
          </DropdownMenuItem>
        )}
        {canChange(user, e, 'delete') && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem danger onSelect={() => setDialog({ type: 'delete', paths: [e.path] })}>
              <Trash2 /> 휴지통으로
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const meta = (e: Entry) =>
    e.kind === 'folder' ? (e.count !== undefined ? `${e.count}개 항목` : '폴더') : formatBytes(e.size);

  const canDrop = !!here?.upload;

  // Dragging rows inside the site moves them: onto a folder here, the path trail, or 컨테이너 in the side menu.
  const drop = useMoveDrop(() => {
    setSelected(new Set());
    refreshFiles();
  });
  const dragRow = (e: Entry) => ({
    draggable: canChange(user, e, 'move'),
    onDragStart: (ev: React.DragEvent) => {
      if (!canChange(user, e, 'move')) return ev.preventDefault();
      // A picked row takes the other picked rows along.
      const many = selected.has(e.path) ? picked.filter((p) => canChange(user, p, 'move')).map((p) => p.path) : [];
      beginDrag(ev, many.length ? many : [e.path]);
    },
    onDragEnd: endDrag,
    ...(e.kind === 'folder' ? drop.props(e.path) : {}),
  });

  return (
    <div
      className="relative mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8"
      onDragEnter={(e) => {
        if (draggedPaths() || !canDrop || !e.dataTransfer.types.includes('Files')) return;
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => !draggedPaths() && canDrop && e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDragLeave={() => {
        if (--dragDepth.current <= 0) {
          dragDepth.current = 0;
          setDragging(false);
        }
      }}
      onDrop={async (e) => {
        if (draggedPaths() || !canDrop) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        const { files, skipped } = await filesFromDrop(e.dataTransfer);
        if (skipped) toast.error(`${skipped}개는 읽지 못해서 뺐어요. 다른 프로그램에서 열려 있거나 권한이 없는 파일일 수 있어요.`);
        await addUploads(files, dir!);
      }}
    >
      <section className="mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          {crumbs}
          <h1 className="mt-0.5 truncate text-[22px] font-bold tracking-tight sm:text-[24px]">{title}</h1>
        </div>
        <div className="flex items-center gap-2">
          {here?.upload && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="primary" className="max-sm:hidden">
                  <Upload /> <span className="hidden sm:inline">업로드</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => pick('files')}>
                  <Upload /> 파일 올리기
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => pick('folder')}>
                  <FolderUp /> 폴더 통째로 올리기
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {(here?.upload || here?.mkdir) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="glass">
                  <Plus /> <span className="hidden sm:inline">생성</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {here?.upload && (
                  <DropdownMenuItem onSelect={() => setDialog({ type: 'newfile' })}>
                    <FilePlus /> 새 파일
                  </DropdownMenuItem>
                )}
                {here?.mkdir && (
                  <DropdownMenuItem onSelect={() => setDialog({ type: 'mkdir' })}>
                    <FolderPlus /> 새 폴더
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!showLocation && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="glass" size="icon">
                  <ArrowDownUp />
                  <span className="sr-only">정렬</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>정렬</DropdownMenuLabel>
                {(
                  [
                    ['name', '이름'],
                    ['mtime', '수정한 날'],
                    ['size', '크기'],
                    ['kind', '종류'],
                  ] as const
                ).map(([k, label]) => (
                  <DropdownMenuItem
                    key={k}
                    onSelect={() => {
                      if (sortKey === k) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
                      else {
                        setSortKey(k);
                        setSortDir(k === 'name' || k === 'kind' ? 'asc' : 'desc');
                      }
                    }}
                    className={cn(sortKey === k && 'text-foreground')}
                  >
                    <span className="flex-1">{label}</span>
                    {sortKey === k && <span className="text-xs text-link">{sortDir === 'asc' ? '오름차순' : '내림차순'}</span>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <div className="flex rounded-lg border border-border-strong bg-input p-0.5">
            {(
              [
                ['list', List, '목록', '목록으로 보기'],
                ['grid', LayoutGrid, '바둑판', '바둑판으로 보기'],
              ] as const
            ).map(([v, Icon, label, tip]) => (
              <Tooltip key={v} label={tip}>
                <button
                  onClick={() => setView(v)}
                  className={cn('grid size-8 place-items-center rounded-md text-muted-foreground hover:text-foreground', view === v && 'bg-background text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.14)]')}
                >
                  <Icon className="size-4" />
                  <span className="sr-only">{label}</span>
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
      </section>

      {top}
      {top && dir !== undefined && !!sorted.length && (
        <div className="anim-rise mb-1 flex items-baseline gap-2 text-[14px] font-bold [animation-delay:120ms]">
          폴더 <span className="text-[12.5px] font-medium text-muted-foreground">{sorted.length}개</span>
        </div>
      )}
      {error ? (
        <EmptyState icon={<SearchX />} title={error} />
      ) : loading ? (
        <div className="grid gap-1">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex h-12 items-center gap-3 px-2">
              <Skeleton className="size-9 rounded-lg" />
              <Skeleton className="h-4 flex-1 max-w-[320px]" />
              <Skeleton className="hidden h-4 w-20 sm:block" />
            </div>
          ))}
        </div>
      ) : !sorted.length ? (
        <div className="rounded-xl border border-dashed border-border-strong">{empty}</div>
      ) : view === 'list' ? (
        <div>
          <div className="hidden h-9 grid-cols-[40px_1fr_110px_150px_44px] items-center border-b border-border px-1 text-[11.5px] font-medium text-muted-foreground sm:grid">
            <span className="grid place-items-center">
              <Checkbox checked={allChecked} onCheckedChange={(c) => setSelected(c === true ? new Set(sorted.map((e) => e.path)) : new Set())} aria-label="모두 선택" />
            </span>
            <span className="pl-2">이름</span>
            <span className="text-right">크기</span>
            <span className="pl-6">수정한 날</span>
            <span />
          </div>
          <ul className="stagger">
            {sorted.map((e) => {
              const isSel = selected.has(e.path);
              return (
                <li
                  key={e.path}
                  {...dragRow(e)}
                  onMouseDown={noText}
                  onClick={(ev) => pickClick(ev, e.path) || open(e)}
                  className={cn(
                    'hover-pop group grid min-h-[60px] cursor-pointer grid-cols-[40px_1fr_44px] items-center border-b border-border/70 px-1 transition-colors last:border-b-0 hover:bg-hover sm:min-h-[52px] sm:grid-cols-[40px_1fr_110px_150px_44px]',
                    isSel && 'bg-selected hover:bg-selected',
                    drop.over === e.path && 'bg-selected shadow-[inset_0_0_0_2px_var(--primary)]',
                  )}
                >
                  <span className="grid place-items-center" onClick={(ev) => ev.stopPropagation()} onClickCapture={(ev) => boxClick(ev, e.path)}>
                    <Checkbox checked={isSel} onCheckedChange={(c) => toggle(e.path, c === true)} aria-label={`${e.name} 선택`} />
                  </span>
                  <span className="flex min-w-0 items-center gap-3 py-1.5 pl-1">
                    <FileIcon kind={e.kind} name={e.name} member={isBoxRoot(e.path)} icon={e.icon} thumb={hasThumb(e) && capsOf(e).open ? urls.thumb(e.path, 240) : null} />
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-medium">{e.name}</span>
                      <span className="block truncate text-xs text-muted-foreground sm:hidden">
                        {meta(e)} · <Ago ms={e.mtime} />
                      </span>
                      {showLocation && (
                        <span className="hidden truncate text-xs text-muted-foreground sm:block">{whereLabel(parentOf(e.path), user.role !== 'admin')}</span>
                      )}
                    </span>
                    {e.cdn && <Globe className="size-3.5 shrink-0 text-accent-2/80" aria-label="CDN 공개" />}
                  </span>
                  <span className="tabular hidden text-right text-[12.5px] text-muted-foreground sm:block">{meta(e)}</span>
                  <span className="tabular hidden pl-6 text-[12.5px] text-muted-foreground sm:block"><Ago ms={e.mtime} /></span>
                  <span className="grid place-items-center">{menu(e)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <ul className="stagger grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">
          {sorted.map((e) => {
            const isSel = selected.has(e.path);
            return (
              <li
                key={e.path}
                {...dragRow(e)}
                onMouseDown={noText}
                  onClick={(ev) => pickClick(ev, e.path) || open(e)}
                className="group relative min-w-0 cursor-pointer"
              >
                <div
                  className={cn(
                    'relative aspect-[4/3] overflow-hidden rounded-xl bg-tint/[0.05] transition-[box-shadow,transform] duration-300 ease-[var(--ease-spring)] [@media(hover:hover)]:group-hover:-translate-y-1 [@media(hover:hover)]:group-hover:shadow-[0_12px_28px_rgba(49,46,129,0.22)]',
                    (isSel || drop.over === e.path) && 'ring-[2.5px] ring-primary ring-offset-2 ring-offset-background',
                  )}
                >
                  {hasThumb(e) && capsOf(e).open ? (
                    <img
                      src={urls.thumb(e.path, 480)}
                      alt=""
                      draggable={false}
                      loading="lazy"
                      decoding="async"
                      className="img-in size-full object-cover duration-700 group-hover:scale-[1.06] group-hover:brightness-[1.06]"
                      onLoad={imgLoaded}
                      onError={(ev) => (ev.currentTarget.style.visibility = 'hidden')}
                    />
                  ) : (
                    <div className="grid size-full place-items-center">
                      <FileIcon kind={e.kind} name={e.name} size="lg" member={isBoxRoot(e.path)} icon={e.icon} />
                    </div>
                  )}
                  <span
                    className={cn('absolute left-2 top-2 rounded-md bg-black/45 p-1 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100', isSel && 'opacity-100')}
                    onClick={(ev) => ev.stopPropagation()}
                    onClickCapture={(ev) => boxClick(ev, e.path)}
                  >
                    <Checkbox checked={isSel} onCheckedChange={(c) => toggle(e.path, c === true)} aria-label={`${e.name} 선택`} />
                  </span>
                  {e.kind === 'video' && <span className="absolute bottom-2 right-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold text-white">영상</span>}
                </div>
                <div className="flex items-start gap-1 pl-0.5 pt-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium">{e.name}</div>
                    <div className="tabular truncate text-[11px] text-muted-foreground">{meta(e)}</div>
                  </div>
                  {menu(e)}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {here?.upload && selected.size === 0 && (
        <button
          type="button"
          onClick={() => pick('files')}
          data-ripple
          data-ripple-light
          className="anim-fab fixed bottom-[calc(env(safe-area-inset-bottom)+80px)] right-4 z-30 grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_8px_22px_rgba(49,46,129,0.35)] transition-transform duration-300 ease-[var(--ease-spring)] active:rotate-90 active:scale-90 sm:hidden"
        >
          <Plus className="size-6" />
          <span className="sr-only">파일 올리기</span>
        </button>
      )}

      {selected.size > 0 && (
        <div className="anim-rise floating fixed bottom-[calc(env(safe-area-inset-bottom)+76px)] left-1/2 z-40 flex w-max max-w-[calc(100vw-20px)] -translate-x-1/2 items-center gap-0.5 rounded-xl p-1 pl-3.5 lg:bottom-6">
          <span className="tabular mr-2 whitespace-nowrap text-sm font-semibold">{selected.size}개 선택</span>
          {canPickedDownload && (
            <Button variant="ghost" size="sm" onClick={() => void download([...selected])}>
              <Download /> <span className="hidden sm:inline">{pickedOneFile ? '내려받기' : 'zip 다운로드'}</span>
            </Button>
          )}
          {canPickedMove && (
            <Button variant="ghost" size="sm" onClick={() => setDialog({ type: 'move', paths: [...selected] })}>
              <FolderInput /> <span className="hidden sm:inline">이동</span>
            </Button>
          )}
          {picked.every((e) => canCopy(user, e)) && (
            <Button variant="ghost" size="sm" onClick={() => setDialog({ type: 'copy', paths: [...selected] })}>
              <Copy /> <span className="hidden sm:inline">복사</span>
            </Button>
          )}
          {picked.length === 1 && capsOf(picked[0]).share && (
            <Button variant="ghost" size="sm" onClick={() => setDialog({ type: 'share', entry: picked[0] })}>
              <Link2 /> <span className="hidden sm:inline">공유</span>
            </Button>
          )}
          {pickedCdn && (
            <Button variant="ghost" size="sm" aria-label="CDN 링크 복사" title="CDN 링크 복사" onClick={() => void copyText(pickedCdn.join('\n'), pickedCdn.length > 1 ? `CDN 링크 ${pickedCdn.length}개` : 'CDN 링크')}>
              <Globe /> <span className="hidden sm:inline">CDN 링크 복사</span>
            </Button>
          )}
          {canPickedDelete && (
            <Button variant="danger-ghost" size="sm" onClick={() => setDialog({ type: 'delete', paths: [...selected] })}>
              <Trash2 /> <span className="hidden sm:inline">삭제</span>
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" onClick={() => setSelected(new Set())}>
            <X />
            <span className="sr-only">선택 해제</span>
          </Button>
        </div>
      )}

      {dragging && (
        <div className="anim-fade pointer-events-none fixed inset-0 z-40 grid place-items-center bg-background/85">
          <div className="grid place-items-center gap-4 rounded-2xl border-2 border-dashed border-primary/60 bg-selected px-16 py-14 text-center">
            <UploadCloud className="size-12 text-link" />
            <div className="text-lg font-semibold">여기에 놓으면 올라가요.</div>
            <div className="text-sm text-muted-foreground">{whereLabel(dir ?? '', user.role !== 'admin')}</div>
          </div>
        </div>
      )}

      {previewAt >= 0 && (
        <Preview
          items={previewable}
          index={previewAt}
          onIndex={(i) => setPreview(previewable[i].path)}
          onClose={() => (setPreview(null), setEditNow(false))}
          src={fsPreviewSource}
          extra={(e) => (capsOf(e).share ? <SharePanel path={e.path} compact isDir={e.kind === 'folder'} /> : null)}
          canDownload={(e) => capsOf(e).download}
          canEdit={(e) => e.kind === 'text' && e.size <= 2 * 1024 * 1024 && canReplace(user, e)}
          editNow={editNow}
        />
      )}

      <NameDialog
        open={dialog?.type === 'mkdir'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="새 폴더"
        label="폴더 이름"
        submitLabel="만들기"
        onSubmit={async (name) => {
          await api.post('/api/fs/mkdir', { path: dir, name });
          refreshFiles();
        }}
      />
      <NameDialog
        open={dialog?.type === 'newfile'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="새 파일"
        label="파일 이름 (예: 메모.txt)"
        submitLabel="만들기"
        onSubmit={async (name) => {
          // Without an ending it is a note.
          const r = await api.post<{ entry: Entry }>('/api/fs/newfile', { path: dir, name: name.includes('.') ? name : `${name}.txt` });
          await queryClient.refetchQueries({ queryKey: ['list', dir] });
          refreshFiles();
          if (r.entry.kind === 'text') {
            setEditNow(true);
            setPreview(r.entry.path);
          }
        }}
      />
      <NameDialog
        open={dialog?.type === 'rename'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="이름 바꾸기"
        label="새 이름"
        initial={dialog?.type === 'rename' ? dialog.entry.name : ''}
        submitLabel="바꾸기"
        onSubmit={async (name) => {
          if (dialog?.type !== 'rename') return;
          await api.post('/api/fs/rename', { path: dialog.entry.path, name });
          refreshFiles();
          void queryClient.invalidateQueries({ queryKey: ['favorites'] });
        }}
      />
      <FolderIconDialog
        open={dialog?.type === 'icon'}
        onOpenChange={(o) => !o && setDialog(null)}
        entry={dialog?.type === 'icon' ? dialog.entry : null}
        onSaved={() => refreshFiles()}
      />
      <MoveDialog
        open={dialog?.type === 'move' || dialog?.type === 'copy'}
        copy={dialog?.type === 'copy'}
        onOpenChange={(o) => !o && setDialog(null)}
        paths={dialog?.type === 'move' || dialog?.type === 'copy' ? dialog.paths : []}
        start={dir ?? ''}
        onMoved={() => {
          setSelected(new Set());
          refreshFiles();
        }}
      />
      <ConfirmDialog
        open={dialog?.type === 'delete'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={dialog?.type === 'delete' && dialog.paths.length > 1 ? `${dialog.paths.length}개를 휴지통으로 옮길까요?` : '휴지통으로 옮길까요?'}
        description={`휴지통에서 ${trashDays}일 동안 되살릴 수 있어요.`}
        confirmLabel="휴지통으로"
        danger
        onConfirm={async () => {
          if (dialog?.type !== 'delete') return;
          await eachPath('/api/fs/delete', dialog.paths);
          toast.success('휴지통으로 옮겼어요.');
          setSelected(new Set());
          refreshFiles();
        }}
      />
      <ShareDialog open={dialog?.type === 'share'} onOpenChange={(o) => !o && setDialog(null)} entry={dialog?.type === 'share' ? dialog.entry : null} />
    </div>
  );
}

function Crumbs({ rel }: { rel: string }) {
  const user = useUser();
  const drop = useMoveDrop(refreshFiles);
  const parts = rel ? rel.split('/') : [];
  // The trail starts at the place it belongs to. In a member's own 컨테이너: "컨테이너 › …"; an admin sees "컨테이너 › 아이디 › …".
  const boxed = inBox(rel);
  const mine = user.role !== 'admin' && !!user.container && (rel === user.container || rel.startsWith(user.container + '/'));
  const skip = mine ? 2 : boxed ? 1 : 0;
  const root = boxed ? (mine ? user.container! : BOX) : '';
  const step = 'rounded-md px-1 py-0.5 hover:bg-hover hover:text-foreground';
  const hot = (p: string) => drop.over === p && 'bg-selected text-foreground shadow-[inset_0_0_0_1px_var(--primary)]';
  return (
    <nav aria-label="경로" className="flex min-w-0 flex-wrap items-center gap-1 text-[13px] text-muted-foreground">
      <Link to={hrefOf(root)} {...drop.props(root)} className={cn(step, hot(root))}>
        {boxed ? BOX : '스토리지'}
      </Link>
      {parts.slice(0, -1).map((p, i) => {
        if (i < skip) return null;
        const at = parts.slice(0, i + 1).join('/');
        return (
          <span key={i} className="flex min-w-0 items-center gap-1">
            <ChevronRight className="size-3.5 shrink-0" />
            {capsAt(user, at).list ? (
              <Link to={hrefOf(at)} {...drop.props(at)} className={cn('max-w-[180px] truncate', step, hot(at))}>
                {p}
              </Link>
            ) : (
              <span className="max-w-[180px] truncate px-1 py-0.5">{p}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

/** 스토리지 (/files/…) and 컨테이너 (/container/…): the same browser, two separate places. */
export function FilesPage({ box }: { box?: boolean }) {
  const params = useParams();
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const sub = (params['*'] ?? '').split('/').filter(Boolean).join('/');
  // /container alone: a member's own one; for an admin, the list of everyone's.
  const rel = box ? (sub ? `${BOX}/${sub}` : isAdmin ? BOX : user.container ?? BOX) : sub;
  const stray = !box && inBox(sub); // 컨테이너 lives at /container/…, never under 스토리지
  const isRefresh = useRefreshMark(rel);
  const { data, isLoading, error } = useQuery({
    queryKey: ['list', rel],
    queryFn: () => api.get<{ entries: Entry[]; perms: string[] }>(`/api/fs/list?path=${encodeURIComponent(rel)}${isRefresh() ? '&refresh=1' : ''}`),
    enabled: !stray,
    // Ask every time a folder is opened (even one seen a moment ago), so each open reaches the activity log.
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const boxList = rel === BOX;
  const boxTop = box && rel.split('/').length === 2; // one person's 컨테이너 itself
  const ownTop = rel === user.container;
  const title = boxList || (ownTop && !isAdmin) ? BOX : rel ? rel.split('/').pop() : '스토리지';
  usePageTitle(title);
  if (stray)
    return (
      <div className="glass rounded-2xl">
        <EmptyState icon={<FolderOpen />} title="파일이나 폴더를 찾을 수 없어요." />
      </div>
    );
  const note = (text: string) => <p className="text-[13px] text-muted-foreground">{text}</p>;
  return (
    <FileBrowser
      key={rel}
      title={title}
      crumbs={boxList ? note('회원마다 하나씩 있는 개인 공간이에요. 스토리지와는 따로예요.') : ownTop && !isAdmin ? note('나만의 스토리지') : rel ? <Crumbs rel={rel} /> : null /* the sky above already says hello */}
      entries={data?.entries}
      loading={isLoading}
      error={error ? errorMessage(error) : undefined}
      dir={rel}
      top={!box && rel === '' ? <HomeSummary /> : undefined}
      empty={
        <EmptyState art="folder" icon={<FolderOpen />} title={boxTop ? '컨테이너가 비어 있어요.' : rel ? '빈 폴더예요.' : '아직 볼 수 있는 폴더가 없어요.'}>
          {data?.perms.includes('upload') ? '파일을 끌어다 놓거나 업로드 버튼을 눌러 올려 보세요.' : rel ? undefined : '관리자가 폴더를 열어 주면 여기에 보여요.'}
        </EmptyState>
      }
    />
  );
}

const SEARCH_KINDS = [['', '모든 종류'], ['image', '사진'], ['video', '영상'], ['audio', '음악'], ['doc', '문서'], ['archive', '압축 파일'], ['folder', '폴더'], ['other', '기타']] as const;
const SEARCH_WHEN = [['', '언제든'], ['1', '오늘·어제'], ['7', '일주일 안'], ['30', '한 달 안'], ['365', '1년 안']] as const;
const MB = 1024 * 1024;
const SEARCH_SIZE: Record<string, [label: string, min: number, max: number]> = {
  '': ['모든 크기', 0, 0],
  s: ['1MB 이하', 0, MB],
  m: ['1~100MB', MB, 100 * MB],
  l: ['100MB 이상', 100 * MB, 0],
  xl: ['1GB 이상', 1024 * MB, 0],
};

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [kind, when, size] = [params.get('kind') ?? '', params.get('when') ?? '', params.get('size') ?? ''];
  const [, min, max] = SEARCH_SIZE[size] ?? SEARCH_SIZE[''];
  const filtered = !!(kind || when || min || max);
  const asked = !!q || filtered;
  usePageTitle(q ? `“${q}” 검색` : '검색');
  const key = [q, kind, when, size].join('|');
  const isRefresh = useRefreshMark(key);
  const { data, isLoading, error } = useQuery({
    queryKey: ['search', q, kind, when, size],
    queryFn: () => {
      const p = new URLSearchParams({ q });
      if (kind) p.set('kind', kind);
      // From midnight that many days ago.
      if (when) p.set('since', String(new Date(new Date().setHours(0, 0, 0, 0)).getTime() - Number(when) * 86_400_000));
      if (min) p.set('min', String(min));
      if (max) p.set('max', String(max));
      if (isRefresh()) p.set('refresh', '1');
      return api.get<{ entries: Entry[]; more?: 'limit' | 'time' | null }>(`/api/fs/search?${p}`);
    },
    enabled: asked,
  });
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const pick = (k: string, value: string, label: string, options: readonly (readonly [string, string])[]) => (
    <select value={value} onChange={(e) => set(k, e.target.value)} aria-label={label} className={cn('h-9 rounded-lg border border-border bg-tint/[0.03] px-3 text-[13px] text-text-2 outline-none focus-visible:border-primary/60', value && 'border-primary/50 bg-selected text-foreground')}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
  return (
    <FileBrowser
      key={q}
      title={q ? `“${q}” 검색 결과` : '검색 결과'}
      crumbs={
        <p className="text-[13px] text-muted-foreground">
          {data ? `${data.entries.length}개 찾았어요.` : error ? '찾지 못했어요.' : asked ? '찾는 중…' : '찾을 낱말을 넣거나 아래에서 골라 주세요.'}
          {data?.more === 'limit' && ' 더 있어요. 낱말을 더 자세히 적으면 나머지도 찾을 수 있어요.'}
          {data?.more === 'time' && ' 폴더가 아주 많아서 일부만 찾았어요. 낱말을 더 자세히 적어 보세요.'}
        </p>
      }
      top={
        <div className="mb-4 flex flex-wrap gap-2">
          {pick('kind', kind, '종류', SEARCH_KINDS)}
          {pick('when', when, '바뀐 때', SEARCH_WHEN)}
          {pick('size', size, '크기', Object.entries(SEARCH_SIZE).map(([v, [label]]) => [v, label] as const))}
          {filtered && (
            <Button variant="ghost" onClick={() => setParams(q ? { q } : {}, { replace: true })}>
              <X /> 거르기 풀기
            </Button>
          )}
        </div>
      }
      entries={data?.entries}
      loading={isLoading}
      error={error && !data ? errorMessage(error) : undefined}
      showLocation
      empty={!asked ? <EmptyState art="search" icon={<Search />} title="무엇을 찾을까요?">위의 검색 칸에 낱말을 넣어 주세요. 낱말 없이 종류나 크기만 골라도 돼요.</EmptyState> : <EmptyState art="search" icon={<SearchX />} title="찾는 파일이 없어요.">다른 낱말로 찾아보세요. 낱말을 띄어 쓰면 모두 들어간 것만 찾고, * 와 ? 도 쓸 수 있어요 (예: *.zip).</EmptyState>}
    />
  );
}

export function RecentPage() {
  usePageTitle('최근 파일');
  const location = useLocation();
  const { data, isLoading, error } = useQuery({ queryKey: ['recent'], queryFn: () => api.get<{ entries: Entry[] }>('/api/fs/recent?limit=60') });
  return (
    <FileBrowser
      key={location.key}
      title="최근 파일"
      crumbs={<p className="text-[13px] text-muted-foreground">최근에 바뀌거나 올라온 파일</p>}
      entries={data?.entries}
      loading={isLoading}
      error={error && !data ? errorMessage(error) : undefined}
      showLocation
      empty={<EmptyState art="clock" icon={<Clock />} title="최근 파일이 없어요." />}
    />
  );
}
