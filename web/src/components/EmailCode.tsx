import { useMutation } from '@tanstack/react-query';
import { MailCheck, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from './dialogs';
import { Button } from './ui/button';
import { Input, Label } from './ui/input';
import { api, type User } from '@/lib/api';
import { queryClient, usePageTitle, type MeResponse } from '@/lib/query';

/** "1234 5678" while typing, digits only underneath. */
const pretty = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return d.length > 4 ? `${d.slice(0, 4)} ${d.slice(4)}` : d;
};

/** Type the 8-digit code from the mail; "다시 보내기" sends a new one. */
export function CodeStep({
  email,
  onVerify,
  onResend,
  compact,
}: {
  email: string | null;
  onVerify: (code: string) => Promise<unknown>;
  onResend: () => Promise<unknown>;
  compact?: boolean;
}) {
  const [code, setCode] = useState('');
  const [note, setNote] = useState<string>();
  const verify = useMutation({ mutationFn: () => onVerify(code.replace(/\D/g, '')) });
  const resend = useMutation({
    mutationFn: onResend,
    onSuccess: () => {
      setNote('새 코드를 보냈어요. 이전 코드는 더 못 써요.');
      setCode('');
      verify.reset();
    },
  });
  const err = verify.error ?? resend.error;
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.replace(/\D/g, '').length === 8) verify.mutate();
      }}
    >
      {!compact && (
        <div className="grid justify-items-center gap-3 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary/15 text-link">
            <MailCheck className="size-6" />
          </span>
          <div className="text-lg font-bold">메일로 받은 코드를 넣어 주세요</div>
        </div>
      )}
      <p className="text-center text-sm leading-relaxed text-muted-foreground">
        {email ? (
          <>
            <b className="text-text-2">{email}</b> 로 8자리 인증 코드를 보냈어요.
          </>
        ) : (
          '가입할 때 넣은 이메일로 8자리 인증 코드를 보냈어요.'
        )}{' '}
        10분 안에 넣어 주세요.
      </p>
      <p className="rounded-xl border border-border bg-input px-3 py-2.5 text-center text-[13px] leading-relaxed text-text-2">
        메일이 안 보이면 <b className="text-warn-soft">스팸함(정크 메일)</b>도 꼭 확인해 주세요.
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor="email-code" className="sr-only">
          인증 코드
        </Label>
        <Input
          id="email-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="0000 0000"
          value={pretty(code)}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
          className="h-14 text-center font-mono text-2xl tracking-[0.3em] placeholder:tracking-[0.3em]"
          autoFocus
        />
      </div>
      {err ? <p className="text-center text-[13px] text-danger-soft">{errorMessage(err)}</p> : note ? <p className="text-center text-[13px] text-ok-soft">{note}</p> : null}
      <Button type="submit" variant="primary" size="lg" disabled={code.length !== 8 || verify.isPending}>
        확인
      </Button>
      <Button type="button" variant="ghost" size="sm" className="justify-self-center text-muted-foreground" disabled={resend.isPending} onClick={() => resend.mutate()}>
        <RotateCw /> 코드 다시 보내기
      </Button>
    </form>
  );
}

/** Members who must add a confirmed e-mail see this instead of the app. */
export function EmailGate({ user }: { user: User }) {
  usePageTitle('이메일 인증');
  const [email, setEmail] = useState(user.email ?? '');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (to: string) => api.post<{ email: string }>('/api/me/email', { email: to }),
    onSuccess: (r) => setSentTo(r.email),
  });
  const done = (u: User) => {
    queryClient.setQueryData<MeResponse>(['me'], (old) => (old ? { ...old, user: u } : old));
    void queryClient.invalidateQueries();
  };
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="grid w-full max-w-[440px] gap-5 rounded-2xl border border-border bg-background p-6 shadow-float sm:p-8">
        {sentTo ? (
          <CodeStep
            email={sentTo}
            onVerify={async (code) => done((await api.post<{ user: User }>('/api/me/email/verify', { code })).user)}
            onResend={() => api.post('/api/me/email', { email: sentTo })}
          />
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              send.mutate(email.trim());
            }}
          >
            <div className="grid justify-items-center gap-3 text-center">
              <span className="grid size-12 place-items-center rounded-2xl bg-primary/15 text-link">
                <MailCheck className="size-6" />
              </span>
              <div className="text-lg font-bold">이메일을 등록해 주세요</div>
              <p className="text-sm text-muted-foreground">{user.name} 님, 이제 이메일 인증이 필요해요. 받을 수 있는 주소를 넣으면 8자리 코드를 보내 드려요.</p>
            </div>
            <Input type="email" autoComplete="email" placeholder="me@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            {send.error && <p className="text-center text-[13px] text-danger-soft">{errorMessage(send.error)}</p>}
            <Button type="submit" variant="primary" size="lg" disabled={!email.includes('@') || send.isPending}>
              코드 받기
            </Button>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:underline"
              onClick={async () => {
                await api.post('/api/auth/logout').catch(() => {});
                queryClient.clear();
                window.location.href = '/login';
              }}
            >
              로그아웃
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
