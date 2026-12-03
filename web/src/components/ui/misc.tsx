import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Progress({ value, className, tone = 'primary' }: { value: number; className?: string; tone?: 'primary' | 'ok' | 'danger' }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-tint/[0.07]', className)}>
      <div
        className={cn(
          'anim-fill h-full rounded-full transition-[width] duration-500',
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
  return <div className={cn('skeleton rounded-lg', className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block size-5 animate-spin rounded-full border-2 border-tint/15 border-t-primary', className)} />;
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A number that counts up to its value (eased), and glides to a new value when it changes. */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString('ko-KR'), duration = 900 }: { value: number; format?: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(reduced() ? value : 0);
  const from = useRef(shown);
  useEffect(() => {
    if (reduced()) return setShown(value);
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / duration);
      const e = 1 - (1 - k) ** 4;
      const n = a + (value - a) * e;
      from.current = n;
      setShown(n);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className="tabular">{format(shown)}</span>;
}

/** Small drawings for empty screens. Colours come from the theme, so they work light and dark. */
function EmptyArt({ kind }: { kind: 'folder' | 'trash' | 'search' | 'link' | 'clock' }) {
  const front =
    kind === 'trash' ? (
      <g>
        <path d="M58 46h54l-5 54a8 8 0 0 1-8 7H71a8 8 0 0 1-8-7z" fill="var(--primary)" />
        <rect x="52" y="38" width="66" height="10" rx="5" fill="var(--primary-light)" />
        <rect x="76" y="30" width="18" height="9" rx="4" fill="var(--primary-light)" />
        <path d="M76 60v34M94 60v34" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".7" />
      </g>
    ) : kind === 'search' ? (
      <g>
        <circle cx="78" cy="64" r="26" fill="var(--primary)" />
        <circle cx="78" cy="64" r="16" fill="var(--background)" />
        <path d="M97 84l16 16" stroke="var(--primary)" strokeWidth="11" strokeLinecap="round" />
      </g>
    ) : kind === 'link' ? (
      <g fill="none" strokeWidth="9">
        <rect x="44" y="50" width="50" height="28" rx="14" transform="rotate(-30 69 64)" stroke="var(--primary)" />
        <rect x="76" y="56" width="50" height="28" rx="14" transform="rotate(-30 101 70)" stroke="var(--primary-light)" />
      </g>
    ) : kind === 'clock' ? (
      <g>
        <circle cx="85" cy="66" r="34" fill="var(--primary)" />
        <path d="M85 46v21l13 9" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </g>
    ) : (
      <g>
        <path d="M40 40a8 8 0 0 1 8-8h22l8 8h44a8 8 0 0 1 8 8v46a8 8 0 0 1-8 8H48a8 8 0 0 1-8-8z" fill="var(--primary-light)" opacity=".55" />
        <path d="M36 54a8 8 0 0 1 8-8h82a8 8 0 0 1 8 8l-6 40a8 8 0 0 1-8 7H50a8 8 0 0 1-8-7z" fill="var(--primary)" />
        <path d="M70 74h30" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".85" />
      </g>
    );
  return (
    <svg viewBox="0 0 170 124" className="h-[124px] w-[170px]" aria-hidden="true">
      <ellipse cx="85" cy="114" rx="58" ry="6" fill="var(--selected)" />
      <g className="anim-float" style={{ transformOrigin: '85px 70px' }}>
        {front}
      </g>
      <circle className="anim-twinkle" style={{ transformOrigin: '134px 26px' }} cx="134" cy="26" r="4" fill="var(--primary-light)" />
      <circle className="anim-twinkle" style={{ transformOrigin: '148px 44px', animationDelay: '.8s' }} cx="148" cy="44" r="2.5" fill="var(--primary-light)" />
      <circle className="anim-twinkle" style={{ transformOrigin: '28px 30px', animationDelay: '1.4s' }} cx="28" cy="30" r="3" fill="var(--primary-light)" />
    </svg>
  );
}

export function EmptyState({
  icon,
  title,
  art,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  /** Draw a small picture instead of the icon tile. */
  art?: 'folder' | 'trash' | 'search' | 'link' | 'clock';
  children?: React.ReactNode;
}) {
  return (
    <div className="anim-rise grid place-items-center gap-3 px-6 py-16 text-center">
      {art ? <EmptyArt kind={art} /> : <div className="anim-pop grid size-14 place-items-center rounded-2xl bg-selected text-link [&_svg]:size-6">{icon}</div>}
      <div className="text-[15px] font-semibold">{title}</div>
      {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}
