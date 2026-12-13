import { Dialog as DialogPrimitive } from 'radix-ui';
import { X } from 'lucide-react';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  hideClose,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & { hideClose?: boolean }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="anim-fade data-[state=closed]:anim-fade-out fixed inset-0 z-50 bg-[rgba(15,17,30,0.45)] dark:bg-black/60" />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        className={cn(
          'max-sm:anim-sheet sm:anim-pop data-[state=closed]:max-sm:anim-sheet-out data-[state=closed]:sm:anim-out floating fixed z-50 grid max-h-[calc(100dvh-32px)] gap-5 overflow-y-auto outline-none',
          'inset-x-0 bottom-0 rounded-t-[20px] px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-7 before:absolute before:left-1/2 before:top-2.5 before:h-1 before:w-10 before:-translate-x-1/2 before:rounded-full before:bg-border-strong',
          // Wide screens: a centred window as wide as the screen allows, up to its own width (440px, or the
          // max-w-[…] a dialog passes, which replaces this one). Phones: a sheet across the whole width.
          'max-w-[440px] max-sm:max-w-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-32px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:p-6 sm:before:hidden',
          className,
        )}
        {...props}
      >
        {children}
        {!hideClose && (
          <DialogPrimitive.Close className="absolute right-3 top-3 grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-[18px]" />
            <span className="sr-only">닫기</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('grid gap-1.5 pr-8', className)} {...props} />;
}

export function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('text-[17px] font-bold tracking-tight', className)} {...props} />;
}

export function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('text-sm leading-relaxed text-muted-foreground', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('grid grid-cols-2 gap-2 sm:flex sm:justify-end [&>*:only-child]:col-span-2', className)} {...props} />;
}
