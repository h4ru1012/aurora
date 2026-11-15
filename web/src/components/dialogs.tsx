import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, ChevronRight, Copy, CornerLeftUp, FolderInput, Link2, Lock } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, ApiError, type Entry, type Share } from '@/lib/api';
import { useMe, useUser } from '@/lib/query';
import { cn, formatDate } from '@/lib/utils';
import { FileIcon } from './FileIcon';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input, Label } from './ui/input';
import { Spinner } from './ui/misc';
import { Switch } from './ui/switch';

export const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : '문제가 생겼어요.');

/** Copies and says what was copied ("링크", "초대 코드", ...). */
export async function copyText(text: string, what = '링크') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // http:// or old browsers
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast.success(`${what}${/[가-힣]$/.test(what) && (what.charCodeAt(what.length - 1) - 0xac00) % 28 ? '을' : '를'} 복사했어요.`);
}

export function NameDialog({
  open,
  onOpenChange,
  title,
  label,
  initial = '',
  submitLabel,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  label: string;
  initial?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<unknown>;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setName(initial);
  }, [open, initial]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            setBusy(true);
            try {
              await onSubmit(name.trim());
              onOpenChange(false);
            } catch (err) {
              toast.error(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="name-input">{label}</Label>
            <Input
              id="name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              onFocus={(e) => {
                // Select the name without the extension.
                const dot = e.target.value.lastIndexOf('.');
                e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length);
              }}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              취소
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  danger,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onOpenChange(false);
              } catch (err) {
                toast.error(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Folder picker for "이동". */
export function MoveDialog({
  open,
  onOpenChange,
  paths,
  start,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  paths: string[];
  start: string;
  onMoved: () => void;
}) {
  const [dir, setDir] = useState(start);
  useEffect(() => {
    if (open) setDir(start);
  }, [open, start]);
  const { data, isLoading } = useQuery({
    queryKey: ['list', dir],
    queryFn: () => api.get<{ entries: Entry[] }>(`/api/fs/list?path=${encodeURIComponent(dir)}`),
    enabled: open,
  });
  const user = useUser();
  const isAdmin = user.role === 'admin';
  // 컨테이너 isn't in the 스토리지 list, so it gets its own row at the top: a member's own one, all of them for an admin.
  const boxRoot = user.container ? (isAdmin ? '컨테이너' : user.container) : null;
  const inOwnBox = !isAdmin && !!user.container && (dir === user.container || dir.startsWith(user.container + '/'));
  const folders = (data?.entries ?? []).filter((e) => e.kind === 'folder' && !paths.includes(e.path)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const move = useMutation({
    mutationFn: () => api.post('/api/fs/move', { paths, to: dir }),
    onSuccess: () => {
      toast.success(`${paths.length}개를 옮겼어요.`);
      onMoved();
      onOpenChange(false);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  // A member's trail inside their 컨테이너 starts at "컨테이너" (the folder above it isn't theirs to open).
  const crumbs: { label: string; path: string }[] = [];
  if (inOwnBox) {
    crumbs.push({ label: '컨테이너', path: user.container! });
    const rest = dir.slice(user.container!.length + 1);
    rest.split('/').filter(Boolean).forEach((c, i, all) => crumbs.push({ label: c, path: `${user.container}/${all.slice(0, i + 1).join('/')}` }));
  } else {
    dir.split('/').filter(Boolean).forEach((c, i, all) => crumbs.push({ label: c, path: all.slice(0, i + 1).join('/') }));
  }
  const parent = inOwnBox && dir === user.container ? '' : dir.split('/').slice(0, -1).join('/');
  const blocked = paths.some((p) => dir === p || dir.startsWith(p + '/'));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle>어디로 옮길까요?</DialogTitle>
          <DialogDescription>{paths.length}개 항목</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
          <button className="rounded-md px-1.5 py-0.5 text-text-2 hover:bg-hover" onClick={() => setDir('')}>
            스토리지
          </button>
          {crumbs.map((c) => (
            <span key={c.path} className="flex items-center gap-1">
              <ChevronRight className="size-3.5 text-muted-foreground" />
              <button className="max-w-[160px] truncate rounded-md px-1.5 py-0.5 text-text-2 hover:bg-hover" onClick={() => setDir(c.path)}>
                {c.label}
              </button>
            </span>
          ))}
        </div>
        <div className="h-[300px] overflow-y-auto rounded-xl border border-border bg-white/[0.02] p-1.5">
          {dir && (
            <button className="flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-hover" onClick={() => setDir(parent)}>
              <CornerLeftUp className="size-4" /> 위 폴더로
            </button>
          )}
          {!dir && boxRoot && (
            <button className="flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-hover" onClick={() => setDir(boxRoot)}>
              <FileIcon kind="folder" name="컨테이너" size="sm" />
              <span className="flex-1 truncate">컨테이너</span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>
          )}
          {isLoading && (
            <div className="grid h-40 place-items-center">
              <Spinner />
            </div>
          )}
          {folders.map((f) => (
            <button key={f.path} className="flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-hover" onClick={() => setDir(f.path)}>
              <FileIcon kind="folder" name={f.name} size="sm" />
              <span className="flex-1 truncate">{f.name}</span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>
          ))}
          {!isLoading && !folders.length && !(!dir && boxRoot) && <div className="grid h-32 place-items-center text-sm text-muted-foreground">하위 폴더가 없어요.</div>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button variant="primary" disabled={move.isPending || blocked} onClick={() => move.mutate()}>
            <FolderInput /> 여기로 옮기기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const EXPIRY = [
  { label: '1일', days: 1 },
  { label: '7일', days: 7 },
  { label: '30일', days: 30 },
  { label: '무기한', days: null },
] as const;

/** Share link settings: expiry + optional password, then copy the link. */
export function SharePanel({ path, compact }: { path: string; compact?: boolean }) {
  const { data: me } = useMe();
  const def = me?.shareDefaultDays ?? 7;
  const [days, setDays] = useState<number | null>(def || null);
  const [usePw, setUsePw] = useState(false);
  const [pw, setPw] = useState('');
  const [share, setShare] = useState<Share | null>(null);
  useEffect(() => {
    setShare(null);
    setDays(def || null);
    setPw('');
    setUsePw(false);
  }, [path]);
  const create = useMutation({
    mutationFn: () => api.post<{ share: Share }>('/api/shares', { path, days, password: usePw ? pw : null }),
    onSuccess: (r) => {
      setShare(r.share);
      void copyText(r.share.url);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <div className={cn('grid gap-4', compact && 'mt-4 border-t border-border pt-5')}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Link2 className="size-4 text-link" /> 공유 링크
      </div>
      <div className="grid gap-2">
        <span className="text-xs text-muted-foreground">유효 기간</span>
        <div className="grid grid-cols-4 gap-1.5">
          {EXPIRY.map((e) => (
            <button
              key={e.label}
              onClick={() => setDays(e.days)}
              className={cn(
                'h-10 rounded-lg border border-border text-[13px] font-semibold text-text-2 hover:bg-hover',
                days === e.days && 'border-primary/50 bg-selected text-foreground',
              )}
            >
              {e.label}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm text-text-2">
          <Lock className="size-4 text-muted-foreground" /> 비밀번호 걸기
        </span>
        <Switch checked={usePw} onCheckedChange={setUsePw} />
      </label>
      {usePw && <Input type="text" placeholder="링크 비밀번호 (4자 이상)" value={pw} onChange={(e) => setPw(e.target.value)} className="h-11" autoComplete="off" />}
      {share ? (
        <div className="grid gap-2">
          <div className="flex gap-2">
            <Input readOnly value={share.url} className="h-11 font-mono text-[13px]" onFocus={(e) => e.target.select()} />
            <Button variant="primary" size="icon" onClick={() => void copyText(share.url)}>
              <Copy />
              <span className="sr-only">복사</span>
            </Button>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-ok-soft">
            <Check className="size-3.5" /> 링크를 만들고 복사했어요{share.expiresAt ? ` · ${formatDate(share.expiresAt)}까지` : ' · 기한 없음'}
          </p>
        </div>
      ) : (
        <Button variant="primary" disabled={create.isPending || (usePw && pw.length < 4)} onClick={() => create.mutate()}>
          <Link2 /> 링크 만들고 복사
        </Button>
      )}
    </div>
  );
}

export function ShareDialog({ open, onOpenChange, entry }: { open: boolean; onOpenChange: (o: boolean) => void; entry: Entry | null }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="truncate">{entry?.name}</DialogTitle>
          <DialogDescription>링크를 받은 사람은 로그인 없이 보고 내려받을 수 있어요.</DialogDescription>
        </DialogHeader>
        {entry && <SharePanel path={entry.path} />}
      </DialogContent>
    </Dialog>
  );
}
