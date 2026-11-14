import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Progress({ value, className, tone = 'primary' }: { value: number; className?: string; tone?: 'primary' | 'ok' | 'danger' }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]', className)}>
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-300',
          tone === 'primary' && 'bg-logo-gradient',
          tone === 'ok' && 'bg-ok',
          tone === 'danger' && 'bg-danger',
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

const BADGE = {
  violet: 'bg-primary/15 text-link border-primary/25',
  ok: 'bg-ok/12 text-ok-soft border-ok/25',
  warn: 'bg-warn/12 text-warn-soft border-warn/25',
  danger: 'bg-danger/12 text-danger-soft border-danger/25',
  muted: 'bg-white/[0.05] text-muted-foreground border-border',
};

export function Badge({ tone = 'muted', className, ...props }: React.ComponentProps<'span'> & { tone?: keyof typeof BADGE }) {
  return (
    <span
      className={cn('inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold', BADGE[tone], className)}
      {...props}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-white/[0.06]', className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block size-5 animate-spin rounded-full border-2 border-white/20 border-t-white/80', className)} />;
}

export function EmptyState({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="grid place-items-center gap-3 px-6 py-20 text-center">
      <div className="grid size-14 place-items-center rounded-2xl border border-border bg-white/[0.04] text-muted-foreground [&_svg]:size-6">{icon}</div>
      <div className="text-[15px] font-semibold">{title}</div>
      {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}
