import { MessageCircle } from 'lucide-react';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Badge } from './ui/misc';
import { api, type User } from '@/lib/api';
import { queryClient, usePageTitle, useUser } from '@/lib/query';

/** Where the server sends the member after Discord (?discord=…), in plain words. */
const RESULT: Record<string, string> = {
  linked: '디스코드 계정을 연결했어요.',
  cancelled: '디스코드에서 취소했어요. 다시 눌러 연결해 주세요.',
  expired: '연결 시간이 지났어요. 다시 눌러 주세요.',
  taken: '그 디스코드 계정은 이미 다른 회원이 연결했어요. 내 디스코드 계정으로 로그인해 주세요.',
  failed: '디스코드와 연결하지 못했어요. 잠시 후 다시 해 주세요.',
};

/** Leaves the page through the server, which sends the browser on to Discord's login page. */
const goLink = () => {
  window.location.href = '/api/me/discord/start';
};

const accountName = (d: NonNullable<User['discord']>) => (d.displayName ? `${d.displayName} (@${d.username})` : `@${d.username}`);

/** Members who must link Discord see this instead of the app. */
export function DiscordGate({ user }: { user: User }) {
  usePageTitle('디스코드 연결');
  const [params] = useSearchParams();
  const result = params.get('discord');
  const problem = result && result !== 'linked' ? RESULT[result] : null;
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="grid w-full max-w-[440px] gap-5 rounded-2xl border border-border bg-background p-6 text-center shadow-float sm:p-8">
        <div className="grid justify-items-center gap-3">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary/15 text-link">
            <MessageCircle className="size-6" />
          </span>
          <div className="text-lg font-bold">디스코드 계정을 연결해 주세요</div>
          <p className="text-sm text-muted-foreground">
            {user.name} 님, 무슨 일이 생겼을 때 관리자가 연락할 수 있도록 디스코드 계정을 연결해야 이용할 수 있어요. 버튼을 누르면 디스코드 로그인 화면으로 가요.
          </p>
          <p className="text-xs text-muted-foreground">디스코드에서 받는 건 아이디와 이름뿐이에요. 메시지나 서버 목록은 보지 않아요.</p>
        </div>
        {problem && <p className="text-[13px] text-danger-soft">{problem}</p>}
        <Button variant="primary" size="lg" onClick={goLink}>
          디스코드로 연결하기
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
      </div>
    </div>
  );
}

/** 내 정보: the linked account, and a way to link another one. */
export function DiscordRow() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const result = params.get('discord');
  useEffect(() => {
    if (!result) return;
    const text = RESULT[result];
    if (text) (result === 'linked' ? toast.success : toast.error)(text);
    params.delete('discord');
    setParams(params, { replace: true });
  }, [result, params, setParams]);
  if (!user.discordOn && !user.discord) return null;
  return (
    <div className="grid gap-2">
      <span className="text-[13px] font-medium text-text-2">디스코드</span>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={user.discord ? 'text-text-2' : 'text-muted-foreground'}>{user.discord ? accountName(user.discord) : '연결 안 함'}</span>
        {user.discord && <Badge tone="ok">연결됨</Badge>}
        {user.discordOn && (
          <Button variant="ghost" size="sm" onClick={goLink}>
            {user.discord ? '다른 계정으로 바꾸기' : '연결하기'}
          </Button>
        )}
      </div>
    </div>
  );
}

export { accountName as discordName };

/** Coming back to the login screen from Discord while signing up (?signup-discord=…). */
export const SIGNUP_RESULT: Record<string, string> = {
  linked: '디스코드까지 연결해서 가입 신청을 마쳤어요. 관리자가 승인하면 로그인할 수 있어요.',
  cancelled: '디스코드에서 취소했어요. 아이디와 비밀번호로 로그인하면 이어서 연결할 수 있어요.',
  expired: '연결 시간이 지났어요. 아이디와 비밀번호로 로그인하면 이어서 연결할 수 있어요.',
  taken: '그 디스코드 계정은 이미 다른 회원이 연결했어요. 로그인해서 내 디스코드 계정으로 다시 연결해 주세요.',
  failed: '디스코드와 연결하지 못했어요. 잠시 후 로그인해서 다시 연결해 주세요.',
};

/** The last step of signing up: link Discord (the application reaches the admin only after this). */
export function SignupDiscordStep({ pass, onBack }: { pass: string; onBack?: () => void }) {
  return (
    <div className="grid h-full content-center justify-items-center gap-4 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-primary/15 text-link">
        <MessageCircle className="size-6" />
      </span>
      <div className="text-lg font-bold">디스코드 계정을 연결해 주세요</div>
      <p className="max-w-[320px] text-sm leading-relaxed text-muted-foreground">
        마지막 단계예요. 무슨 일이 생겼을 때 관리자가 연락할 수 있도록 디스코드 계정을 연결해야 가입 신청이 끝나요. 버튼을 누르면 디스코드 로그인 화면으로 가요.
      </p>
      <p className="max-w-[320px] text-xs text-muted-foreground">디스코드에서 받는 건 아이디와 이름뿐이에요. 메시지나 서버 목록은 보지 않아요.</p>
      <Button
        variant="primary"
        size="lg"
        className="w-full"
        onClick={() => {
          window.location.href = `/api/auth/signup/discord?pass=${encodeURIComponent(pass)}`;
        }}
      >
        디스코드로 연결하기
      </Button>
      {onBack && (
        <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={onBack}>
          돌아가기
        </button>
      )}
    </div>
  );
}
