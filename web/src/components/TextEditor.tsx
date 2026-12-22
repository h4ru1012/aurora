import { useMutation, useQuery } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from './dialogs';
import { Button } from './ui/button';
import { Spinner } from './ui/misc';
import { api } from '@/lib/api';
import { queryClient, refreshFiles } from '@/lib/query';

interface Loaded {
  text: string;
  encoding: string;
  version: string;
}

/** A text file, to change and save. `onDirty` hears whether there is something unsaved. */
export function TextEditor({ path, onDirty, onDone }: { path: string; onDirty: (d: boolean) => void; onDone: () => void }) {
  const { data, error } = useQuery({
    queryKey: ['edit-text', path],
    queryFn: () => api.get<Loaded>(`/api/fs/text?path=${encodeURIComponent(path)}`),
    // Never under the writer's hands.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ text: string; version: string } | null>(null);
  const was = saved ?? data;
  const value = text ?? data?.text ?? '';
  const dirty = !!was && value !== was.text;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [dirty]);
  const save = useMutation({
    mutationFn: async () => {
      const now = value;
      const r = await api.put<{ version: string }>('/api/fs/text', { path, text: now, version: was!.version });
      return { text: now, version: r.version };
    },
    onSuccess: (r) => {
      setSaved(r);
      toast.success('저장했어요.');
      void queryClient.invalidateQueries({ queryKey: ['text'] });
      refreshFiles();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (error) return <p className="text-sm text-muted-foreground">{errorMessage(error)}</p>;
  if (!data) return <Spinner />;
  return (
    <form
      className="flex h-full w-full max-w-4xl flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) save.mutate();
      }}
    >
      <textarea
        value={value}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            if (dirty && !save.isPending) save.mutate();
          }
        }}
        aria-label="내용"
        spellCheck={false}
        autoFocus
        className="glass-strong min-h-0 w-full flex-1 resize-none rounded-2xl p-5 font-mono text-[13px] leading-relaxed text-text-2 outline-none focus-visible:border-primary/60"
      />
      <div className="flex items-center gap-2">
        <span className="flex-1 text-xs text-muted-foreground">{data.encoding === 'euc-kr' && !saved ? '옛 한글 형식(EUC-KR)이에요. 저장하면 요즘 형식(UTF-8)으로 바뀌어요.' : dirty ? '저장하지 않은 글이 있어요.' : ''}</span>
        <Button variant="ghost" onClick={onDone}>
          닫기
        </Button>
        <Button type="submit" variant="primary" disabled={!dirty || save.isPending}>
          <Save /> 저장
        </Button>
      </div>
    </form>
  );
}
