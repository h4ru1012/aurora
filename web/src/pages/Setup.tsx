import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, FolderPlus, Globe, KeyRound, PartyPopper, Plus, Sparkles, UserRound, UserPlus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Logo } from '@/components/FileIcon';
import { errorMessage } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Label } from '@/components/ui/input';
import { Spinner } from '@/components/ui/misc';
import { Switch } from '@/components/ui/switch';
import { api, type User } from '@/lib/api';
import { queryClient } from '@/lib/query';
import { cn } from '@/lib/utils';

interface SetupInfo {
  needed: boolean;
  filesRoot?: string;
  existing?: string[];
  suggested?: string[];
  siteName?: string;
}

const STEPS = [
  { title: '설치 코드', desc: '내 서버가 맞는지 확인', icon: <KeyRound /> },
  { title: '이름 정하기', desc: '사이트 이름', icon: <Sparkles /> },
  { title: '관리자 계정', desc: '모든 걸 관리할 계정', icon: <UserRound /> },
  { title: '폴더와 공개 설정', desc: '시작할 폴더, 가입, CDN', icon: <FolderPlus /> },
];

function Toggle({ icon, title, desc, checked, onChange, children }: { icon: ReactNode; title: string; desc: string; checked: boolean; onChange: (v: boolean) => void; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-white/[0.02] p-3.5">
      <label className="flex cursor-pointer items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-link [&_svg]:size-4">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block text-xs leading-snug text-muted-foreground">{desc}</span>
        </span>
        <Switch checked={checked} onCheckedChange={onChange} />
      </label>
      {children}
    </div>
  );
}

export function SetupPage() {
  const navigate = useNavigate();
  const { data: info, isLoading } = useQuery({ queryKey: ['setup'], queryFn: () => api.get<SetupInfo>('/api/setup') });
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string>();
  const [f, setF] = useState({
    code: '',
    siteName: '',
    username: '',
    name: '',
    password: '',
    confirm: '',
    folders: null as string[] | null,
    newFolder: '',
    signupOpen: true,
    cdnEnabled: true,
    cdnFolder: 'CDN',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }));

  const check = useMutation({ mutationFn: () => api.post('/api/setup/check', { code: f.code }) });
  const finish = useMutation({
    mutationFn: () =>
      api.post<{ user: User }>('/api/setup', {
        code: f.code,
        siteName: f.siteName.trim() || info?.siteName || 'Alpha',
        username: f.username,
        name: f.name,
        password: f.password,
        folders: folders,
        signupOpen: f.signupOpen,
        cdnEnabled: f.cdnEnabled,
        cdnFolder: f.cdnFolder,
      }),
    onSuccess: () => setStep(4),
  });

  if (isLoading) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner />
      </div>
    );
  }
  if (info && !info.needed && step < 4) return <Navigate to="/login" replace />;

  const existing = info?.existing ?? [];
  const suggestions = [...new Set([...(info?.suggested ?? []), ...(f.folders ?? []).filter((x) => !existing.includes(x))])].filter((x) => !existing.includes(x));
  const folders = f.folders ?? (existing.length ? [] : info?.suggested ?? []);

  const next = async () => {
    setError(undefined);
    try {
      if (step === 0) {
        if (!f.code.trim()) return setError('설치 코드를 넣어 주세요.');
        await check.mutateAsync();
      }
      if (step === 2) {
        if (!/^[A-Za-z0-9]{4,20}$/.test(f.username)) return setError('아이디는 영문과 숫자 4~20자로 만들어 주세요.');
        if (f.password.length < 8) return setError('비밀번호는 8자 이상이어야 해요.');
        if (f.password !== f.confirm) return setError('비밀번호가 서로 달라요.');
      }
      if (step === 3) {
        if (f.cdnEnabled && !f.cdnFolder.trim()) return setError('CDN 폴더 이름을 넣어 주세요.');
        await finish.mutateAsync();
        return;
      }
      setStep(step + 1);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const busy = check.isPending || finish.isPending;
  const done = step === 4;

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-8 sm:py-10">
      <div className="glass-strong grid w-full max-w-[460px] overflow-hidden rounded-3xl shadow-float md:max-w-[920px] md:grid-cols-[320px_1fr]">
        {/* Left: steps */}
        <aside className="relative overflow-hidden border-b border-border p-6 sm:p-8 md:border-b-0 md:border-r">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: 'radial-gradient(380px 300px at 0% 0%, rgba(124,108,255,0.3), transparent 70%), radial-gradient(300px 260px at 100% 100%, rgba(34,211,238,0.16), transparent 70%)' }}
          />
          <div className="relative">
            <Logo name={f.siteName.trim() || info?.siteName || 'Alpha'} />
            <h1 className="mt-6 text-2xl font-bold tracking-tight">처음 설정</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">몇 가지만 정하면 바로 쓸 수 있어요.</p>
            <ol className="mt-7 hidden gap-1 md:grid">
              {STEPS.map((s, i) => {
                const state = done || i < step ? 'done' : i === step ? 'now' : 'todo';
                return (
                  <li key={s.title} className={cn('flex items-center gap-3 rounded-xl px-2.5 py-2.5', state === 'now' && 'bg-selected shadow-[inset_0_0_0_1px_var(--selected-ring)]')}>
                    <span
                      className={cn(
                        'grid size-8 shrink-0 place-items-center rounded-full border text-xs font-bold [&_svg]:size-4',
                        state === 'done' && 'border-ok/40 bg-ok/15 text-ok-soft',
                        state === 'now' && 'border-primary bg-primary text-white',
                        state === 'todo' && 'border-border text-muted-foreground',
                      )}
                    >
                      {state === 'done' ? <Check /> : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className={cn('block text-sm font-semibold', state === 'todo' && 'text-muted-foreground')}>{s.title}</span>
                      <span className="block text-xs text-muted-foreground">{s.desc}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
            {!done && (
              <div className="mt-5 flex gap-1.5 md:hidden">
                {STEPS.map((_, i) => (
                  <span key={i} className={cn('h-1.5 flex-1 rounded-full', i <= step ? 'bg-primary' : 'bg-white/10')} />
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right: the current step */}
        <form
          className="flex min-h-[500px] flex-col p-6 sm:p-8 md:p-10"
          onSubmit={(e) => {
            e.preventDefault();
            void next();
          }}
        >
          {!done && (
            <div className="mb-6">
              <div className="text-xs font-semibold text-link">
                {step + 1} / {STEPS.length}
              </div>
              <h2 className="mt-1 text-xl font-bold tracking-tight">{STEPS[step].title}</h2>
            </div>
          )}

          <div key={step} className="anim-rise grid content-start gap-4">
            {step === 0 && (
              <>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  서버를 켜면 기록(로그)에 <b className="text-text-2">설치 코드</b>가 나와요. 서버 주인만 볼 수 있어서, 다른 사람이 먼저 관리자가 되는 걸 막아 줘요.
                </p>
                <div className="rounded-xl border border-border bg-black/25 px-4 py-3 font-mono text-xs leading-relaxed text-muted-foreground">
                  NAS: Container Manager → alpha → 로그
                  <br />
                  PC: 서버를 켠 터미널 창
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="setup-code">설치 코드</Label>
                  <Input
                    id="setup-code"
                    value={f.code}
                    onChange={(e) => set('code', e.target.value.toUpperCase())}
                    placeholder="ABC-123"
                    autoFocus
                    autoComplete="off"
                    className="text-center font-mono text-lg tracking-[0.3em] uppercase placeholder:tracking-[0.3em]"
                  />
                </div>
              </>
            )}

            {step === 1 && (
              <>
                <p className="text-sm text-muted-foreground">로고 옆과 브라우저 탭에 보이는 이름이에요. 나중에 관리 → 설정에서 바꿀 수 있어요.</p>
                <div className="grid gap-2">
                  <Label htmlFor="setup-site">사이트 이름</Label>
                  <Input id="setup-site" value={f.siteName} onChange={(e) => set('siteName', e.target.value)} placeholder={info?.siteName ?? 'Alpha'} maxLength={40} autoFocus />
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <p className="text-sm text-muted-foreground">이 계정으로 파일을 올리고, 회원을 승인하고, 설정을 바꿔요. 관리자는 나중에 더 만들 수 있어요.</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1.5">
                    <Label htmlFor="setup-id">아이디</Label>
                    <Input id="setup-id" value={f.username} onChange={(e) => set('username', e.target.value)} placeholder="영문 숫자 4~20자" autoComplete="username" autoCapitalize="none" className="h-11 text-[14px]" autoFocus />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="setup-name">이름</Label>
                    <Input id="setup-name" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="화면에 보일 이름" className="h-11 text-[14px]" />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="setup-pw">비밀번호</Label>
                    <Input id="setup-pw" type="password" value={f.password} onChange={(e) => set('password', e.target.value)} placeholder="8자 이상" autoComplete="new-password" className="h-11 text-[14px]" />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="setup-pw2">비밀번호 확인</Label>
                    <Input id="setup-pw2" type="password" value={f.confirm} onChange={(e) => set('confirm', e.target.value)} autoComplete="new-password" className="h-11 text-[14px]" />
                  </div>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div className="grid gap-2">
                  <Label>시작할 폴더</Label>
                  {!!existing.length && (
                    <p className="text-xs text-muted-foreground">
                      이미 있는 폴더: {existing.join(', ')}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {suggestions.map((name) => {
                      const on = folders.includes(name);
                      return (
                        <label
                          key={name}
                          className={cn('flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-hover', on && 'border-primary/50 bg-selected')}
                        >
                          <Checkbox checked={on} onCheckedChange={(c) => set('folders', c === true ? [...folders, name] : folders.filter((x) => x !== name))} />
                          {name}
                        </label>
                      );
                    })}
                    <span className="flex h-9 items-center gap-1 rounded-lg border border-dashed border-border pl-3 pr-1">
                      <input
                        value={f.newFolder}
                        onChange={(e) => set('newFolder', e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const n = f.newFolder.trim();
                            if (n && !folders.includes(n) && !existing.includes(n)) setF((o) => ({ ...o, folders: [...folders, n], newFolder: '' }));
                          }
                        }}
                        placeholder="새 폴더"
                        className="w-24 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                      />
                      <button
                        type="button"
                        className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
                        onClick={() => {
                          const n = f.newFolder.trim();
                          if (n && !folders.includes(n) && !existing.includes(n)) setF((o) => ({ ...o, folders: [...folders, n], newFolder: '' }));
                        }}
                      >
                        <Plus className="size-4" />
                        <span className="sr-only">폴더 추가</span>
                      </button>
                    </span>
                  </div>
                </div>
                <Toggle icon={<UserPlus />} title="누구나 가입 신청" desc={f.signupOpen ? '가입하면 내가 승인해야 들어와요.' : '초대 코드가 있는 사람만 가입해요.'} checked={f.signupOpen} onChange={(v) => set('signupOpen', v)} />
                <Toggle icon={<Globe />} title="CDN 공개 폴더" desc="이 폴더의 파일은 로그인 없이 링크로 열려요." checked={f.cdnEnabled} onChange={(v) => set('cdnEnabled', v)}>
                  {f.cdnEnabled && <Input value={f.cdnFolder} onChange={(e) => set('cdnFolder', e.target.value)} className="mt-3 h-10 text-sm" aria-label="CDN 폴더 이름" />}
                </Toggle>
              </>
            )}

            {done && (
              <div className="grid justify-items-center gap-4 py-10 text-center">
                <span className="grid size-16 place-items-center rounded-3xl bg-ok/15 text-ok-soft">
                  <PartyPopper className="size-8" />
                </span>
                <h2 className="text-2xl font-bold tracking-tight">준비 끝!</h2>
                <p className="max-w-[340px] text-sm leading-relaxed text-muted-foreground">
                  {f.name || f.username} 님이 관리자예요. 파일을 올리고, 회원을 초대해 보세요.
                </p>
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="mt-2"
                  onClick={async () => {
                    // Refresh "who am I" first, or the app still thinks setup is needed and sends us back here.
                    await queryClient.refetchQueries({ queryKey: ['me'], type: 'all' });
                    void queryClient.invalidateQueries();
                    navigate('/files', { replace: true });
                  }}
                >
                  시작하기 <ArrowRight />
                </Button>
              </div>
            )}
          </div>

          {!done && (
            <div className="mt-auto pt-8">
              {error && (
                <p role="alert" className="mb-3 flex items-center gap-2 text-[13px] text-danger-soft">
                  <X className="size-4" /> {error}
                </p>
              )}
              <div className="flex gap-2">
                {step > 0 && (
                  <Button type="button" variant="ghost" size="lg" onClick={() => (setError(undefined), setStep(step - 1))}>
                    <ArrowLeft /> 이전
                  </Button>
                )}
                <Button type="submit" variant="primary" size="lg" className="ml-auto min-w-[140px]" disabled={busy}>
                  {step === 3 ? (
                    <>
                      <Check /> 설정 끝내기
                    </>
                  ) : (
                    <>
                      다음 <ArrowRight />
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
