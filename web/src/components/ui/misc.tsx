import type * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** A number that counts up to its value (and on to new values), easing out. */
export function CountUp({ value, ms = 900 }: { value: number; ms?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const v = a + (value - a) * (1 - Math.pow(1 - k, 4));
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{Math.round(shown).toLocaleString('ko-KR')}</>;
}

export function Progress({ value, className, tone = 'primary' }: { value: number; className?: string; tone?: 'primary' | 'ok' | 'danger' }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07] shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]', className)}>
      <div
        className={cn(
          'h-full rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] transition-[width] duration-700 ease-[var(--ease-out)]',
          value > 0 && value < 100 && 'progress-run',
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
  return <div className={cn('skeleton rounded-lg', className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block size-5 animate-spin rounded-full [background:conic-gradient(from_0deg,transparent_10%,var(--primary-light),#fff)] [mask:radial-gradient(farthest-side,transparent_calc(100%-2.5px),#000_calc(100%-2px))]', className)} />;
}

export function EmptyState({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="anim-rise grid place-items-center gap-3 px-6 py-20 text-center">
      <div className="glass anim-float grid size-16 place-items-center rounded-[22px] text-link [&_svg]:size-7">{icon}</div>
      <div className="text-[15px] font-semibold">{title}</div>
      {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}
