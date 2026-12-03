// Liquid-glass glint: the glass surface under the pointer gets a soft light where the pointer is
// (--mx / --my on that element, read by the glass / glass-strong / floating utilities in index.css).
// One listener for the whole page, at most once per frame, mouse and pen only (no hover on touch).

const GLASS = '.glass, .glass-strong, .floating';

/** Pressing a button sends a soft ring of light out from the finger / pointer (touch too). */
export function startRipple(): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  window.addEventListener(
    'pointerdown',
    (e) => {
      const el = (e.target as Element | null)?.closest?.('[data-slot="button"]') as HTMLElement | null;
      if (!el || el.matches(':disabled')) return;
      const r = el.getBoundingClientRect();
      const size = Math.max(r.width, r.height) * 2.2;
      const dot = document.createElement('span');
      dot.className = 'ripple';
      dot.style.width = dot.style.height = `${size}px`;
      dot.style.left = `${e.clientX - r.left - size / 2}px`;
      dot.style.top = `${e.clientY - r.top - size / 2}px`;
      el.appendChild(dot);
      dot.addEventListener('animationend', () => dot.remove());
    },
    { passive: true },
  );
}

export function startGlint(): void {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let last: HTMLElement | null = null;
  let x = 0;
  let y = 0;
  let target: Element | null = null;
  let queued = false;

  const paint = () => {
    queued = false;
    const el = target instanceof Element ? (target.closest(GLASS) as HTMLElement | null) : null;
    if (last && last !== el) {
      last.style.removeProperty('--mx');
      last.style.removeProperty('--my');
    }
    last = el;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${x - r.left}px`);
    el.style.setProperty('--my', `${y - r.top}px`);
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      x = e.clientX;
      y = e.clientY;
      target = e.target as Element | null;
      if (!queued) {
        queued = true;
        requestAnimationFrame(paint);
      }
    },
    { passive: true },
  );
  document.addEventListener('pointerleave', () => {
    target = null;
    if (!queued) {
      queued = true;
      requestAnimationFrame(paint);
    }
  });
}
