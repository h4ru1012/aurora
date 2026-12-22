import { Inbox } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MoveDialog } from '@/components/dialogs';
import { FileIcon } from '@/components/FileIcon';
import { addUploads } from '@/components/SameNames';
import { Button } from '@/components/ui/button';
import { EmptyState, Spinner } from '@/components/ui/misc';
import { clearIncoming, readIncoming } from '@/lib/incoming';
import { kindFromName } from '@/lib/kind';
import { usePageTitle, useUser } from '@/lib/query';
import { formatBytes, hrefOf } from '@/lib/utils';

/** Files shared from another app on the phone: where should they go? */
export function IncomingPage() {
  usePageTitle('받은 파일 올리기');
  const user = useUser();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [files, setFiles] = useState<File[] | null>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    void readIncoming().then((r) => {
      const list = [...(r?.files ?? [])];
      // Words or a link without a file: kept as a note.
      if (r && !list.length && r.text) list.push(new File([r.text], `공유한 글 ${new Date().toLocaleDateString('sv')}.txt`, { type: 'text/plain' }));
      setFiles(list);
      if (list.length) setPicking(true);
    });
  }, []);
  const size = (files ?? []).reduce((n, f) => n + f.size, 0);
  return (
    <div className="mx-auto w-full max-w-[720px] px-4 py-6 sm:px-6">
      <h1 className="mb-4 text-[22px] font-bold tracking-tight">받은 파일 올리기</h1>
      {!files ? (
        <Spinner />
      ) : !files.length ? (
        <EmptyState icon={<Inbox />} title={params.get('failed') ? '파일을 받지 못했어요.' : '올릴 파일이 없어요.'}>
          다른 앱의 공유 메뉴에서 이 사이트를 고르면 여기로 와요. 파일이 아주 크면 업로드 버튼을 써 주세요.
        </EmptyState>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            {files.length}개 · {formatBytes(size)}
          </p>
          <ul className="mb-4 divide-y divide-border/60 rounded-xl border border-border">
            {files.slice(0, 50).map((f, i) => (
              <li key={i} className="flex items-center gap-3 px-3 py-2">
                <FileIcon kind={kindFromName(f.name)} name={f.name} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm">{f.name}</span>
                <span className="tabular text-xs text-muted-foreground">{formatBytes(f.size)}</span>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button variant="primary" size="lg" onClick={() => setPicking(true)}>
              올릴 폴더 고르기
            </Button>
            <Button variant="ghost" size="lg" onClick={() => void clearIncoming().then(() => navigate('/files'))}>
              그만두기
            </Button>
          </div>
        </>
      )}
      <MoveDialog
        open={picking}
        onOpenChange={setPicking}
        paths={[]}
        start={user.container ?? ''}
        onMoved={() => {}}
        onPick={(dir) => {
          void addUploads((files ?? []).map((file) => ({ file })), dir);
          void clearIncoming();
          navigate(hrefOf(dir), { replace: true });
        }}
      />
    </div>
  );
}
