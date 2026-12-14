// Page-wide motion helpers (2.1.0). No glass: only things that move.
import type * as React from 'react';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Pressing a button sends a ring of light out from the finger / pointer (touch too).
 * Filled buttons get a white ring, the others a faint indigo one.
 */
export function startRipple(): void {
  if (calm()) return;
  window.addEventListener(
    'pointerdown',
    (e) => {
      const el = (e.target as Element | null)?.closest?.('[data-slot="button"], [data-ripple]') as HTMLElement | null;
      if (!el || el.matches(':disabled')) return;
      const r = el.getBoundingClientRect();
      // Inside a CSS zoom (the login form on big windows) the box is measured zoomed but styled unzoomed.
      const k = el.offsetWidth ? r.width / el.offsetWidth : 1;
      const size = (Math.max(r.width, r.height) / k) * 2.2;
      const dot = document.createElement('span');
      const filled = el.dataset.variant === 'primary' || el.dataset.variant === 'danger' || el.dataset.variant === 'ok' || el.hasAttribute('data-ripple-light');
      dot.className = filled ? 'ripple' : 'ripple dim';
      dot.style.width = dot.style.height = `${size}px`;
      dot.style.left = `${(e.clientX - r.left) / k - size / 2}px`;
      dot.style.top = `${(e.clientY - r.top) / k - size / 2}px`;
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      el.style.overflow = 'hidden';
      el.appendChild(dot);
      dot.addEventListener('animationend', () => dot.remove());
    },
    { passive: true },
  );
}

/** Marks an <img> as loaded so it sharpens in (img.img-in in index.css). */
export const imgLoaded = (e: React.SyntheticEvent<HTMLImageElement>) => e.currentTarget.setAttribute('data-loaded', '');
