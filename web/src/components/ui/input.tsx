import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-10 w-full min-w-0 rounded-lg border border-border-strong bg-input px-3 text-[14px] text-foreground outline-none transition-[border,box-shadow,background] placeholder:text-muted-foreground/80',
        'focus-visible:border-primary focus-visible:bg-background focus-visible:ring-[3px] focus-visible:ring-primary/15',
        'aria-invalid:border-danger/70 disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return <label className={cn('text-[12.5px] font-semibold text-muted-foreground', className)} {...props} />;
}
