import { useQuery } from '@tanstack/react-query';
import { useRefreshMark } from '@/lib/refresh';
import {
  ArrowDownUp,
  ChevronRight,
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
  Pencil,
  Plus,
  Star,
  StarOff,
  Trash2,
  Upload,
  UploadCloud,
  X,
  FolderOpen,
  SearchX,
  Clock,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useShell } from '@/components/AppShell';
import { FileIcon } from '@/components/FileIcon';
import { ConfirmDialog, copyText, errorMessage, MoveDialog, NameDialog, ShareDialog, SharePanel } from '@/components/dialogs';
import { Preview, type PreviewSource } from '@/components/Preview';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { Tooltip } from '@/components/ui/tooltip';
import { api, downloadZip, startDownload, urls, type Entry, type MediaInfo } from '@/lib/api';
import { PREVIEWABLE } from '@/lib/kind';
import { queryClient, refreshFiles, useMe, useUser, usePageTitle } from '@/lib/query';
import { filesFromDrop, uploads } from '@/lib/upload';
import { BOX, cn, formatBytes, hrefOf, inBox, parentOf, relativeTime, whereLabel } from '@/lib/utils';
import { beginDrag, draggedPaths, endDrag, useMoveDrop } from '@/lib/dragmove';
import { canChange, capsAt } from '@/lib/perms';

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
}

function FileBrowser({ title, crumbs, entries, loading, error, dir, showLocation, empty }: BrowserProps) {
  const navigate = useNavigate();
  const user = useUser();
  const trashDays = useMe().data?.trashDays ?? 30;
  const { pick, setUploadDir } = useShell();
  const [view, setView] = usePref<View>('aurora:view', 'list');
  const [sortKey, setSortKey] = usePref<SortKey>('aurora:sort', 'name');
  const [sortDir, setSortDir] = usePref<'asc' | 'desc'>('aurora:sortDir', 'asc');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dialog, setDialog] = useState<
    | { type: 'mkdir' }
    | { type: 'newfile' }
    | { type: 'rename'; entry: Entry }
    | { type: 'move'; paths: string[] }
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
  const picked = sorted.filter((e) => selected.has(e.path));
  const pickedOneFile = picked.length === 1 && picked[0].kind !== 'folder';
  const canPickedDownload = picked.length > 0 && (pickedOneFile ? capsOf(picked[0]).download : picked.every((e) => capsOf(e).zip));
  const canPickedMove = picked.length > 0 && picked.every((e) => canChange(user, e, 'move'));
  const canPickedDelete = picked.length > 0 && picked.every((e) => canChange(user, e, 'delete'));
  const favs = useQuery({ queryKey: ['favorites'], queryFn: () => api.get<{ favorites: { path: string; color: string }[] }>('/api/favorites') });
  const favSet = new Set(favs.data?.favorites.map((f) => f.path));

  const open = (e: Entry) => {
    if (e.kind === 'folder') return navigate(hrefOf(e.path));
    const c = capsOf(e);
    const i = previewable.findIndex((p) => p.path === e.path);
    if (i >= 0) setPreview(i);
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
        {canChange(user, e, 'move') && (
          <DropdownMenuItem onSelect={() => setDialog({ type: 'move', paths: [e.path] })}>
            <FolderInput /> 옮기기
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
        const files = await filesFromDrop(e.dataTransfer);
        if (files.length) uploads.add(files, dir!);
      }}
    >
      <section className="mb-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          {crumbs}
          <h1 className="text-shine mt-1 truncate text-[26px] font-bold tracking-tight sm:text-[28px]">{title}</h1>
        </div>
        <div className="flex items-center gap-2">
          {here?.upload && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="primary">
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
          <div className="flex rounded-xl border border-border bg-white/[0.03] p-1">
            {(
              [
                ['list', List, '목록'],
                ['grid', LayoutGrid, '격자'],
              ] as const
            ).map(([v, Icon, label]) => (
              <Tooltip key={v} label={`${label}으로 보기`}>
                <button
                  onClick={() => setView(v)}
                  className={cn('grid size-9 place-items-center rounded-lg text-muted-foreground hover:text-foreground', view === v && 'bg-white/[0.08] text-foreground')}
                >
                  <Icon className="size-[18px]" />
                  <span className="sr-only">{label}</span>
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
      </section>

      {error ? (
        <EmptyState icon={<SearchX />} title={error} />
      ) : loading ? (
        <div className="glass grid gap-1 rounded-2xl p-2">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex h-[60px] items-center gap-4 px-3">
              <Skeleton className="size-10 rounded-xl" />
              <Skeleton className="h-4 flex-1 max-w-[320px]" />
              <Skeleton className="hidden h-4 w-20 sm:block" />
            </div>
          ))}
        </div>
      ) : !sorted.length ? (
        <div className="glass rounded-2xl">{empty}</div>
      ) : view === 'list' ? (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="hidden h-11 grid-cols-[44px_1fr_110px_150px_52px] items-center border-b border-border px-2 text-xs font-medium text-muted-foreground sm:grid">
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
                  onClick={(ev) => (ev.ctrlKey || ev.metaKey ? toggle(e.path) : open(e))}
                  className={cn(
                    'group grid min-h-[60px] cursor-pointer grid-cols-[44px_1fr_52px] items-center border-b border-border/60 px-2 transition-[background,box-shadow] duration-300 last:border-b-0 hover:bg-gradient-to-r hover:from-primary/[0.14] hover:via-white/[0.04] hover:to-transparent sm:grid-cols-[44px_1fr_110px_150px_52px]',
                    isSel && 'bg-selected shadow-[inset_0_0_0_1px_var(--selected-ring)] hover:bg-selected',
                    drop.over === e.path && 'bg-selected shadow-[inset_0_0_0_2px_var(--primary)]',
                  )}
                >
                  <span className="grid place-items-center" onClick={(ev) => ev.stopPropagation()}>
                    <Checkbox checked={isSel} onCheckedChange={(c) => toggle(e.path, c === true)} aria-label={`${e.name} 선택`} />
                  </span>
                  <span className="flex min-w-0 items-center gap-3 py-2 pl-2">
                    <FileIcon kind={e.kind} name={e.name} thumb={hasThumb(e) && capsOf(e).open ? urls.thumb(e.path, 240) : null} className="transition-[rotate,scale,box-shadow] duration-300 ease-[var(--ease-spring)] group-hover:-rotate-6 group-hover:scale-110 group-hover:shadow-[0_6px_18px_rgba(0,0,0,0.35)]" />
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium">{e.name}</span>
                      <span className="block truncate text-xs text-muted-foreground sm:hidden">
                        {meta(e)} · {relativeTime(e.mtime)}
                      </span>
                      {showLocation && (
                        <span className="hidden truncate text-xs text-muted-foreground sm:block">{whereLabel(parentOf(e.path), user.role !== 'admin')}</span>
                      )}
                    </span>
                    {e.cdn && <Globe className="size-3.5 shrink-0 text-accent-2/80" aria-label="CDN 공개" />}
                  </span>
                  <span className="tabular hidden text-right text-[13px] text-muted-foreground sm:block">{meta(e)}</span>
                  <span className="tabular hidden pl-6 text-[13px] text-muted-foreground sm:block">{relativeTime(e.mtime)}</span>
                  <span className="grid place-items-center">{menu(e)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <ul className="stagger grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] sm:gap-4">
          {sorted.map((e) => {
            const isSel = selected.has(e.path);
            return (
              <li
                key={e.path}
                {...dragRow(e)}
                onClick={(ev) => (ev.ctrlKey || ev.metaKey ? toggle(e.path) : open(e))}
                className={cn(
                  'glass group relative cursor-pointer overflow-hidden rounded-2xl transition-[box-shadow,translate,scale] duration-500 ease-[var(--ease-spring)] hover:-translate-y-1.5 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_22px_44px_rgba(0,0,0,0.45),0_0_0_1px_rgba(171,164,242,0.25)] active:scale-[0.97]',
                  (isSel || drop.over === e.path) && 'shadow-[inset_0_0_0_2px_var(--primary)]',
                )}
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-white/[0.02]">
                  {hasThumb(e) && capsOf(e).open ? (
                    <img src={urls.thumb(e.path, 480)} alt="" draggable={false} loading="lazy" decoding="async" className="img-in size-full object-cover transition-[scale] duration-700 ease-[var(--ease-out)] group-hover:scale-[1.08]" onLoad={(ev) => (ev.currentTarget.dataset.loaded = '')} onError={(ev) => (ev.currentTarget.style.visibility = 'hidden')} />
                  ) : (
                    <div className="grid size-full place-items-center">
                      <FileIcon kind={e.kind} name={e.name} size="lg" />
                    </div>
                  )}
                  <span
                    className={cn('absolute left-2.5 top-2.5 rounded-md bg-black/40 p-1 opacity-0 backdrop-blur transition-opacity group-hover:opacity-100', isSel && 'opacity-100')}
                    onClick={(ev) => ev.stopPropagation()}
                  >
                    <Checkbox checked={isSel} onCheckedChange={(c) => toggle(e.path, c === true)} aria-label={`${e.name} 선택`} />
                  </span>
                  {e.kind === 'video' && <span className="absolute bottom-2 right-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold">영상</span>}
                </div>
                <div className="flex items-center gap-1 py-2 pl-3 pr-1">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{e.name}</div>
                    <div className="tabular truncate text-[11px] text-muted-foreground">{meta(e)}</div>
                  </div>
                  {menu(e)}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {selected.size > 0 && (
        <div className="anim-rise floating fixed bottom-[calc(max(12px,env(safe-area-inset-bottom))+80px)] left-1/2 z-40 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-1 rounded-2xl p-1.5 pl-4 lg:bottom-6">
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
          {picked.length === 1 && capsOf(picked[0]).share && (
            <Button variant="ghost" size="sm" onClick={() => setDialog({ type: 'share', entry: picked[0] })}>
              <Link2 /> <span className="hidden sm:inline">공유</span>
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
        <div className="anim-fade pointer-events-none fixed inset-0 z-40 grid place-items-center bg-[rgba(7,8,13,0.7)] backdrop-blur-sm">
          <div className="anim-pop grid place-items-center gap-4 rounded-3xl border-2 border-dashed border-primary/60 bg-selected px-16 py-14 text-center shadow-[0_0_60px_rgba(90,79,207,0.35)]">
            <UploadCloud className="size-12 text-link" />
            <div className="text-lg font-semibold">여기에 놓으면 올라가요.</div>
            <div className="text-sm text-muted-foreground">{whereLabel(dir ?? '', user.role !== 'admin')}</div>
          </div>
        </div>
      )}

      {preview !== null && (
        <Preview
          items={previewable}
          index={preview}
          onIndex={setPreview}
          onClose={() => setPreview(null)}
          src={fsPreviewSource}
          extra={(e) => (capsOf(e).share ? <SharePanel path={e.path} compact /> : null)}
          canDownload={(e) => capsOf(e).download}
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
          await api.post('/api/fs/newfile', { path: dir, name });
          refreshFiles();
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
      <MoveDialog
        open={dialog?.type === 'move'}
        onOpenChange={(o) => !o && setDialog(null)}
        paths={dialog?.type === 'move' ? dialog.paths : []}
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
          await api.post('/api/fs/delete', { paths: dialog.paths });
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
      crumbs={boxList ? note('회원마다 하나씩 있는 개인 공간이에요. 스토리지와는 따로예요.') : ownTop && !isAdmin ? note('나만의 스토리지') : rel ? <Crumbs rel={rel} /> : note(`안녕하세요, ${user.name}님`)}
      entries={data?.entries}
      loading={isLoading}
      error={error ? errorMessage(error) : undefined}
      dir={rel}
      empty={
        <EmptyState icon={<FolderOpen />} title={boxTop ? '컨테이너가 비어 있어요.' : rel ? '빈 폴더예요.' : '아직 볼 수 있는 폴더가 없어요.'}>
          {data?.perms.includes('upload') ? '파일을 끌어다 놓거나 업로드 버튼을 눌러 올려 보세요.' : rel ? undefined : '관리자가 폴더를 열어 주면 여기에 보여요.'}
        </EmptyState>
      }
    />
  );
}

export function SearchPage() {
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  usePageTitle(`“${q}” 검색`);
  const { data, isLoading } = useQuery({
    queryKey: ['search', q],
    queryFn: () => api.get<{ entries: Entry[]; more?: 'limit' | 'time' | null }>(`/api/fs/search?q=${encodeURIComponent(q)}`),
    enabled: !!q,
  });
  return (
    <FileBrowser
      key={q}
      title={`“${q}” 검색 결과`}
      crumbs={
        <p className="text-[13px] text-muted-foreground">
          {data ? `${data.entries.length}개 찾았어요.` : '찾는 중…'}
          {data?.more === 'limit' && ' 더 있어요. 낱말을 더 자세히 적으면 나머지도 찾을 수 있어요.'}
          {data?.more === 'time' && ' 폴더가 아주 많아서 일부만 찾았어요. 낱말을 더 자세히 적어 보세요.'}
        </p>
      }
      entries={data?.entries}
      loading={isLoading}
      showLocation
      empty={<EmptyState icon={<SearchX />} title="찾는 파일이 없어요.">다른 낱말로 찾아보세요. 낱말을 띄어 쓰면 모두 들어간 것만 찾고, * 와 ? 도 쓸 수 있어요 (예: *.zip).</EmptyState>}
    />
  );
}

export function RecentPage() {
  usePageTitle('최근 파일');
  const location = useLocation();
  const { data, isLoading } = useQuery({ queryKey: ['recent'], queryFn: () => api.get<{ entries: Entry[] }>('/api/fs/recent?limit=60') });
  return (
    <FileBrowser
      key={location.key}
      title="최근 파일"
      crumbs={<p className="text-[13px] text-muted-foreground">최근에 바뀌거나 올라온 파일</p>}
      entries={data?.entries}
      loading={isLoading}
      showLocation
      empty={<EmptyState icon={<Clock />} title="최근 파일이 없어요." />}
    />
  );
}
