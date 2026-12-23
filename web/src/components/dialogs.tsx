import { useMutation, useQuery } from '@tanstack/react-query';
import { Box, Check, ChevronDown, ChevronRight, Copy, CornerLeftUp, FolderInput, HardDrive, Link2, Lock, QrCode } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, ApiError, eachPath, type Entry, type Share } from '@/lib/api';
import { useMe, useUser } from '@/lib/query';
import { runJob } from '@/lib/jobs';
import { capsAt } from '@/lib/perms';
import { BOX, cn, formatDate, inBox, whereLabel } from '@/lib/utils';
import { FileIcon, FOLDER_ICON_CHOICES } from './FileIcon';
import { Choices, FILE_LIMITS, QrDialog, SIZE_LIMITS } from './ShareTools';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input, Label } from './ui/input';
import { Spinner } from './ui/misc';
import { Switch } from './ui/switch';

export const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : '문제가 생겼어요.');

/** Copies and says what was copied ("링크", "초대 코드", ...), or that it didn't work. */
export async function copyText(text: string, what = '링크') {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    // http:// or old browsers
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    // Inside an open dialog: the dialog takes the focus back from anything outside it.
    (document.querySelector('[role="dialog"]') ?? document.body).appendChild(ta);
    ta.select();
    ok = document.execCommand('copy');
    ta.remove();
  }
  sayCopied(ok, what);
}
function sayCopied(ok: boolean, what: string) {
  const josa = /[가-힣]$/.test(what) && (what.charCodeAt(what.length - 1) - 0xac00) % 28 ? '을' : '를';
  if (ok) toast.success(`${what}${josa} 복사했어요.`);
  else toast.error(`${what}${josa} 복사하지 못했어요. 글자를 길게 눌러 직접 복사해 주세요.`);
}

/**
 * Copies text that has yet to come from the server. Safari only lets a page copy right at the tap, so it is promised
 * the text then; the others copy when it is here.
 */
export function copyWhenReady(text: Promise<string>, what = '링크') {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
    navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]).then(
      () => sayCopied(true, what),
      () => void text.then((t) => copyText(t, what)).catch(() => {}),
    );
  } else void text.then((t) => copyText(t, what)).catch(() => {});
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

/**
 * A folder's icon: 자동 (guessed from the name, as before) or 직접 고르기 (one of FOLDER_ICON_CHOICES).
 * Everyone who sees the folder sees the same icon.
 */
export function FolderIconDialog({
  open,
  onOpenChange,
  entry,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  entry: Entry | null;
  onSaved: () => void;
}) {
  const [manual, setManual] = useState(false);
  const [pick, setPick] = useState('folder');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open && entry) {
      setManual(!!entry.icon);
      setPick(entry.icon ?? 'folder');
    }
  }, [open, entry]);
  if (!entry) return null;
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/api/fs/icon', { path: entry.path, icon: manual ? pick : null });
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>폴더 아이콘</DialogTitle>
          <DialogDescription>
            '{entry.name}' 폴더의 아이콘이에요. 이 폴더를 보는 모든 사람에게 같은 아이콘으로 보여요.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="flex items-center gap-3 rounded-xl border border-border px-4 py-3">
            <FileIcon kind="folder" name={entry.name} icon={manual ? pick : undefined} />
            <div className="min-w-0 flex-1">
              <Label htmlFor="icon-manual" className="text-[14px] font-semibold">
                직접 고르기
              </Label>
              <p className="text-[12.5px] text-muted-foreground">{manual ? '아래에서 고른 아이콘을 써요.' : '자동: 폴더 이름을 보고 아이콘을 정해요.'}</p>
            </div>
            <Switch id="icon-manual" checked={manual} onCheckedChange={setManual} />
          </div>
          {manual && (
            <div role="radiogroup" aria-label="아이콘" className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {FOLDER_ICON_CHOICES.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={pick === c.key}
                  title={c.label}
                  onClick={() => setPick(c.key)}
                  className={cn(
                    'grid place-items-center gap-1 rounded-xl border px-1 py-2 text-[11px] text-muted-foreground outline-none transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring',
                    pick === c.key ? 'border-primary bg-primary/[0.06] font-semibold text-foreground' : 'border-transparent',
                  )}
                >
                  <FileIcon kind="folder" name="" icon={c.key} />
                  <span className="w-full truncate text-center">{c.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button type="button" variant="primary" disabled={busy} onClick={() => void save()}>
            저장
          </Button>
        </DialogFooter>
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

/** Where to move things: 스토리지 and 컨테이너 are two separate places, each opened and closed on its own. */
export function MoveDialog({
  open,
  onOpenChange,
  paths,
  start,
  onMoved,
  copy = false,
  onPick,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  paths: string[];
  start: string;
  onMoved: () => void;
  /** Copy instead of moving. */
  copy?: boolean;
  /** Only choose a folder to put something new into. */
  onPick?: (dir: string) => void;
}) {
  const user = useUser();
  const isAdmin = user.role === 'admin';
  // Where 컨테이너 starts: a member's own one; an admin picks whose.
  const boxRoot = user.container ? (isAdmin ? BOX : user.container) : null;
  const [place, setPlace] = useState<'storage' | 'box' | null>('storage');
  const [dir, setDir] = useState(start);
  useEffect(() => {
    if (!open) return;
    setDir(start);
    setPlace(inBox(start) && boxRoot ? 'box' : 'storage');
  }, [open, start]);
  const root = place === 'box' ? boxRoot! : '';
  const { data, isLoading } = useQuery({
    queryKey: ['list', dir],
    queryFn: () => api.get<{ entries: Entry[] }>(`/api/fs/list?refresh=1&path=${encodeURIComponent(dir)}`),
    enabled: open && place !== null,
  });
  const folders = (data?.entries ?? []).filter((e) => e.kind === 'folder' && (copy || !paths.includes(e.path))).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const move = useMutation({
    mutationFn: async () => {
      if (!copy) return void (await eachPath('/api/fs/move', paths, { to: dir }));
      // It may take minutes: the window closes and a notice counts up.
      onOpenChange(false);
      if (await runJob('/api/fs/copy', { paths, to: dir }, '복사하는 중')) toast.success(`${paths.length}개를 복사했어요.`);
      onMoved();
    },
    onSuccess: () => {
      if (copy) return;
      toast.success(`${paths.length}개를 옮겼어요.`);
      onMoved();
      onOpenChange(false);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  // Opening one closes the other and starts at its top.
  const toggle = (p: 'storage' | 'box') => {
    if (place === p) return setPlace(null);
    setPlace(p);
    setDir(p === 'box' ? boxRoot! : '');
  };
  const rest = dir === root ? [] : dir.slice(root ? root.length + 1 : 0).split('/');
  const at = (i: number) => [root, ...rest.slice(0, i + 1)].filter(Boolean).join('/');
  // Only where this person may put things (the list of everyone's 컨테이너 itself takes nothing directly).
  const noRight = place !== null && (!capsAt(user, dir)[copy || onPick ? 'upload' : 'move'] || dir === BOX);
  const blocked = place === null || noRight || paths.some((p) => dir === p || dir.startsWith(p + '/'));
  const verb = onPick ? '올릴' : copy ? '복사할' : '옮길';
  const section = (p: 'storage' | 'box', label: string, icon: ReactNode, hint: string) => (
    <div className={cn('overflow-hidden rounded-xl border border-border', place === p && 'border-primary/40')}>
      <button
        className={cn('flex h-12 w-full items-center gap-3 px-3 text-left text-sm font-semibold hover:bg-hover [&_svg]:size-[18px]', place === p && 'bg-selected')}
        aria-expanded={place === p}
        onClick={() => toggle(p)}
      >
        <span className="text-link">{icon}</span>
        <span className="flex-1">
          {label} <span className="ml-1 text-xs font-normal text-muted-foreground">{hint}</span>
        </span>
        <ChevronDown className={cn('text-muted-foreground transition-transform', place !== p && '-rotate-90')} />
      </button>
      {place === p && (
        <div className="border-t border-border bg-tint/[0.02]">
          {rest.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-1 px-3 pt-2 text-[13px]">
              <button className="rounded-md px-1.5 py-0.5 text-text-2 hover:bg-hover" onClick={() => setDir(root)}>
                {label}
              </button>
              {rest.map((c, i) => (
                <span key={i} className="flex items-center gap-1">
                  <ChevronRight className="size-3.5 text-muted-foreground" />
                  <button className="max-w-[160px] truncate rounded-md px-1.5 py-0.5 text-text-2 hover:bg-hover" onClick={() => setDir(at(i))}>
                    {c}
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="h-[220px] overflow-y-auto p-1.5">
            {rest.length > 0 && (
              <button className="flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-hover" onClick={() => setDir(rest.length > 1 ? at(rest.length - 2) : root)}>
                <CornerLeftUp className="size-4" /> 위로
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
            {!isLoading && !folders.length && <div className="grid h-32 place-items-center text-sm text-muted-foreground">{rest.length ? '안에 폴더가 없어요.' : '폴더가 없어요.'}</div>}
          </div>
        </div>
      )}
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{onPick ? '어디에 올릴까요?' : copy ? '어디에 복사할까요?' : '어디로 옮길까요?'}</DialogTitle>
          <DialogDescription>{onPick ? '폴더를 골라 주세요.' : `${paths.length}개 항목`}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {section('storage', '스토리지', <HardDrive />, '함께 쓰는 폴더')}
          {boxRoot && section('box', BOX, <Box />, isAdmin ? '회원마다 하나씩' : '나만 쓰는 공간')}
        </div>
        <p className="min-h-5 truncate text-[13px] text-muted-foreground">{place === null ? '스토리지나 컨테이너를 눌러서 열어 주세요.' : noRight ? `여기에는 ${verb} 수 없어요. 안의 폴더를 골라 주세요.` : `${verb} 곳: ${whereLabel(dir, !isAdmin)}`}</p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button variant="primary" disabled={move.isPending || blocked} onClick={() => (onPick ? (onOpenChange(false), onPick(dir)) : move.mutate())}>
            {copy ? <Copy /> : <FolderInput />} {onPick ? '여기에 올리기' : copy ? '여기에 복사' : '여기로 옮기기'}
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

const TIMES = [
  { label: '제한 없음', n: null },
  { label: '1번', n: 1 },
  { label: '5번', n: 5 },
  { label: '10번', n: 10 },
] as const;

/** Share link settings: expiry + optional password, then copy the link. */
export function SharePanel({ path, compact, isDir }: { path: string; compact?: boolean; isDir?: boolean }) {
  const { data: me } = useMe();
  const def = me?.shareDefaultDays ?? 7;
  const [days, setDays] = useState<number | null>(def || null);
  const [usePw, setUsePw] = useState(false);
  const [pw, setPw] = useState('');
  const [times, setTimes] = useState<number | null>(null);
  const [receive, setReceive] = useState(false);
  const [files, setFiles] = useState<number | null>(null);
  const [size, setSize] = useState<number | null>(null);
  const [qr, setQr] = useState(false);
  const [share, setShare] = useState<Share | null>(null);
  useEffect(() => {
    setShare(null);
    setDays(def || null);
    setPw('');
    setUsePw(false);
    setTimes(null);
    setReceive(false);
    setFiles(null);
    setSize(null);
  }, [path]);
  const create = useMutation({
    mutationFn: () => api.post<{ share: Share }>('/api/shares', { path, days, password: usePw ? pw : null, maxDownloads: receive ? files : times, maxGB: receive ? size : null, receive }),
    onSuccess: (r) => setShare(r.share),
    onError: (err) => toast.error(errorMessage(err)),
  });
  // A link already made keeps the settings it was made with: changing one starts a new link.
  const change = (f: () => void) => {
    f();
    setShare(null);
  };
  return (
    <div className={cn('grid gap-4', compact && 'mt-4 border-t border-border pt-5')}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Link2 className="size-4 text-link" /> 공유 링크
      </div>
      {isDir && (
        <div className="grid gap-2">
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="링크 종류">
            {([false, true] as const).map((r) => (
              <button
                key={String(r)}
                role="radio"
                aria-checked={receive === r}
                onClick={() => change(() => setReceive(r))}
                className={cn(
                  'h-10 rounded-lg border border-border text-[13px] font-semibold text-text-2 hover:bg-hover',
                  receive === r && 'border-primary/50 bg-selected text-foreground',
                )}
              >
                {r ? '받기 링크' : '보기 링크'}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {receive ? '받은 사람은 이 폴더에 파일을 보내기만 할 수 있어요. 안에 있는 파일은 못 봐요.' : '받은 사람은 로그인 없이 폴더 안을 보고 내려받을 수 있어요.'}
          </p>
        </div>
      )}
      <div className="grid gap-2">
        <span className="text-xs text-muted-foreground">유효 기간</span>
        <div className="grid grid-cols-4 gap-1.5">
          {EXPIRY.map((e) => (
            <button
              key={e.label}
              onClick={() => change(() => setDays(e.days))}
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
      <div className={cn('grid gap-2', receive && 'hidden')}>
        <span className="text-xs text-muted-foreground">내려받기 횟수 (다 쓰면 링크가 꺼져요)</span>
        <div className="grid grid-cols-4 gap-1.5">
          {TIMES.map((e) => (
            <button
              key={e.label}
              onClick={() => change(() => setTimes(e.n))}
              className={cn(
                'h-10 rounded-lg border border-border text-[13px] font-semibold text-text-2 hover:bg-hover',
                times === e.n && 'border-primary/50 bg-selected text-foreground',
              )}
            >
              {e.label}
            </button>
          ))}
        </div>
      </div>
      {receive && (
        <>
          <div className="grid gap-2">
            <span className="text-xs text-muted-foreground">받을 파일 수</span>
            <Choices value={files} onChange={(v) => change(() => setFiles(v))} options={FILE_LIMITS} />
          </div>
          <div className="grid gap-2">
            <span className="text-xs text-muted-foreground">받을 용량 (모두 합쳐서)</span>
            <Choices value={size} onChange={(v) => change(() => setSize(v))} options={SIZE_LIMITS} />
          </div>
        </>
      )}
      <label className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm text-text-2">
          <Lock className="size-4 text-muted-foreground" /> 비밀번호 걸기
        </span>
        <Switch checked={usePw} onCheckedChange={(v) => change(() => setUsePw(v))} />
      </label>
      {usePw && <Input type="text" placeholder="링크 비밀번호 (4자 이상)" value={pw} onChange={(e) => change(() => setPw(e.target.value))} className="h-11" autoComplete="off" />}
      {share ? (
        <div className="grid gap-2">
          <div className="flex gap-2">
            <Input readOnly value={share.url} className="h-11 font-mono text-[13px]" onFocus={(e) => e.target.select()} />
            <Button variant="primary" size="icon" onClick={() => void copyText(share.url)}>
              <Copy />
              <span className="sr-only">복사</span>
            </Button>
            <Button variant="glass" size="icon" onClick={() => setQr(true)}>
              <QrCode />
              <span className="sr-only">QR 코드</span>
            </Button>
          </div>
          <QrDialog share={qr ? share : null} onClose={() => setQr(false)} />
          <p className="flex items-center gap-1.5 text-xs text-ok-soft">
            <Check className="size-3.5" /> 링크를 만들었어요{share.expiresAt ? ` · ${formatDate(share.expiresAt)}까지` : ' · 기한 없음'}
            {share.maxDownloads ? ` · ${share.maxDownloads}${share.receive ? '개' : '번'}까지` : ''}
          </p>
        </div>
      ) : (
        <Button variant="primary" disabled={create.isPending || (usePw && pw.length < 4)} onClick={() => copyWhenReady(create.mutateAsync().then((r) => r.share.url))}>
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
          <DialogDescription>로그인 없이 쓸 수 있는 링크를 만들어요.</DialogDescription>
        </DialogHeader>
        {entry && <SharePanel path={entry.path} isDir={entry.kind === 'folder'} />}
      </DialogContent>
    </Dialog>
  );
}
