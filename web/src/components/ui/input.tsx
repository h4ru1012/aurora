import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-[50px] w-full min-w-0 rounded-xl border border-border bg-input px-4 text-[15px] text-foreground outline-none transition-[border,box-shadow] placeholder:text-muted-foreground/80',
        'focus-visible:border-primary/70 focus-visible:ring-4 focus-visible:ring-primary/15',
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
