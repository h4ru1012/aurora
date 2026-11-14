import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Eye, EyeOff, ShieldCheck, Ticket } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Logo } from '@/components/FileIcon';
import { errorMessage } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Label } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, type User } from '@/lib/api';
import { queryClient, useMe, type MeResponse } from '@/lib/query';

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

function LoginForm() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const login = useMutation({
    mutationFn: () => api.post<{ user: User }>('/api/auth/login', { username, password, remember }),
    onSuccess: ({ user }) => {
      queryClient.setQueryData<MeResponse>(['me'], (old) => ({ siteName: old?.siteName ?? 'Alpha', user }));
      const next = params.get('next');
      navigate(next && next.startsWith('/') && !next.startsWith('//') ? next : '/files', { replace: true });
    },
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        login.mutate();
      }}
    >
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
    </form>
  );
}

function SignupForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ username: '', name: '', password: '', confirm: '', inviteCode: '' });
  const [localError, setLocalError] = useState<string>();
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const signup = useMutation({
    mutationFn: () => api.post<{ user: User | null; pending: boolean }>('/api/auth/signup', f),
    onSuccess: (r) => {
      if (r.user) {
        queryClient.setQueryData<MeResponse>(['me'], (old) => ({ siteName: old?.siteName ?? 'Alpha', user: r.user }));
        navigate('/files', { replace: true });
      } else setPending(true);
    },
  });

  if (pending) {
    return (
      <div className="grid justify-items-center gap-4 py-6 text-center">
        <CheckCircle2 className="size-12 text-ok" />
        <div className="text-lg font-bold">가입 신청을 보냈어요</div>
        <p className="max-w-[300px] text-sm leading-relaxed text-muted-foreground">관리자가 승인하면 알림 없이 바로 로그인돼요. 조금 뒤에 다시 들어와 주세요.</p>
        <Button variant="glass" onClick={onDone}>
          로그인 화면으로
        </Button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setLocalError(undefined);
        if (!/^[A-Za-z0-9]{4,20}$/.test(f.username)) return setLocalError('아이디는 영문과 숫자 4~20자로 만들어 주세요.');
        if (f.password.length < 8) return setLocalError('비밀번호는 8자 이상이어야 해요.');
        if (f.password !== f.confirm) return setLocalError('비밀번호가 서로 달라요.');
        signup.mutate();
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="su-id">아이디</Label>
        <Input id="su-id" placeholder="영문 숫자 4~20자" autoComplete="username" autoCapitalize="none" value={f.username} onChange={set('username')} required />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="su-name">이름</Label>
        <Input id="su-name" placeholder="관리자가 알아볼 수 있는 이름" autoComplete="name" value={f.name} onChange={set('name')} required />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="su-pw">비밀번호</Label>
          <PasswordInput id="su-pw" placeholder="8자 이상" autoComplete="new-password" value={f.password} onChange={set('password')} required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="su-pw2">비밀번호 확인</Label>
          <PasswordInput id="su-pw2" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required />
        </div>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="su-invite" className="flex items-center gap-1.5">
          <Ticket className="size-3.5" /> 초대 코드 <span className="text-muted-foreground">(선택)</span>
        </Label>
        <Input id="su-invite" placeholder="있으면 승인 없이 바로 들어가요" autoCapitalize="characters" value={f.inviteCode} onChange={set('inviteCode')} className="border-dashed font-mono uppercase tracking-wider placeholder:font-sans placeholder:normal-case placeholder:tracking-normal" />
      </div>
      <ErrorText>{localError ?? (signup.error ? errorMessage(signup.error) : undefined)}</ErrorText>
      <Button type="submit" variant="primary" size="lg" disabled={signup.isPending}>
        가입 신청
      </Button>
      <p className="text-center text-xs text-muted-foreground">관리자가 승인하면 알림 없이 바로 로그인돼요.</p>
    </form>
  );
}

export function LoginPage() {
  const [tab, setTab] = useState('login');
  const { data } = useMe();
  const host = window.location.host;
  const secure = window.location.protocol === 'https:';
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-8 sm:py-10">
      <div className="glass-strong grid w-full max-w-[420px] overflow-hidden rounded-3xl shadow-float md:max-w-[920px] md:grid-cols-[1fr_440px]">
        {/* Left: title (like DSM) */}
        <section className="relative flex flex-col gap-6 overflow-hidden border-b border-border p-6 sm:p-8 md:min-h-[600px] md:border-b-0 md:border-r md:p-10">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-90"
            style={{
              background:
                'radial-gradient(420px 320px at 0% 0%, rgba(124,108,255,0.32), transparent 70%), radial-gradient(380px 300px at 100% 100%, rgba(34,211,238,0.18), transparent 70%)',
            }}
          />
          <Logo name={data?.siteName} className="relative [&>span:first-child]:size-11 [&>span:first-child]:rounded-[13px] [&>span:last-child]:text-xl" />
          <div className="relative md:mt-auto">
            <h1 className="text-[26px] font-bold leading-tight tracking-tight md:text-[40px]">
              내 NAS,
              <br className="hidden md:block" /> 어디서든.
            </h1>
            <p className="mt-3 hidden max-w-[320px] text-[15px] leading-relaxed text-muted-foreground md:block">
              사진, 영상, 문서를 어디서든 보고 내려받으세요. 관리자가 승인한 사람만 들어올 수 있어요.
            </p>
          </div>
          <p className="relative hidden items-center gap-1.5 text-xs text-muted-foreground md:flex">
            {secure && <ShieldCheck className="size-3.5 text-ok" />}
            {host}
            {secure && ' · 안전하게 연결됨'}
          </p>
        </section>

        {/* Right: login / sign up */}
        <section className="p-6 sm:p-8 md:flex md:flex-col md:justify-center md:p-10">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="mb-6">
              <TabsTrigger value="login">로그인</TabsTrigger>
              <TabsTrigger value="signup">회원가입</TabsTrigger>
            </TabsList>
            <TabsContent value="login" className="outline-none">
              <LoginForm />
            </TabsContent>
            <TabsContent value="signup" className="outline-none">
              <SignupForm onDone={() => setTab('login')} />
            </TabsContent>
          </Tabs>
        </section>
      </div>
      <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground md:hidden">
        {secure && <ShieldCheck className="size-3.5 text-ok" />}
        {host}
        {secure && ' · 안전하게 연결됨'}
      </p>
    </div>
  );
}
