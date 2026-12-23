// Moving things by dragging them inside the site: onto a folder, a step of the path trail, or 컨테이너 in the side menu.
// (Dragging files in from the computer is uploading; that lives in pages/Files.tsx.)
import { useState, type DragEvent } from 'react';
import { toast } from 'sonner';
import { ApiError, eachPath } from './api';
import { capsAt } from './perms';
import { useUser } from './query';
import { parentOf } from './utils';

/** What is being dragged right now (paths), or null. The browser hides drag data until the drop, so we keep it here. */
let dragged: string[] | null = null;

export const draggedPaths = () => dragged;

export function beginDrag(e: DragEvent, paths: string[]): void {
  dragged = paths;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('application/x-aurora-move', String(paths.length));
}

export function endDrag(): void {
  dragged = null;
}

/** Props that make an element a place to drop onto; `over` is the path being hovered. */
export function useMoveDrop(onMoved?: () => void) {
  const user = useUser();
  const [over, setOver] = useState<string | null>(null);
  // Not onto itself, not into its own inside, not where it already is, and only where this person may put things.
  const ok = (to: string) => !!dragged && capsAt(user, to).move && !dragged.some((p) => to === p || to.startsWith(p + '/') || parentOf(p) === to);
  const props = (to: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!ok(to)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      setOver(to);
    },
    onDragLeave: () => setOver((o) => (o === to ? null : o)),
    onDrop: async (e: DragEvent) => {
      if (!ok(to)) return;
      e.preventDefault();
      e.stopPropagation();
      const paths = dragged!;
      dragged = null;
      setOver(null);
      try {
        await eachPath('/api/fs/move', paths, { to });
        toast.success(`${paths.length}개를 옮겼어요.`);
        onMoved?.();
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : '옮기지 못했어요.');
      }
    },
  });
  return { over, props };
}
