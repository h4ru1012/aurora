import { useMutation } from '@tanstack/react-query';
import { startAuthentication } from '@simplewebauthn/browser';
import { CheckCircle2, Cloud, CloudFog, CloudRain, CloudSnow, Eye, EyeOff, Fingerprint, Moon, ShieldCheck, Sun, Ticket } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Logo } from '@/components/FileIcon';
import { useNow } from '@/components/Ago';
import { useSkyTest } from '@/lib/sky/test';
import { placeNow, SkyCredit, SkyPanel, usePublicSky } from '@/components/SkyBanner';
import { errorMessage } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Label } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError, type User } from '@/lib/api';
import { afterLogin, queryClient, useMe, usePageTitle, type MeResponse } from '@/lib/query';
import { cn } from '@/lib/utils';
import { CodeStep } from '@/components/EmailCode';
import { passkeysHere } from '@/components/MyDevices';
import { SIGNUP_RESULT, SignupDiscordStep } from '@/components/Discord';

function PasswordInput(props: React.ComponentProps<typeof Input>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? 'text' : 'password'} className={cn(props.className, 'pr-12')} />
      <button
        type="button"
        tabIndex={-1}
        className="absolute right-1.5 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:text-foreground"
        onClick={() => setShow((s) => !s)}
      >
        {show ? <EyeOff key="off" className="anim-pop size-[18px]" /> : <Eye key="on" className="anim-pop size-[18px]" />}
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

/**
 * 아이디 찾기 / 비밀번호 찾기. Everything goes by mail to the address the account confirmed, and the screen says
 * the same thing whether or not an account matched (so it can't be used to find out who is here).
 */
function FindAccount({ mode, onBack, canRecover }: { mode: 'id' | 'pw'; onBack: (username?: string) => void; canRecover: boolean }) {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [step, setStep] = useState<'ask' | 'code' | 'done'>('ask');
  const [localError, setLocalError] = useState<string>();
  const ask = useMutation({
    mutationFn: () => (mode === 'id' ? api.post('/api/auth/find-id', { email }) : api.post('/api/auth/reset/start', { username, email })),
    onSuccess: () => setStep(mode === 'id' ? 'done' : 'code'),
  });
  const finish = useMutation({
    mutationFn: () => api.post('/api/auth/reset/finish', { username, code, password: pw }),
    onSuccess: () => setStep('done'),
  });
  const err = localError ?? (ask.error ? errorMessage(ask.error) : finish.error ? errorMessage(finish.error) : undefined);
  const title = mode === 'id' ? '아이디 찾기' : '비밀번호 찾기';
  const back = (
    <button type="button" className="mt-auto pt-2 text-center text-[13px] text-muted-foreground hover:underline" onClick={() => onBack(step === 'done' && mode === 'pw' ? username : undefined)}>
      로그인으로 돌아가기
    </button>
  );

  if (!canRecover) {
    return (
      <div className="flex h-full flex-col gap-4">
        <div className="text-lg font-bold">{title}</div>
        <p className="text-sm leading-relaxed text-muted-foreground">이 사이트는 메일을 보낼 수 없어서 찾기를 쓸 수 없어요. 관리자에게 물어봐 주세요.</p>
        {back}
      </div>
    );
  }
  if (step === 'done') {
    return (
      <div className="stagger grid h-full content-center justify-items-center gap-4 text-center">
        <CheckCircle2 className="size-12 text-ok" />
        <div className="text-lg font-bold">{mode === 'id' ? '메일을 확인해 주세요.' : '비밀번호를 새로 정했어요.'}</div>
        <p className="max-w-[300px] text-sm leading-relaxed text-muted-foreground">
          {mode === 'id'
            ? '이 주소로 등록된 계정이 있으면 아이디를 메일로 보냈어요. 몇 분 안에 안 오면 스팸함도 확인해 주세요.'
            : '새 비밀번호로 로그인해 주세요. 다른 기기에 로그인돼 있던 것은 모두 로그아웃됐어요.'}
        </p>
        <Button variant="glass" onClick={() => onBack(mode === 'pw' ? username : undefined)}>
          로그인 화면으로
        </Button>
      </div>
    );
  }
  if (step === 'code') {
    return (
      <form
        className="stagger flex h-full flex-col gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          setLocalError(undefined);
          if (code.replace(/\D/g, '').length !== 8) return setLocalError('메일로 받은 8자리 코드를 넣어 주세요.');
          if (pw.length < 8) return setLocalError('비밀번호는 8자 이상이어야 해요.');
          if (pw !== pw2) return setLocalError('비밀번호가 서로 달라요.');
          finish.mutate();
        }}
      >
        <div className="text-lg font-bold">{title}</div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          아이디와 이메일이 맞으면 그 주소로 8자리 코드를 보냈어요. 코드는 10분 동안 쓸 수 있어요. 안 오면 스팸함도 확인하고, 1분쯤 지나 다시 받아 보세요.
        </p>
        <div className="grid gap-1.5">
          <Label htmlFor="rs-code">받은 코드</Label>
          <Input id="rs-code" inputMode="numeric" autoComplete="one-time-code" placeholder="1234 5678" value={code} onChange={(e) => setCode(e.target.value)} required className="h-12 font-mono tracking-widest" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="rs-pw">새 비밀번호</Label>
            <PasswordInput id="rs-pw" placeholder="8자 이상" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required className="h-12" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rs-pw2">비밀번호 확인</Label>
            <PasswordInput id="rs-pw2" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required className="h-12" />
          </div>
        </div>
        <ErrorText>{err}</ErrorText>
        <Button type="submit" variant="primary" size="lg" disabled={finish.isPending}>
          비밀번호 새로 정하기
        </Button>
        <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => (setStep('ask'), setCode(''), finish.reset(), ask.reset())}>
          코드를 다시 받기
        </button>
        {back}
      </form>
    );
  }
  return (
    <form
      className="stagger flex h-full flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        setLocalError(undefined);
        if (mode === 'pw' && !username.trim()) return setLocalError('아이디를 넣어 주세요.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setLocalError('이메일 주소를 확인해 주세요.');
        ask.mutate();
      }}
    >
      <div className="text-lg font-bold">{title}</div>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        {mode === 'id'
          ? '가입할 때 인증한 이메일을 넣으면 그 주소로 아이디를 보내 드려요.'
          : '아이디와 가입할 때 인증한 이메일을 넣으면, 그 주소로 비밀번호를 새로 정하는 코드를 보내 드려요.'}
      </p>
      {mode === 'pw' && (
        <div className="grid gap-1.5">
          <Label htmlFor="rs-id">아이디</Label>
          <Input id="rs-id" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} required className="h-12" />
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="rs-email">이메일</Label>
        <Input id="rs-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={mode === 'id'} className="h-12" />
      </div>
      <p className="text-xs text-muted-foreground">이메일을 인증하지 않은 계정은 찾을 수 없어요. 그럴 때는 관리자에게 물어봐 주세요.</p>
      <ErrorText>{err}</ErrorText>
      <Button type="submit" variant="primary" size="lg" disabled={ask.isPending}>
        {mode === 'id' ? '아이디 받기' : '코드 받기'}
      </Button>
      {back}
    </form>
  );
}

/** 2단계 인증: the 6 digits from the phone app (or a recovery code). */
function OtpStep({ ticket, onDone, onBack }: { ticket: string; onDone: (user: User) => void; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const check = useMutation({
    mutationFn: () => api.post<{ user: User }>('/api/auth/login/2fa', { ticket, code }),
    onSuccess: (r) => onDone(r.user),
  });
  return (
    <form
      className="stagger grid h-full content-center gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        check.mutate();
      }}
    >
      <div className="grid gap-1">
        <h2 className="text-lg font-bold">2단계 인증</h2>
        <p className="text-[13px] text-muted-foreground">
          {recovery ? '인증 앱을 쓸 수 없으면, 켤 때 받아 둔 복구 코드 하나를 넣어 주세요. 한 번 쓴 코드는 다시 못 써요.' : '휴대폰의 인증 앱에 보이는 6자리 숫자를 넣어 주세요.'}
        </p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="login-otp">{recovery ? '복구 코드' : '인증 코드'}</Label>
        <Input
          id="login-otp"
          key={recovery ? 'r' : 'c'}
          inputMode={recovery ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoCapitalize="none"
          placeholder={recovery ? 'abcd-efgh-jkmn' : '123456'}
          maxLength={recovery ? 20 : 6}
          value={code}
          onChange={(e) => setCode(recovery ? e.target.value : e.target.value.replace(/\D/g, ''))}
          className="h-12 text-center font-mono text-lg tracking-[0.3em] placeholder:font-sans placeholder:text-sm placeholder:tracking-normal"
          required
          autoFocus
        />
      </div>
      <ErrorText>{check.error ? errorMessage(check.error) : undefined}</ErrorText>
      <Button type="submit" variant="primary" size="lg" disabled={check.isPending || (!recovery && code.length !== 6)}>
        확인
      </Button>
      <div className="flex items-center justify-between text-[13px] text-muted-foreground">
        <button type="button" className="hover:text-foreground hover:underline" onClick={onBack}>
          돌아가기
        </button>
        <button type="button" className="hover:text-foreground hover:underline" onClick={() => (setRecovery(!recovery), setCode(''), check.reset())}>
          {recovery ? '인증 앱 코드 넣기' : '휴대폰이 없어요 (복구 코드)'}
        </button>
      </div>
    </form>
  );
}

function LoginForm({ onSwitch }: { onSwitch: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [codeFor, setCodeFor] = useState<string | null | undefined>(undefined);
  const [finding, setFinding] = useState<'id' | 'pw' | null>(null);
  const canRecover = !!useMe().data?.canRecover;
  const [discordPass, setDiscordPass] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const [otpTicket, setOtpTicket] = useState<string | null>(null);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Back from Discord while signing up.
  const signupResult = params.get('signup-discord');
  const resultText = signupResult ? SIGNUP_RESULT[signupResult] : undefined;
  const login = useMutation({
    mutationFn: () => api.post<{ user?: User; twoFactor?: boolean; ticket?: string }>('/api/auth/login', { username, password, remember }),
    onError: (err) => {
      // Signed up but never typed the code: show the code step right here.
      if (err instanceof ApiError && err.data.emailUnverified) setCodeFor((err.data.email as string | null) ?? null);
      // Signed up and confirmed the e-mail, but Discord isn't linked yet: that step, right here.
      else if (err instanceof ApiError && err.data.discordUnlinked && typeof err.data.discordPass === 'string') setDiscordPass(err.data.discordPass);
    },
    onSuccess: (r) => {
      if (r.twoFactor && r.ticket) setOtpTicket(r.ticket);
      else if (r.user) loggedIn(r.user);
    },
  });
  const host = useMe().data?.passkeyHost;
  const passkey = useMutation({
    mutationFn: async () => {
      const { ticket, options } = await api.post<{ ticket: string; options: Parameters<typeof startAuthentication>[0]['optionsJSON'] }>('/api/auth/passkey/start');
      const response = await startAuthentication({ optionsJSON: options }).catch(() => null); // closed by the person
      return response && api.post<{ user: User }>('/api/auth/passkey/finish', { ticket, response, remember });
    },
    onSuccess: (r) => r && loggedIn(r.user),
  });
  const loggedIn = (user: User) => {
    queryClient.setQueryData<MeResponse>(['me'], (old) => ({ ...old, siteName: old?.siteName ?? 'Aurora', user }));
    navigate(afterLogin(window.location.search), { replace: true });
  };
  if (otpTicket) return <OtpStep ticket={otpTicket} onDone={loggedIn} onBack={() => (setOtpTicket(null), setPassword(''), login.reset())} />;
  if (discordPass) return <SignupDiscordStep pass={discordPass} onBack={() => (setDiscordPass(null), login.reset())} />;
  if (finding) {
    return (
      <FindAccount
        mode={finding}
        canRecover={canRecover}
        onBack={(name) => {
          setFinding(null);
          login.reset();
          if (name) (setUsername(name), setPassword(''));
        }}
      />
    );
  }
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
      <div className="flex items-center justify-between gap-3">
        <label className="flex h-11 cursor-pointer items-center gap-2.5 text-sm text-text-2">
          <Checkbox checked={remember} onCheckedChange={(c) => setRemember(c === true)} />
          로그인 상태 유지
        </label>
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <button type="button" onClick={() => setFinding('id')} className="outline-none hover:text-foreground hover:underline focus-visible:underline">
            아이디 찾기
          </button>
          <span aria-hidden>·</span>
          <button type="button" onClick={() => setFinding('pw')} className="outline-none hover:text-foreground hover:underline focus-visible:underline">
            비밀번호 찾기
          </button>
        </span>
      </div>
      <ErrorText>{login.error ? errorMessage(login.error) : passkey.error ? errorMessage(passkey.error) : undefined}</ErrorText>
      <Button type="submit" variant="primary" size="lg" disabled={login.isPending} className="sweep">
        {login.isPending ? <span className="animate-pulse">로그인하는 중…</span> : '로그인'}
      </Button>
      {passkeysHere(host) && (
        <Button type="button" variant="glass" size="lg" disabled={passkey.isPending} onClick={() => (login.reset(), passkey.mutate())}>
          <Fingerprint /> 패스키로 로그인
        </Button>
      )}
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
      <div className="stagger grid h-full content-center justify-items-center gap-4 text-center">
        <CheckCircle2 className="size-12 text-ok" />
        <div className="text-lg font-bold">{codeFor ? '이메일 인증까지 끝났어요.' : '가입 신청을 보냈어요.'}</div>
        <p className="max-w-[300px] text-sm leading-relaxed text-muted-foreground">{codeFor ? '관리자가 승인하면 메일로 알려 드려요.' : '관리자가 승인하면 바로 로그인돼요. 조금 뒤에 다시 들어와 주세요.'} 승인하기 전에 본인 확인을 위해 관리자가 연락할 수 있어요.</p>
        <Button variant="glass" onClick={onDone}>
          로그인 화면으로
        </Button>
      </div>
    );
  }

  return (
    <form
      className="stagger flex h-full flex-col gap-3.5"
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
      <div className="grid gap-3.5 md:grid-cols-2 md:gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="su-id">아이디</Label>
          <Input id="su-id" placeholder="영문 숫자 4~20자" autoComplete="username" autoCapitalize="none" value={f.username} onChange={set('username')} required className={fieldH} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="su-name">이름</Label>
          <Input id="su-name" placeholder="관리자가 알아볼 이름" autoComplete="name" value={f.name} onChange={set('name')} required className={fieldH} />
        </div>
      </div>
      {emailRequired && (
        <div className="grid gap-1.5">
          <Label htmlFor="su-email">이메일</Label>
          <Input id="su-email" type="email" placeholder="인증 코드를 받을 주소" autoComplete="email" value={f.email} onChange={set('email')} required className={fieldH} />
          <p className="text-xs text-muted-foreground">이 주소로 인증 코드를 보내요. 안 오면 스팸함도 확인해 주세요.</p>
        </div>
      )}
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
      <p className="text-xs leading-relaxed text-muted-foreground">승인하기 전에 본인 확인을 위해 관리자가 {emailRequired ? '적어 주신 이메일 등으로 ' : ''}연락할 수 있어요.</p>
      <Button type="submit" variant="primary" size="lg" disabled={signup.isPending} className="sweep">
        {signup.isPending ? <span className="animate-pulse">보내는 중…</span> : '가입 신청'}
      </Button>
      {/* One line that is either the hint or the error, so nothing below moves. */}
      <p role={err ? 'alert' : undefined} className={cn('min-h-[18px] text-center text-xs', err ? 'text-danger-soft' : 'text-muted-foreground')}>
        {err ?? (inviteOnly ? '지금은 초대 코드로만 가입할 수 있어요.' : emailRequired ? '관리자가 승인하면 메일로 알려 드려요.' : '관리자가 승인하면 바로 로그인돼요.')}
      </p>
      <SwitchLine question="이미 계정이 있나요?" action="로그인" onClick={onDone} />
    </form>
  );
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** Text whose letters rise one after another. Words stay whole (a line never breaks inside one). */
function Letters({ text, start = 0, step = 45 }: { text: string; start?: number; step?: number }) {
  let i = 0;
  return (
    <>
      {text.split('\n').map((line, li) => (
        <span key={li} className="block">
          {line.split(/(\s+)/).map((word, wi) =>
            /^\s+$/.test(word) ? (
              ' '
            ) : (
              <span key={wi} className="inline-block whitespace-nowrap">
                {[...word].map((ch, ci) => (
                  <span key={ci} className="letter-in" style={{ animationDelay: `${start + i++ * step}ms` }}>
                    {ch}
                  </span>
                ))}
              </span>
            ),
          )}
        </span>
      ))}
    </>
  );
}
const SHADOW = '[text-shadow:0_1px_12px_rgba(8,12,32,0.55)]';

/** Date, time, place and weather under the sky (the visitor's own when known), kept current. */
function SkyLine() {
  const { data } = usePublicSky();
  const now = useNow() + useSkyTest().shift;
  const k = placeNow(now, data?.place.tz ?? null);
  const hh = k.hour === 0 ? '밤 12시' : k.hour < 12 ? `오전 ${k.hour}시` : k.hour === 12 ? '낮 12시' : `오후 ${k.hour - 12}시`;
  const w = data?.weather;
  const night = k.hour < 6 || k.hour >= 19;
  const icon = w?.snow ? (
    <CloudSnow className="anim-float" />
  ) : w?.rain ? (
    <CloudRain className="anim-float" />
  ) : w?.fog ? (
    <CloudFog className="anim-float" />
  ) : w && w.cloud > 0.6 ? (
    <Cloud className="anim-float" />
  ) : night ? (
    <Moon className="anim-float" />
  ) : (
    <Sun className="animate-[spin_14s_linear_infinite]" />
  );
  return (
    <div className={cn('flex items-center gap-2 text-[clamp(12.5px,0.85vw,14px)] font-semibold text-white/90 [&_svg]:size-[1.35em] [&_svg]:shrink-0', SHADOW)}>
      {icon}
      <span className="min-w-0">
      {k.month}월 {k.day}일 {DAYS[k.weekday]}요일 · {hh}
      {k.minute ? ` ${k.minute}분` : ''}
      {data?.place.name ? ` · ${data.place.name}` : ''}
      {w?.name ? `${data?.place.name ? ' ' : ' · '}${w.name}${w.temp != null ? ` ${w.temp}°C` : ''}` : ''}
      </span>
    </div>
  );
}

function FooterLinks({ className, delay }: { className?: string; delay?: number }) {
  const host = window.location.host;
  const secure = window.location.protocol === 'https:';
  return (
    <p className={cn('flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs', className)} style={delay ? { animationDelay: `${delay}ms` } : undefined}>
      {secure && <ShieldCheck className="size-3.5 text-ok" />}
      {host}
      {secure && ' · 안전하게 연결됨'}
      <span className="mx-1">·</span>
      <Link to="/terms" className="hover:underline">
        이용약관
      </Link>
      <span>·</span>
      <Link to="/privacy" className="hover:underline">
        개인정보 처리방침
      </Link>
      <span>·</span>
      <a href="/licenses.txt" target="_blank" rel="noreferrer" className="hover:underline">
        라이선스
      </a>
    </p>
  );
}

/**
 * Sky on the left (on phones, across the top), the forms on the right. The card grows with the window
 * (up to 1440 x 900) and its type with it; the sky zooms in when it is drawn and drifts slowly after.
 */
export function LoginPage() {
  const [tab, setTab] = useState('login');
  const { data } = useMe();
  const { data: sky } = usePublicSky();
  usePageTitle('로그인');
  const loginTitle = data?.loginTitle || '내 스토리지,\n어디서든.';
  const pad = 'p-[clamp(20px,2.6vw,44px)]';
  return (
    <div className="login-fx relative isolate flex min-h-dvh items-center justify-center overflow-hidden bg-glass-strong md:p-[clamp(20px,4vw,72px)]">
      {/* Soft lights drifting behind the card. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 max-md:hidden">
        <span className="login-glow left-[-8%] top-[-12%] size-[42vw] bg-primary/50" />
        <span className="login-glow bottom-[-18%] right-[-6%] size-[38vw] bg-[#14b8a6]/30 [animation-delay:-8s] [animation-duration:28s]" />
        <span className="login-glow left-[35%] top-[40%] size-[26vw] bg-[#a855f7]/30 [animation-delay:-15s] [animation-duration:34s]" />
      </div>
      <div className="anim-page grid w-full overflow-hidden bg-background max-md:min-h-dvh max-md:grid-rows-[auto_1fr] md:h-[clamp(520px,calc(100dvh-2*clamp(20px,4vw,72px)),720px)] md:max-w-[1440px] md:grid-cols-[minmax(0,7fr)_minmax(380px,3fr)] md:rounded-[clamp(16px,1.4vw,26px)] md:border md:border-border md:shadow-float">
        {/* Left (phones: top): the sky, with the site's name and words over it. */}
        <SkyPanel className="force-dark relative text-white max-md:h-[clamp(240px,36dvh,340px)]">
          <div className={cn('flex h-full flex-col max-md:pb-10 max-md:pt-[max(env(safe-area-inset-top),20px)]', pad)}>
            <Logo
              name={data?.siteName}
              className={cn('anim-slide [&>span:first-child]:anim-float [&>span:first-child]:size-[clamp(38px,2.6vw,46px)] [&>span:first-child]:rounded-[clamp(12px,0.9vw,15px)] [&>span:last-child]:text-[clamp(17px,1.25vw,21px)]', SHADOW)}
            />
            <div className="mt-auto min-w-0">
              <div className="anim-rise" style={{ animationDelay: '220ms' }}>
                <SkyLine />
                <SkyCredit sky={sky} className="mt-1" />
              </div>
              {/* Set in 관리 → 설정; line breaks only on wide screens. */}
              <h1 aria-label={loginTitle.replace(/\n/g, ' ')} className={cn('mt-1.5 text-[clamp(26px,2.5vw,42px)] font-black leading-[1.12] tracking-[-0.02em] md:mt-2', SHADOW)}>
                <span aria-hidden="true" className="md:hidden">
                  <Letters text={loginTitle.replace(/\n/g, ' ')} start={300} />
                </span>
                <span aria-hidden="true" className="hidden md:block">
                  <Letters text={loginTitle} start={300} />
                </span>
              </h1>
              <p style={{ animationDelay: '380ms' }} className={cn('anim-rise mt-2 max-w-[min(520px,90%)] whitespace-pre-line text-[clamp(13.5px,0.95vw,15.5px)] font-medium leading-relaxed text-white/85 max-md:line-clamp-3 md:mt-3', SHADOW)}>
                {data?.loginNotice || '사진, 영상, 문서를 어디서든 보고 내려받으세요. 관리자가 승인한 사람만 들어올 수 있어요.'}
              </p>
            </div>
            <FooterLinks delay={480} className={cn('anim-fade mt-[clamp(20px,2.4vw,40px)] text-white/75 max-md:hidden', SHADOW)} />
          </div>
        </SkyPanel>

        {/* Right (phones: a sheet over the sky's bottom edge): log in / sign up. */}
        <section className={cn('relative z-10 flex flex-col bg-background max-md:anim-sheet max-md:-mt-6 max-md:rounded-t-[24px] max-md:pb-[max(env(safe-area-inset-bottom),24px)] md:min-h-0 md:overflow-y-auto md:py-[clamp(16px,2vw,30px)] md:[justify-content:safe_center] md:[scrollbar-width:thin]', pad, '[&_[role=tabpanel]]:h-full')}>
          {/* Big windows: the whole form a little larger, not just wider. */}
          <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col md:flex-none 2xl:[zoom:1.06]">
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="anim-fade mb-6" style={{ animationDelay: '150ms' }}>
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
                    className={cn(
                      'outline-none transition-[opacity,translate,filter] duration-500 ease-[var(--ease-out)] [grid-area:1/1] data-[state=inactive]:pointer-events-none data-[state=inactive]:invisible data-[state=inactive]:max-h-0 data-[state=inactive]:overflow-hidden data-[state=inactive]:opacity-0 data-[state=inactive]:blur-sm',
                      // The two forms slide past each other, the way the tabs sit.
                      value === 'login' ? 'data-[state=inactive]:-translate-x-10' : 'data-[state=inactive]:translate-x-10',
                    )}
                  >
                    {form}
                  </TabsContent>
                ))}
              </div>
            </Tabs>
            <FooterLinks className="mt-8 justify-center text-muted-foreground md:hidden" />
          </div>
        </section>
      </div>
    </div>
  );
}
