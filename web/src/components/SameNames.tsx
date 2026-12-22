// Before uploading: are there files of the same names already? Then ask once for all of them.
import { useSyncExternalStore } from 'react';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { api } from '@/lib/api';
import { uploads } from '@/lib/upload';

type Files = { file: File; sub?: string[] }[];
interface Ask {
  files: Files;
  dir: string;
  same: Map<number, boolean>;
}
let ask: Ask | null = null;
const waiting: Ask[] = [];
const subs = new Set<() => void>();
const set = (a: Ask | null) => {
  ask = a;
  for (const f of subs) f();
};

/** Uploads these files into dir, asking first what to do with names that are taken. */
export async function addUploads(files: Files, dir: string): Promise<void> {
  if (!files.length) return;
  let same: { index: number; replace: boolean }[] = [];
  try {
    same = (await api.post<{ same: typeof same }>('/api/uploads/check', { dir, files: files.map((f) => ({ name: f.file.name, sub: f.sub ?? [] })) })).same;
  } catch {
    // Can't tell: they are kept side by side, as "name (1)".
  }
  if (!same.length) return uploads.add(files, dir);
  const a = { files, dir, same: new Map(same.map((x) => [x.index, x.replace])) };
  if (ask) waiting.push(a);
  else set(a);
}

export function SameNamesDialog() {
  const a = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => ask,
  );
  const names = a ? [...a.same.keys()].map((i) => a.files[i].file.name) : [];
  const may = a ? [...a.same.values()].filter(Boolean).length : 0;
  const choose = (how: 'replace' | 'both' | 'skip' | null) => {
    if (a && how) {
      const list = a.files.map((f, i) => ({ ...f, replace: how === 'replace' && a.same.get(i) === true })).filter((_, i) => how !== 'skip' || !a.same.has(i));
      if (list.length) uploads.add(list, a.dir);
    }
    set(waiting.shift() ?? null);
  };
  return (
    <Dialog open={!!a} onOpenChange={(o) => !o && choose(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>같은 이름의 파일이 {names.length}개 있어요</DialogTitle>
          <DialogDescription className="break-all">
            {names.slice(0, 3).join(', ')}
            {names.length > 3 ? ` 외 ${names.length - 3}개` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Button variant="primary" size="lg" onClick={() => choose('both')}>
            둘 다 두기 (새것은 이름 뒤에 숫자)
          </Button>
          {may > 0 && (
            <Button variant="glass" size="lg" onClick={() => choose('replace')}>
              덮어쓰기 (전의 것은 휴지통에)
            </Button>
          )}
          <Button variant="glass" size="lg" onClick={() => choose('skip')}>
            같은 이름은 건너뛰기
          </Button>
          {may > 0 && may < names.length && <p className="text-xs text-muted-foreground">{names.length - may}개는 다른 사람이 올린 파일이라 덮어쓰지 않고 둘 다 둬요.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
