import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Eye, EyeOff, ShieldCheck, Ticket } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Logo } from '@/components/FileIcon';
import { errorMessage } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Label } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError, type User } from '@/lib/api';
import { queryClient, useMe, usePageTitle, type MeResponse } from '@/lib/query';
import { cn } from '@/lib/utils';
import { CodeStep } from '@/components/EmailCode';
import { SIGNUP_RESULT, SignupDiscordStep } from '@/components/Discord';

function PasswordInput(props: React.ComponentProps<typeof Input>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? 'text' : 'password'} className="pr-12" />
      <button
        type="button"
        tabIndex={-1}
        className="absolute right-1.5 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:text-foreground"
        onClick={() => setShow((s) => !s)}
      >
        {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
        <span className="sr-only">{show ? '비밀번호 숨기기' : '비밀번호 보기'}</span>
      </button>
    </div>
  );
}

function ErrorText({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-xl border border-danger/25 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger-soft">
      {children}
    </p>
  );
}

function SwitchLine({ question, action, onClick }: { question: string; action: string; onClick: () => void }) {
  return (
    <p className="mt-auto pt-2 text-center text-[13px] text-muted-foreground">
      {question}{' '}
      <button type="button" onClick={onClick} className="font-semibold text-link outline-none hover:underline focus-visible:underline">
        {action}
      </button>
    </p>
  );
}

function LoginForm({ onSwitch }: { onSwitch: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [codeFor, setCodeFor] = useState<string | null | undefined>(undefined);
  const [discordPass, setDiscordPass] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Back from Discord while signing up.
  const signupResult = params.get('signup-discord');
  const resultText = signupResult ? SIGNUP_RESULT[signupResult] : undefined;
  const login = useMutation({
    mutationFn: () => api.post<{ user: User }>('/api/auth/login', { username, password, remember }),
    onError: (err) => {
      // Signed up but never typed the code: show the code step right here.
      if (err instanceof ApiError && err.data.emailUnverified) setCodeFor((err.data.email as string | null) ?? null);
      // Signed up and confirmed the e-mail, but Discord isn't linked yet: that step, right here.
      else if (err instanceof ApiError && err.data.discordUnlinked && typeof err.data.discordPass === 'string') setDiscordPass(err.data.discordPass);
    },
    onSuccess: ({ user }) => {
      queryClient.setQueryData<MeResponse>(['me'], (old) => ({ ...old, siteName: old?.siteName ?? 'Aurora', user }));
      const next = params.get('next');
      navigate(next && next.startsWith('/') && !next.startsWith('//') ? next : '/files', { replace: true });
    },
  });
  if (discordPass) return <SignupDiscordStep pass={discordPass} onBack={() => (setDiscordPass(null), login.reset())} />;
  if (codeFor !== undefined) {
    return (
      <div className="grid h-full content-center gap-3">
        <CodeStep
          email={codeFor}
          onVerify={async (code) => {
            await api.post('/api/auth/verify', { username, code });
            setCodeFor(undefined);
            login.mutate();
          }}
          onResend={() => api.post('/api/auth/resend', { username, password })}
        />
        <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => (setCodeFor(undefined), login.reset())}>
          돌아가기
        </button>
      </div>
    );
  }

  return (
    <form
      className="stagger flex h-full flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        login.mutate();
      }}
    >
      {resultText && (
        <p role="status" className={cn('rounded-xl border px-3.5 py-2.5 text-[13px]', signupResult === 'linked' ? 'border-ok/25 bg-ok/10 text-ok-soft' : 'border-warn/25 bg-warn/10 text-warn-soft')}>
          {resultText}
        </p>
      )}
      <div className="grid gap-2">
        <Label htmlFor="login-id">아이디</Label>
        <Input id="login-id" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="login-pw">비밀번호</Label>
        <PasswordInput id="login-pw" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      <label className="flex h-11 cursor-pointer items-center gap-2.5 text-sm text-text-2">
        <Checkbox checked={remember} onCheckedChange={(c) => setRemember(c === true)} />
        로그인 상태 유지
      </label>
      <ErrorText>{login.error ? errorMessage(login.error) : undefined}</ErrorText>
      <Button type="submit" variant="primary" size="lg" disabled={login.isPending}>
        로그인
      </Button>
      <SwitchLine question="처음이신가요?" action="회원가입" onClick={onSwitch} />
    </form>
  );
}

function SignupForm({ onDone, inviteOnly, emailRequired, legalRequired = true }: { onDone: () => void; inviteOnly?: boolean; emailRequired?: boolean; legalRequired?: boolean }) {
  const fieldH = 'h-11 rounded-[11px] text-[14px]';
  const [f, setF] = useState({ username: '', name: '', password: '', confirm: '', inviteCode: '', email: '' });
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [localError, setLocalError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [discordPass, setDiscordPass] = useState<string | null>(null);
  const navigate = useNavigate();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const signup = useMutation({
    mutationFn: () => api.post<{ user: User | null; pending: boolean; emailSent?: boolean; email?: string | null; discordPass?: string | null }>('/api/auth/signup', { ...f, agree }),
    onSuccess: (r) => {
      if (r.emailSent) setCodeFor(r.email ?? f.email);
      else if (r.discordPass) setDiscordPass(r.discordPass);
      else if (r.user) {
        queryClient.setQueryData<MeResponse>(['me'], (old) => ({ ...old, siteName: old?.siteName ?? 'Aurora', user: r.user }));
        navigate('/files', { replace: true });
      } else setPending(true);
    },
  });

  const err = localError ?? (signup.error ? errorMessage(signup.error) : undefined);

  // E-mail first, then Discord; only then is the application in.
  if (discordPass && !pending) return <SignupDiscordStep pass={discordPass} />;

  if (codeFor && !pending) {
    return (
      <div className="grid h-full content-center">
        <CodeStep
          email={codeFor}
          onVerify={async (code) => {
            const r = await api.post<{ discordPass?: string | null }>('/api/auth/verify', { username: f.username, code });
            if (r.discordPass) setDiscordPass(r.discordPass);
            else setPending(true);
          }}
          onResend={() => api.post('/api/auth/resend', { username: f.username, password: f.password })}
        />
      </div>
    );
  }

  if (pending) {
    return (
      <div className="grid h-full content-center justify-items-center gap-4 text-center">
        <CheckCircle2 className="size-12 text-ok" />
        <div className="text-lg font-bold">{codeFor ? '이메일 인증까지 끝났어요.' : '가입 신청을 보냈어요.'}</div>
        <p className="max-w-[300px] text-sm leading-relaxed text-muted-foreground">관리자가 승인하면 알림 없이 바로 로그인돼요. 조금 뒤에 다시 들어와 주세요.</p>
        <Button variant="glass" onClick={onDone}>
          로그인 화면으로
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex h-full flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        setLocalError(undefined);
        if (!/^[A-Za-z0-9]{4,20}$/.test(f.username)) return setLocalError('아이디는 영문과 숫자 4~20자로 만들어 주세요.');
        if (f.password.length < 8) return setLocalError('비밀번호는 8자 이상이어야 해요.');
        if (f.password !== f.confirm) return setLocalError('비밀번호가 서로 달라요.');
        if (inviteOnly && !f.inviteCode.trim()) return setLocalError('지금은 초대 코드가 있어야 가입할 수 있어요.');
        if (emailRequired && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) return setLocalError('이메일 주소를 확인해 주세요.');
        if (legalRequired && !agree) return setLocalError('이용약관과 개인정보 처리방침에 동의해 주세요.');
        signup.mutate();
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="su-id">아이디</Label>
        <Input id="su-id" placeholder="영문 숫자 4~20자" autoComplete="username" autoCapitalize="none" value={f.username} onChange={set('username')} required className={fieldH} />
      </div>
      {emailRequired && (
        <div className="grid gap-1.5">
          <Label htmlFor="su-email">이메일</Label>
          <Input id="su-email" type="email" placeholder="인증 코드를 받을 주소" autoComplete="email" value={f.email} onChange={set('email')} required className={fieldH} />
          <p className="text-xs text-muted-foreground">이 주소로 인증 코드를 보내요. 안 오면 스팸함도 확인해 주세요.</p>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="su-name">이름</Label>
        <Input id="su-name" placeholder="관리자가 알아볼 수 있는 이름" autoComplete="name" value={f.name} onChange={set('name')} required className={fieldH} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="su-pw">비밀번호</Label>
          <PasswordInput id="su-pw" placeholder="8자 이상" autoComplete="new-password" value={f.password} onChange={set('password')} required className={fieldH} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="su-pw2">비밀번호 확인</Label>
          <PasswordInput id="su-pw2" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required className={fieldH} />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="su-invite" className="flex items-center gap-1.5">
          <Ticket className="size-3.5" /> 초대 코드 <span className="text-muted-foreground">{inviteOnly ? '(필수)' : '(선택)'}</span>
        </Label>
        <Input id="su-invite" placeholder={inviteOnly ? '관리자에게 받은 코드' : '관리자에게 받은 코드가 있으면 넣어 주세요.'} autoCapitalize="characters" value={f.inviteCode} onChange={set('inviteCode')} className="h-11 rounded-[11px] border-dashed font-mono uppercase tracking-wider placeholder:font-sans placeholder:normal-case placeholder:tracking-normal" />
      </div>
      {/* Asked only when 관리 → 설정 says to (the server checks the same setting). */}
      {legalRequired && (
        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-text-2">
          <Checkbox checked={agree} onCheckedChange={(c) => setAgree(c === true)} />
          <span>
            <Link to="/terms" target="_blank" className="text-link hover:underline">
              이용약관
            </Link>
            과{' '}
            <Link to="/privacy" target="_blank" className="text-link hover:underline">
              개인정보 처리방침
            </Link>
            에 동의해요. (필수)
          </span>
        </label>
      )}
      <Button type="submit" variant="primary" size="lg" disabled={signup.isPending}>
        가입 신청
      </Button>
      {/* One line that is either the hint or the error, so nothing below moves. */}
      <p role={err ? 'alert' : undefined} className={cn('min-h-[18px] text-center text-xs', err ? 'text-danger-soft' : 'text-muted-foreground')}>
        {err ?? (inviteOnly ? '지금은 초대 코드로만 가입할 수 있어요.' : '관리자가 승인하면 알림 없이 바로 로그인돼요.')}
      </p>
      <SwitchLine question="이미 계정이 있나요?" action="로그인" onClick={onDone} />
    </form>
  );
}

export function LoginPage() {
  const [tab, setTab] = useState('login');
  const { data } = useMe();
  usePageTitle('로그인');
  const loginTitle = data?.loginTitle || '내 스토리지,\n어디서든.';
  const host = window.location.host;
  const secure = window.location.protocol === 'https:';
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-8 sm:py-10">
      <div className="glass-strong anim-pop grid w-full max-w-[420px] overflow-hidden rounded-[28px] shadow-float md:max-w-[920px] md:grid-cols-[1fr_440px]">
        {/* Left: title (like DSM) */}
        <section className="relative flex flex-col gap-6 overflow-hidden border-b border-border p-6 sm:p-8 md:min-h-[600px] md:border-b-0 md:border-r md:p-10">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-90"
            style={{
              background:
                'radial-gradient(420px 320px at 0% 0%, rgba(90,79,207,0.38), transparent 70%), radial-gradient(380px 300px at 100% 100%, rgba(91,127,230,0.16), transparent 70%)',
            }}
          />
          {/* Two slow lights drifting behind the title. */}
          <i aria-hidden className="pointer-events-none absolute -left-24 top-6 size-80 rounded-full bg-[radial-gradient(circle,rgba(125,116,230,0.5),transparent_65%)] blur-2xl animate-[blob-a_16s_ease-in-out_infinite_alternate]" />
          <i aria-hidden className="pointer-events-none absolute -bottom-28 -right-10 size-96 rounded-full bg-[radial-gradient(circle,rgba(91,127,230,0.38),transparent_65%)] blur-2xl animate-[blob-b_21s_ease-in-out_infinite_alternate]" />
          <Logo name={data?.siteName} className="anim-float relative [&>span:first-child]:size-11 [&>span:first-child]:rounded-[13px] [&>span:last-child]:text-xl" />
          <div className="relative md:mt-auto">
            {/* Set in 관리 → 설정; line breaks only on wide screens. */}
            <h1 className="text-shine break-keep text-[26px] font-bold leading-tight tracking-tight md:text-[40px]">
              <span className="md:hidden">{loginTitle.replace(/\n/g, ' ')}</span>
              <span className="hidden whitespace-pre-line md:inline">{loginTitle}</span>
            </h1>
            <p className="mt-2 max-w-[320px] whitespace-pre-line text-sm leading-relaxed text-muted-foreground md:mt-3 md:text-[15px]">
              {data?.loginNotice || '사진, 영상, 문서를 어디서든 보고 내려받으세요. 관리자가 승인한 사람만 들어올 수 있어요.'}
            </p>
          </div>
          <p className="relative hidden items-center gap-1.5 text-xs text-muted-foreground md:flex">
            {secure && <ShieldCheck className="size-3.5 text-ok" />}
            {host}
            {secure && ' · 안전하게 연결됨'}
            <span className="mx-1">·</span>
            <Link to="/terms" className="hover:text-foreground hover:underline">
              이용약관
            </Link>
            <span>·</span>
            <Link to="/privacy" className="hover:text-foreground hover:underline">
              개인정보 처리방침
            </Link>
          </p>
        </section>

        {/* Right: login / sign up */}
        <section className="p-6 sm:p-8 md:flex md:flex-col md:justify-center md:p-10 [&_[role=tabpanel]]:h-full">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="mb-6">
              <TabsTrigger value="login">로그인</TabsTrigger>
              <TabsTrigger value="signup">회원가입</TabsTrigger>
            </TabsList>
            <div className="grid">
              {(
                [
                  ['login', <LoginForm key="l" onSwitch={() => setTab('signup')} />],
                  ['signup', <SignupForm key="s" inviteOnly={data?.signupOpen === false} emailRequired={data?.emailRequired} legalRequired={data?.legalRequired !== false} onDone={() => setTab('login')} />],
                ] as const
              ).map(([value, form]) => (
                <TabsContent
                  key={value}
                  value={value}
                  forceMount
                  className="outline-none transition-[opacity,translate] duration-200 [grid-area:1/1] data-[state=inactive]:pointer-events-none data-[state=inactive]:invisible data-[state=inactive]:translate-y-1 data-[state=inactive]:opacity-0"
                >
                  {form}
                </TabsContent>
              ))}
            </div>
          </Tabs>
        </section>
      </div>
      <p className="mt-6 flex flex-wrap items-center justify-center gap-1.5 text-xs text-muted-foreground md:hidden">
        {secure && <ShieldCheck className="size-3.5 text-ok" />}
        {host}
        {secure && ' · 안전하게 연결됨'}
        <span>·</span>
        <Link to="/terms" className="hover:underline">
          이용약관
        </Link>
        <span>·</span>
        <Link to="/privacy" className="hover:underline">
          개인정보 처리방침
        </Link>
      </p>
    </div>
  );
}
