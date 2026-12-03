import { DropdownMenu as M } from 'radix-ui';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export const DropdownMenu = M.Root;
export const DropdownMenuTrigger = M.Trigger;

export function DropdownMenuContent({ className, sideOffset = 6, ...props }: React.ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content sideOffset={sideOffset} className={cn('floating z-50 min-w-[190px] overflow-hidden rounded-2xl p-1.5 data-[state=open]:anim-drop data-[state=closed]:anim-out', className)} {...props} />
    </M.Portal>
  );
}

export function DropdownMenuItem({ className, danger, ...props }: React.ComponentProps<typeof M.Item> & { danger?: boolean }) {
  return (
    <M.Item
      className={cn(
        'flex h-10 cursor-default select-none items-center gap-2.5 rounded-xl px-2.5 text-sm text-text-2 outline-none transition-[background,color,padding] duration-200 data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-white/[0.08] data-[highlighted]:pl-3.5 data-[highlighted]:text-foreground data-[highlighted]:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] [&_svg]:size-4 [&_svg]:text-muted-foreground [&_svg]:transition-[color,scale] data-[highlighted]:[&_svg]:scale-110 data-[highlighted]:[&_svg]:text-link',
        danger && 'text-danger-soft data-[highlighted]:bg-danger/12 data-[highlighted]:text-danger-soft [&_svg]:text-danger-soft',
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof M.Separator>) {
  return <M.Separator className={cn('mx-1 my-1 h-px bg-border', className)} {...props} />;
}

export function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof M.Label>) {
  return <M.Label className={cn('px-2.5 py-1.5 text-xs font-medium text-muted-foreground', className)} {...props} />;
}
