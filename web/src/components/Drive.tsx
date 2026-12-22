// 내 정보 → 드라이브 연결: the address and the 앱 비밀번호 for using the files as a network drive (WebDAV).
import { useMutation, useQuery } from '@tanstack/react-query';
import { Copy, HardDriveDownload, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Ago } from './Ago';
import { ConfirmDialog, copyText, errorMessage } from './dialogs';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Badge } from './ui/misc';
import { api } from '@/lib/api';
import { queryClient, useMe, useUser } from '@/lib/query';

interface AppPassword {
  id: number;
  name: string;
  lastUsedAt: number | null;
  lastIp: string | null;
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-tint/[0.03] py-1.5 pr-1.5 pl-3">
      <span className="w-20 shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 font-mono text-[13px] break-all select-all">{value}</span>
      <Button variant="ghost" size="icon-sm" onClick={() => void copyText(value, label)}>
        <Copy />
        <span className="sr-only">{label} 복사</span>
      </Button>
    </div>
  );
}

export function DriveSection() {
  const user = useUser();
  const on = !!useMe().data?.webdav;
  const { data } = useQuery({ queryKey: ['my-app-passwords'], queryFn: () => api.get<{ passwords: AppPassword[] }>('/api/me/app-passwords'), enabled: on });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [made, setMade] = useState<string | null>(null);
  const [del, setDel] = useState<AppPassword | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['my-app-passwords'] });
  const close = () => {
    setAdding(false);
    setName('');
    setPw('');
    setMade(null);
  };
  const add = useMutation({
    mutationFn: () => api.post<{ password: string }>('/api/me/app-passwords', { name, password: pw }),
    onSuccess: (r) => {
      setPw('');
      setMade(r.password);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!on) return null;
  const address = `${window.location.origin}/dav`;
  const list = data?.passwords ?? [];
  return (
    <section className="glass grid content-start gap-3 rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <HardDriveDownload className="size-[18px] text-link" /> 드라이브 연결
        </h2>
        {!!list.length && <Badge tone="ok">{list.length}개</Badge>}
      </div>
      <p className="text-sm text-text-2">윈도우 탐색기나 맥 Finder, WebDAV 를 쓰는 앱에서 내 파일을 드라이브처럼 써요. 로그인 비밀번호 대신 여기서 만든 앱 비밀번호를 넣어요.</p>
      <CopyRow label="주소" value={address} />
      <CopyRow label="아이디" value={user.username} />
      {!!list.length && (
        <ul className="divide-y divide-border/60">
          {list.map((k) => (
            <li key={k.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{k.name}</div>
                <div className="truncate text-xs text-muted-foreground">{k.lastUsedAt ? <><Ago ms={k.lastUsedAt} /> 씀{k.lastIp ? ` · ${k.lastIp}` : ''}</> : '아직 안 씀'}</div>
              </div>
              <Button variant="ghost" size="icon-sm" onClick={() => setDel(k)}>
                <X />
                <span className="sr-only">{k.name} 지우기</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant={list.length ? 'glass' : 'primary'} className="justify-self-start" onClick={() => setAdding(true)}>
        <Plus /> 앱 비밀번호 만들기
      </Button>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none">연결하는 방법</summary>
        <ul className="mt-2 grid gap-1.5 pl-4 [&>li]:list-disc">
          <li>윈도우: 탐색기 → 내 PC → 네트워크 드라이브 연결 → 폴더에 위 주소를 넣고 "다른 자격 증명을 사용하여 연결"을 켜요.</li>
          <li>맥: Finder → 이동 → 서버에 연결 → 위 주소를 넣어요.</li>
          <li>윈도우 탐색기는 처음 설정으로는 50MB 넘는 파일을 못 받아요. 큰 파일은 사이트에서 받아 주세요.</li>
          <li>지우면 휴지통으로 가요. 비밀번호를 바꾸면 앱 비밀번호도 모두 지워지니 다시 만들어 주세요.</li>
        </ul>
      </details>
      <Dialog open={adding} onOpenChange={(o) => (o ? setAdding(true) : close())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{made ? '앱 비밀번호를 만들었어요' : '앱 비밀번호 만들기'}</DialogTitle>
            <DialogDescription>{made ? '지금만 볼 수 있어요. 연결할 기기에 바로 넣어 주세요.' : '기기마다 하나씩 만들면, 잃어버렸을 때 그것만 지울 수 있어요.'}</DialogDescription>
          </DialogHeader>
          {made ? (
            <div className="grid gap-2">
              <CopyRow label="주소" value={address} />
              <CopyRow label="아이디" value={user.username} />
              <CopyRow label="앱 비밀번호" value={made} />
              <Button variant="primary" className="mt-1" onClick={close}>
                다 했어요
              </Button>
            </div>
          ) : (
            <form className="grid gap-3" onSubmit={(e) => (e.preventDefault(), add.mutate())}>
              <Input placeholder="어디에 쓸 건가요? (예: 집 컴퓨터)" aria-label="이름" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className="h-11" autoFocus />
              <Input type="password" autoComplete="current-password" placeholder="내 로그인 비밀번호" aria-label="내 비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} className="h-11" />
              <Button type="submit" variant="primary" disabled={!name.trim() || !pw || add.isPending}>
                만들기
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={`'${del?.name}' 앱 비밀번호를 지울까요?`}
        description="이것으로 연결한 드라이브는 바로 끊겨요."
        confirmLabel="지우기"
        danger
        onConfirm={async () => {
          await api.del(`/api/me/app-passwords/${del!.id}`);
          toast.success('앱 비밀번호를 지웠어요.');
          refresh();
        }}
      />
    </section>
  );
}
