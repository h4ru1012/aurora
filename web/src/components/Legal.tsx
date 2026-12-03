import { useMutation, useQuery } from '@tanstack/react-query';
import { FileText, LogOut, ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { errorMessage } from './dialogs';
import { Logo } from './FileIcon';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Spinner } from './ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { api, type User } from '@/lib/api';
import { queryClient, usePageTitle, type MeResponse } from '@/lib/query';
import { cn } from '@/lib/utils';

export interface LegalDocs {
  terms: string;
  privacy: string;
  version: number;
  required: boolean;
  siteName: string;
}

export const useLegal = () => useQuery({ queryKey: ['legal'], queryFn: () => api.get<LegalDocs>('/api/legal'), staleTime: 60_000 });

/** "# " heading, "## " subheading, "- " list item, blank line = new paragraph. */
export function LegalText({ text, className }: { text: string; className?: string }) {
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) {
      out.push(
        <ul key={`l${out.length}`} className="ml-5 list-disc space-y-1">
          {list.map((li, i) => (
            <li key={i}>{li}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (line.startsWith('- ')) {
      list.push(line.slice(2));
      continue;
    }
    flush();
    if (!line.trim()) continue;
    if (line.startsWith('## ')) out.push(<h3 key={out.length} className="pt-3 text-[15px] font-semibold text-foreground">{line.slice(3)}</h3>);
    else if (line.startsWith('# ')) out.push(<h2 key={out.length} className="text-xl font-bold tracking-tight text-foreground">{line.slice(2)}</h2>);
    else out.push(<p key={out.length}>{line}</p>);
  }
  flush();
  return <div className={cn('grid gap-2 text-sm leading-relaxed text-text-2', className)}>{out}</div>;
}

/** Public /terms and /privacy pages. */
export function LegalPage({ which }: { which: 'terms' | 'privacy' }) {
  const { data } = useLegal();
  usePageTitle(which === 'terms' ? '이용약관' : '개인정보 처리방침');
  return (
    <div className="min-h-dvh">
      <header className="flex h-16 items-center gap-4 px-4 sm:px-6">
        <Link to="/login">
          <Logo name={data?.siteName ?? 'Aurora'} />
        </Link>
        <nav className="ml-auto flex gap-1 text-sm">
          <Link to="/terms" className={cn('rounded-lg px-3 py-1.5 text-muted-foreground hover:bg-hover hover:text-foreground', which === 'terms' && 'bg-hover text-foreground')}>
            이용약관
          </Link>
          <Link to="/privacy" className={cn('rounded-lg px-3 py-1.5 text-muted-foreground hover:bg-hover hover:text-foreground', which === 'privacy' && 'bg-hover text-foreground')}>
            개인정보 처리방침
          </Link>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-[760px] px-4 pb-16 pt-2 sm:px-6">
        <article className="rounded-xl border border-border p-6 sm:p-8">{data ? <LegalText text={which === 'terms' ? data.terms : data.privacy} /> : <Spinner />}</article>
      </main>
    </div>
  );
}

/** Shown instead of the app until a member agrees to the current terms. */
export function ConsentGate({ user }: { user: User }) {
  const { data } = useLegal();
  const [agree, setAgree] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const navigate = useNavigate();
  usePageTitle('약관 동의');
  const consent = useMutation({
    mutationFn: () => api.post<{ user: User }>('/api/me/consent', { version: data!.version }),
    onSuccess: (r) => {
      queryClient.setQueryData<MeResponse>(['me'], (old) => (old ? { ...old, user: r.user } : old));
      void queryClient.invalidateQueries();
    },
  });
  const logout = async () => {
    await api.post('/api/auth/logout').catch(() => {});
    queryClient.clear();
    navigate('/login');
  };
  const again = user.termsVersion !== null && user.termsVersion !== undefined;
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-8">
      <div className="grid w-full max-w-[720px] gap-5 rounded-2xl border border-border bg-background p-6 shadow-float sm:p-8">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-primary/15 text-link">
            <ShieldCheck className="size-5" />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight">{again ? '약관이 바뀌었어요' : '이용약관에 동의해 주세요'}</h1>
            <p className="text-sm text-muted-foreground">{user.name} 님, 계속 쓰려면 아래 내용을 읽고 동의해 주세요.</p>
          </div>
        </div>
        {!data ? (
          <Spinner />
        ) : (
          <Tabs defaultValue="terms">
            <TabsList className="mb-3">
              <TabsTrigger value="terms">
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="size-4" /> 이용약관
                </span>
              </TabsTrigger>
              <TabsTrigger value="privacy">개인정보 처리방침</TabsTrigger>
            </TabsList>
            {(['terms', 'privacy'] as const).map((k) => (
              <TabsContent key={k} value={k} className="outline-none">
                <div className="max-h-[48dvh] overflow-y-auto rounded-xl border border-border bg-black/20 p-4 sm:p-5">
                  <LegalText text={data[k]} />
                </div>
              </TabsContent>
            ))}
          </Tabs>
        )}
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border px-4 py-3 text-sm">
          <Checkbox checked={agree} onCheckedChange={(c) => setAgree(c === true)} />
          이용약관과 개인정보 처리방침을 읽었고 동의해요.
        </label>
        {consent.error && <p className="text-[13px] text-danger-soft">{errorMessage(consent.error)}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={() => void logout()}>
            <LogOut /> 로그아웃
          </Button>
          <Button variant="danger-ghost" onClick={() => setWithdrawing(true)}>
            동의하지 않고 탈퇴
          </Button>
          <Button variant="primary" size="lg" className="ml-auto" disabled={!agree || !data || consent.isPending} onClick={() => consent.mutate()}>
            동의하고 계속하기
          </Button>
        </div>
      </div>
      <WithdrawDialog open={withdrawing} onOpenChange={setWithdrawing} />
    </div>
  );
}

/** 회원 탈퇴: password once more, then the account is gone. */
export function WithdrawDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [pw, setPw] = useState('');
  const navigate = useNavigate();
  const go = useMutation({
    mutationFn: () => api.post('/api/me/withdraw', { password: pw }),
    onSuccess: () => {
      queryClient.clear();
      navigate('/login', { replace: true });
    },
  });
  return (
    <Dialog open={open} onOpenChange={(o) => (onOpenChange(o), setPw(''))}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>정말 탈퇴할까요?</DialogTitle>
          <DialogDescription>
            계정과 설정, 그룹, 로그인된 기기, 내가 만든 공유 링크가 바로 지워지고 되돌릴 수 없어요. 이 아이디로는 다시 가입할 수 없어요. 내가 올린 파일은 NAS 에 그대로 남으니, 지우고 싶은 파일은 먼저 지워 주세요. 확인을 위해 비밀번호를 넣어 주세요.
          </DialogDescription>
        </DialogHeader>
        <Input type="password" placeholder="비밀번호" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className="h-11" />
        {go.error && <p className="text-[13px] text-danger-soft">{errorMessage(go.error)}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button variant="danger" disabled={!pw || go.isPending} onClick={() => go.mutate()}>
            탈퇴하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
