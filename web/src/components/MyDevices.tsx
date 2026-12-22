// 내 정보: passkeys, and the devices I am logged in on.
import { startRegistration } from '@simplewebauthn/browser';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Fingerprint, Laptop, LogOut, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Ago } from './Ago';
import { ConfirmDialog, errorMessage } from './dialogs';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Badge } from './ui/misc';
import { Switch } from './ui/switch';
import { api, type User } from '@/lib/api';
import { queryClient, useMe, useUser, type MeResponse } from '@/lib/query';
import { countryName, describeUA, isLanIp } from '@/lib/ua';
import { formatDate } from '@/lib/utils';

interface MySession {
  id: string;
  createdAt: number;
  lastSeenAt: number;
  ip: string | null;
  country: string | null;
  ua: string | null;
  current: boolean;
}

export function MyDevicesSection() {
  const user = useUser();
  const canMail = !!useMe().data?.canRecover;
  const { data } = useQuery({ queryKey: ['my-sessions'], queryFn: () => api.get<{ sessions: MySession[] }>('/api/me/sessions') });
  const [all, setAll] = useState(false);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['my-sessions'] });
  const out = useMutation({
    mutationFn: (id: string) => api.del(`/api/me/sessions/${id}`),
    onSuccess: () => (toast.success('그 기기를 로그아웃시켰어요.'), refresh()),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const mail = useMutation({
    mutationFn: (on: boolean) => api.post<{ user: User }>('/api/me/login-mail', { on }),
    onSuccess: (r) => queryClient.setQueryData<MeResponse>(['me'], (old) => (old ? { ...old, user: r.user } : old)),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const list = data?.sessions ?? [];
  return (
    <section className="glass grid content-start gap-3 rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Laptop className="size-[18px] text-link" /> 로그인된 기기
        </h2>
        {list.length > 1 && (
          <Button variant="danger-ghost" size="sm" onClick={() => setAll(true)}>
            <LogOut /> 이 기기만 남기기
          </Button>
        )}
      </div>
      <ul className="divide-y divide-border/60">
        {list.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-medium">
                <span className="truncate">{describeUA(s.ua)}</span>
                {s.current && <Badge tone="ok">지금 이 기기</Badge>}
              </div>
              <div className="tabular truncate text-xs text-muted-foreground">
                <Ago ms={s.lastSeenAt} /> · {s.ip ?? 'IP 모름'}
                {isLanIp(s.ip) ? ' (LAN)' : s.country ? ` (${countryName(s.country)})` : ''} · {formatDate(s.createdAt)} 로그인
              </div>
            </div>
            {!s.current && (
              <Button variant="ghost" size="sm" disabled={out.isPending} onClick={() => out.mutate(s.id)}>
                로그아웃
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">모르는 기기가 있으면 로그아웃시키고 비밀번호를 바꿔 주세요.</p>
      {canMail && user.emailVerified && (
        <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-border pt-3 text-sm text-text-2">
          처음 보는 기기에서 로그인하면 메일로 알려 주기
          <Switch checked={user.loginMail !== false} onCheckedChange={(v) => mail.mutate(v)} />
        </label>
      )}
      <ConfirmDialog
        open={all}
        onOpenChange={setAll}
        title="이 기기만 남기고 모두 로그아웃할까요?"
        description="다른 기기에서는 다시 로그인해야 해요."
        confirmLabel="모두 로그아웃"
        danger
        onConfirm={async () => {
          await api.post('/api/me/sessions/revoke-others');
          toast.success('다른 기기를 모두 로그아웃시켰어요.');
          refresh();
        }}
      />
    </section>
  );
}

interface Passkey {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** Passkeys work only at the site's own address, in a browser that knows them. */
export const passkeysHere = (host: string | null | undefined) => !!host && window.location.hostname === host && window.isSecureContext && 'PublicKeyCredential' in window;

export function PasskeySection() {
  const host = useMe().data?.passkeyHost;
  const here = passkeysHere(host);
  const { data } = useQuery({ queryKey: ['my-passkeys'], queryFn: () => api.get<{ passkeys: Passkey[] }>('/api/me/passkeys') });
  const [adding, setAdding] = useState(false);
  const [pw, setPw] = useState('');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['my-passkeys'] });
  const add = useMutation({
    mutationFn: async () => {
      const optionsJSON = await api.post<Parameters<typeof startRegistration>[0]['optionsJSON']>('/api/me/passkeys/start', { password: pw });
      let response;
      try {
        response = await startRegistration({ optionsJSON });
      } catch (err) {
        // Closed by the person, or this device has one already.
        if (err instanceof Error && err.name === 'InvalidStateError') throw new Error('이 기기에는 이미 패스키가 있어요.');
        throw new Error('패스키를 만들지 않았어요.');
      }
      await api.post('/api/me/passkeys/finish', { response, name: describeUA(navigator.userAgent) });
    },
    onSuccess: () => {
      toast.success('패스키를 만들었어요. 다음부터 비밀번호 없이 로그인할 수 있어요.');
      setAdding(false);
      setPw('');
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/api/me/passkeys/${encodeURIComponent(id)}`),
    onSuccess: () => (toast.success('패스키를 지웠어요.'), refresh()),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const list = data?.passkeys ?? [];
  if (!host && !list.length) return null;
  return (
    <section className="glass grid content-start gap-3 rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Fingerprint className="size-[18px] text-link" /> 패스키
        </h2>
        {!!list.length && <Badge tone="ok">{list.length}개</Badge>}
      </div>
      <p className="text-sm text-text-2">비밀번호 대신 지문, 얼굴, 화면 잠금으로 로그인해요. 비밀번호를 새로 정해도 패스키는 그대로 남으니, 잃어버린 기기의 것은 지워 주세요.</p>
      {!!list.length && (
        <ul className="divide-y divide-border/60">
          {list.map((k) => (
            <li key={k.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{k.name}</div>
                <div className="text-xs text-muted-foreground">
                  {formatDate(k.createdAt)}에 만듦 · {k.lastUsedAt ? <><Ago ms={k.lastUsedAt} /> 씀</> : '아직 안 씀'}
                </div>
              </div>
              <Button variant="ghost" size="icon-sm" disabled={del.isPending} onClick={() => del.mutate(k.id)}>
                <X />
                <span className="sr-only">패스키 지우기</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {here ? (
        <Button variant={list.length ? 'glass' : 'primary'} className="justify-self-start" onClick={() => setAdding(true)}>
          <Plus /> 이 기기에 패스키 만들기
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">패스키는 {host} 주소로 들어왔을 때 만들 수 있어요.</p>
      )}
      <Dialog open={adding} onOpenChange={(o) => (setAdding(o), setPw(''))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>패스키 만들기</DialogTitle>
            <DialogDescription>본인인지 확인하려고 비밀번호를 한 번 물어요. 그다음 기기가 지문이나 얼굴, 화면 잠금을 물어봐요.</DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={(e) => (e.preventDefault(), add.mutate())}>
            <Input type="password" autoComplete="current-password" placeholder="내 비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} className="h-11" autoFocus />
            <Button type="submit" variant="primary" disabled={!pw || add.isPending}>
              계속
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
