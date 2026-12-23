// 내 정보 → 2단계 인증: turn on with a phone app (QR code), keep recovery codes, turn off.
import { useMutation } from '@tanstack/react-query';
import { Copy, Download, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { copyText, errorMessage } from './dialogs';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Badge } from './ui/misc';
import { api, type User } from '@/lib/api';
import { queryClient, useMe, useUser, type MeResponse } from '@/lib/query';
import { formatDate } from '@/lib/utils';

const setUser = (user: User) => queryClient.setQueryData<MeResponse>(['me'], (old) => ({ ...old, siteName: old?.siteName ?? 'Aurora', user }));

/** While the codes show, a touch beside the window or Esc doesn't close it: they are not shown again. */
const KEEP_OPEN = { onInteractOutside: (e: Event) => e.preventDefault(), onEscapeKeyDown: (e: Event) => e.preventDefault() };

/** The recovery codes, shown once: copy or save as a text file. */
function RecoveryCodes({ codes }: { codes: string[] }) {
  const site = useMe().data?.siteName ?? 'Aurora';
  const user = useUser();
  const text = `${site} 복구 코드 (@${user.username})\n휴대폰을 잃어버렸을 때 인증 코드 대신 하나씩 쓸 수 있어요. 한 번 쓴 코드는 다시 못 써요.\n\n${codes.join('\n')}\n`;
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = `${site}-복구코드.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className="grid gap-3">
      <p className="rounded-xl border border-warn/25 bg-warn/10 px-3.5 py-2.5 text-[13px] text-warn-soft">
        이 코드는 지금 한 번만 보여요. 휴대폰을 잃어버리면 이 코드로 들어올 수 있으니 안전한 곳에 적어 두세요.
      </p>
      <ul className="grid grid-cols-2 gap-1.5 rounded-xl bg-tint/[0.04] p-3 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button variant="glass" className="flex-1" onClick={() => void copyText(text)}>
          <Copy /> 복사
        </Button>
        <Button variant="glass" className="flex-1" onClick={save}>
          <Download /> 파일로 저장
        </Button>
      </div>
    </div>
  );
}

function SetupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const start = useMutation({
    mutationFn: () => api.post<{ secret: string; qr: string }>('/api/me/2fa/start', { password: pw }),
    onSuccess: (r) => setSetup(r),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const enable = useMutation({
    mutationFn: () => api.post<{ user: User; recoveryCodes: string[] }>('/api/me/2fa/enable', { code }),
    onSuccess: (r) => {
      setUser(r.user);
      setCodes(r.recoveryCodes);
      toast.success('2단계 인증을 켰어요.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) (setPw(''), setCode(''), setSetup(null), setCodes(null));
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent {...(codes ? KEEP_OPEN : {})}>
        <DialogHeader>
          <DialogTitle>{codes ? '복구 코드' : '2단계 인증 켜기'}</DialogTitle>
          <DialogDescription>
            {codes
              ? '휴대폰이 없을 때 쓰는 코드예요.'
              : setup
                ? 'Google Authenticator, Microsoft Authenticator 같은 인증 앱으로 QR 코드를 찍고, 앱에 나온 6자리를 넣어 주세요.'
                : '로그인할 때 비밀번호에 더해 휴대폰 인증 앱의 6자리 숫자를 한 번 더 넣어요. 먼저 비밀번호를 넣어 주세요.'}
          </DialogDescription>
        </DialogHeader>
        {codes ? (
          <div className="grid gap-3">
            <RecoveryCodes codes={codes} />
            <Button variant="primary" onClick={() => close(false)}>
              적어 뒀어요
            </Button>
          </div>
        ) : setup ? (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              enable.mutate();
            }}
          >
            <img src={setup.qr} alt="인증 앱으로 찍을 QR 코드" className="mx-auto size-48 rounded-xl bg-white p-2" />
            <p className="text-center text-xs text-muted-foreground">
              QR 코드를 못 찍으면 앱에 이 키를 직접 넣어요
              <br />
              <button type="button" className="mt-1 break-all font-mono text-[13px] text-foreground hover:underline" onClick={() => void copyText(setup.secret)}>
                {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
              </button>
            </p>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="앱에 나온 6자리"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="h-12 text-center font-mono text-lg tracking-[0.3em] placeholder:font-sans placeholder:text-sm placeholder:tracking-normal"
              autoFocus
            />
            <Button type="submit" variant="primary" disabled={code.length !== 6 || enable.isPending}>
              켜기
            </Button>
          </form>
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              start.mutate();
            }}
          >
            <Input type="password" autoComplete="current-password" placeholder="내 비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} className="h-11" autoFocus />
            <Button type="submit" variant="primary" disabled={!pw || start.isPending}>
              다음
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Password again, then: new recovery codes, or turning it off. */
function PasswordDialog({ mode, onOpenChange }: { mode: 'recovery' | 'off' | null; onOpenChange: (o: boolean) => void }) {
  const [pw, setPw] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const run = useMutation({
    mutationFn: () => api.post<{ user: User; recoveryCodes?: string[] }>(mode === 'off' ? '/api/me/2fa/disable' : '/api/me/2fa/recovery', { password: pw }),
    onSuccess: (r) => {
      setUser(r.user);
      if (r.recoveryCodes) setCodes(r.recoveryCodes);
      else {
        toast.success('2단계 인증을 껐어요.');
        close(false);
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const close = (o: boolean) => {
    if (!o) (setPw(''), setCodes(null));
    onOpenChange(o);
  };
  return (
    <Dialog open={!!mode} onOpenChange={close}>
      <DialogContent {...(codes ? KEEP_OPEN : {})}>
        <DialogHeader>
          <DialogTitle>{mode === 'off' ? '2단계 인증 끄기' : '복구 코드 새로 받기'}</DialogTitle>
          <DialogDescription>
            {codes ? '전에 받은 복구 코드는 이제 못 써요.' : mode === 'off' ? '끄면 비밀번호만으로 로그인돼요. 비밀번호를 넣어 주세요.' : '새로 받으면 전에 받은 코드는 못 쓰게 돼요. 비밀번호를 넣어 주세요.'}
          </DialogDescription>
        </DialogHeader>
        {codes ? (
          <div className="grid gap-3">
            <RecoveryCodes codes={codes} />
            <Button variant="primary" onClick={() => close(false)}>
              적어 뒀어요
            </Button>
          </div>
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              run.mutate();
            }}
          >
            <Input type="password" autoComplete="current-password" placeholder="내 비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} className="h-11" autoFocus />
            <Button type="submit" variant={mode === 'off' ? 'danger' : 'primary'} disabled={!pw || run.isPending}>
              {mode === 'off' ? '끄기' : '새로 받기'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function TwoFactorSection() {
  const user = useUser();
  const [setup, setSetup] = useState(false);
  const [mode, setMode] = useState<'recovery' | 'off' | null>(null);
  const on = !!user.twoFactorAt;
  return (
    <section className="glass grid content-start gap-3 rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <ShieldCheck className="size-[18px] text-link" /> 2단계 인증
        </h2>
        {on ? <Badge tone="ok">켜짐</Badge> : <Badge>꺼짐</Badge>}
      </div>
      <p className="text-sm text-text-2">
        {on
          ? `${formatDate(user.twoFactorAt!)}에 켰어요. 로그인할 때 인증 앱의 6자리를 한 번 더 넣어요. 남은 복구 코드 ${user.recoveryLeft ?? 0}개.`
          : '비밀번호가 새어 나가도 내 휴대폰 없이는 들어올 수 없게 해요. 인증 앱(Google Authenticator 등)이 있으면 1분이면 켜요.'}
      </p>
      {on ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="glass" onClick={() => setMode('recovery')}>
            복구 코드 새로 받기
          </Button>
          <Button variant="danger-ghost" onClick={() => setMode('off')}>
            끄기
          </Button>
        </div>
      ) : (
        <Button variant="primary" className="justify-self-start" onClick={() => setSetup(true)}>
          <ShieldCheck /> 켜기
        </Button>
      )}
      <SetupDialog open={setup} onOpenChange={setSetup} />
      <PasswordDialog mode={mode} onOpenChange={(o) => !o && setMode(null)} />
    </section>
  );
}
