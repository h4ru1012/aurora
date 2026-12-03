import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Progress({ value, className, tone = 'primary' }: { value: number; className?: string; tone?: 'primary' | 'ok' | 'danger' }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-tint/[0.07]', className)}>
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-300',
          tone === 'primary' && 'bg-primary',
          tone === 'ok' && 'bg-ok',
          tone === 'danger' && 'bg-danger',
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

const BADGE = {
  violet: 'bg-selected text-link',
  ok: 'bg-ok/12 text-ok-soft',
  warn: 'bg-warn/12 text-warn-soft',
  danger: 'bg-danger/10 text-danger-soft',
  muted: 'bg-tint/[0.06] text-muted-foreground',
};

export function Badge({ tone = 'muted', className, ...props }: React.ComponentProps<'span'> & { tone?: keyof typeof BADGE }) {
  return (
    <span
      className={cn('inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11.5px] font-semibold', BADGE[tone], className)}
      {...props}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-tint/[0.06]', className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block size-5 animate-spin rounded-full border-2 border-tint/15 border-t-primary', className)} />;
}

export function EmptyState({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="grid place-items-center gap-3 px-6 py-20 text-center">
      <div className="grid size-14 place-items-center rounded-2xl bg-selected text-link [&_svg]:size-6">{icon}</div>
      <div className="text-[15px] font-semibold">{title}</div>
      {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}
