import { useMutation } from '@tanstack/react-query';
import { Copy, Download } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { copyText, errorMessage } from './dialogs';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Switch } from './ui/switch';
import { api, type Share } from '@/lib/api';
import { queryClient } from '@/lib/query';
import { cn, formatBytes, formatDate } from '@/lib/utils';

/** A row of choices, one of them on. */
export function Choices<T extends string | number | null>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: readonly (readonly [string, T])[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(68px,1fr))] gap-1.5" role="radiogroup">
      {options.map(([label, v]) => (
        <button
          key={label}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn('h-10 whitespace-nowrap rounded-lg border border-border px-1.5 text-[13px] font-semibold text-text-2 hover:bg-hover', value === v && 'border-primary/50 bg-selected text-foreground')}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export const FILE_LIMITS = [['제한 없음', null], ['10개', 10], ['50개', 50], ['100개', 100]] as const;
export const SIZE_LIMITS = [['제한 없음', null], ['1GB', 1], ['10GB', 10], ['50GB', 50]] as const;
const TIMES = [['제한 없음', null], ['1번', 1], ['5번', 5], ['10번', 10]] as const;

/** The link as a picture to point a phone at. */
export function QrDialog({ share, onClose }: { share: Share | null; onClose: () => void }) {
  const src = share ? `/api/shares/${share.id}/qr` : '';
  return (
    <Dialog open={!!share} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="truncate">{share?.name}</DialogTitle>
          <DialogDescription>휴대폰 카메라로 찍으면 이 링크가 열려요.</DialogDescription>
        </DialogHeader>
        {share && (
          <>
            <img src={src} alt="공유 링크 QR 코드" className="mx-auto size-60 rounded-2xl bg-white p-3" />
            <p className="break-all text-center font-mono text-xs text-muted-foreground">{share.url}</p>
            <DialogFooter>
              <Button variant="glass" onClick={() => void copyText(share.url)}>
                <Copy /> 링크 복사
              </Button>
              <Button variant="primary" asChild>
                <a href={src} download={`${share.name}-QR.svg`}>
                  <Download /> 그림으로 저장
                </a>
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const Part = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-2">
    <span className="text-xs text-muted-foreground">{label}</span>
    {children}
  </div>
);
type Limit = number | null | 'keep';

/** Changes a link that is out already: its address stays the same. Only what was touched is sent. */
export function EditShareDialog({ share, onClose }: { share: Share | null; onClose: () => void }) {
  const [days, setDays] = useState<Limit>('keep');
  const [times, setTimes] = useState<Limit>('keep');
  const [size, setSize] = useState<Limit>('keep');
  const [pwOn, setPwOn] = useState(false);
  const [pw, setPw] = useState('');
  useEffect(() => {
    if (!share) return;
    setDays('keep');
    setTimes('keep');
    setSize('keep');
    setPwOn(share.hasPassword);
    setPw('');
  }, [share]);
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {};
      if (days !== 'keep') body.days = days;
      if (times !== 'keep') body.maxDownloads = times;
      if (size !== 'keep') body.maxGB = size;
      if (!pwOn && share!.hasPassword) body.password = null;
      if (pwOn && pw) body.password = pw;
      return api.patch(`/api/shares/${share!.id}`, body);
    },
    onSuccess: () => {
      toast.success('링크를 고쳤어요.');
      void queryClient.invalidateQueries({ queryKey: ['shares'] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!share) return null;
  const r = share.receive;
  const touched = days !== 'keep' || times !== 'keep' || size !== 'keep' || pwOn !== share.hasPassword || !!pw;
  const badPw = pwOn && (pw ? pw.length < 4 : !share.hasPassword);
  const until = share.expiresAt ? `지금: ${formatDate(share.expiresAt)}까지` : '지금: 기한 없음';
  const count = share.maxDownloads ? `지금: ${share.downloads}/${share.maxDownloads}${r ? '개' : '번'}` : '지금: 제한 없음';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="truncate">{share.name}</DialogTitle>
          <DialogDescription>주소는 그대로예요. 이미 받은 사람도 바뀐 대로 쓰게 돼요.</DialogDescription>
        </DialogHeader>
        <Part label={`기한 (오늘부터) · ${until}`}>
          <Choices value={days} onChange={setDays} options={[['그대로', 'keep'], ['1일', 1], ['7일', 7], ['30일', 30], ['무기한', null]]} />
        </Part>
        <Part label={`${r ? '받을 파일 수' : '내려받기 횟수'} · ${count}`}>
          <Choices value={times} onChange={setTimes} options={[['그대로', 'keep'], ...(r ? FILE_LIMITS : TIMES)] as [string, Limit][]} />
        </Part>
        {r && (
          <Part label={`받을 용량 · 지금: ${share.maxBytes ? `${formatBytes(share.gotBytes)} / ${formatBytes(share.maxBytes)}` : '제한 없음'}`}>
            <Choices value={size} onChange={setSize} options={[['그대로', 'keep'], ...SIZE_LIMITS] as [string, Limit][]} />
          </Part>
        )}
        <label className="flex items-center justify-between gap-3 text-sm text-text-2">
          비밀번호
          <Switch checked={pwOn} onCheckedChange={setPwOn} />
        </label>
        {pwOn && <Input type="text" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={share.hasPassword ? '바꾸려면 새 비밀번호 (비우면 그대로)' : '링크 비밀번호 (4자 이상)'} className="h-11" />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" disabled={!touched || badPw || save.isPending} onClick={() => save.mutate()}>
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
