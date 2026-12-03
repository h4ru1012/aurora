import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-[50px] w-full min-w-0 rounded-xl border border-border bg-input px-4 text-[15px] text-foreground outline-none placeholder:text-muted-foreground/80',
        'shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)] hover:border-white/15 focus-visible:border-primary-light/70 focus-visible:bg-white/[0.07] focus-visible:shadow-[0_0_0_4px_rgba(90,79,207,0.18),0_0_28px_rgba(90,79,207,0.28)] transition-[border,box-shadow,background] duration-300',
        'aria-invalid:border-danger/70 disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return <label className={cn('text-[13px] font-medium text-text-2', className)} {...props} />;
}
