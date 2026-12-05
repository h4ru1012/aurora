// Smooth mouse-wheel scrolling for the whole page (Lenis): the wheel's steps glide instead of jumping.
// Only with a mouse or trackpad (touch screens already scroll smoothly by themselves), and not when the
// device asks for less motion. Lists, menus and dialogs that scroll by themselves keep scrolling natively.
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

let lenis: Lenis | null = null;

/** Opened dialogs and menus lock the page (Radix marks <body>): the wheel then belongs to them. */
const pageLocked = () => document.body.hasAttribute('data-scroll-locked');

export function startSmoothScroll(): void {
  if (lenis || typeof window === 'undefined') return;
  if (!window.matchMedia('(pointer: fine)').matches) return;
  lenis = new Lenis({
    autoRaf: true,
    // How much of the way to the target each frame covers (at 60 fps): lower = longer glide, higher = snappier.
    // 0.2 starts moving at once and settles in about a quarter of a second, still easing out softly.
    lerp: 0.2,
    // A little more distance per wheel notch than the browser's own, so long pages don't feel slow.
    wheelMultiplier: 1.15,
    // Touch stays native even on a laptop with a touch screen.
    syncTouch: false,
    // Something inside the page that scrolls by itself (a long menu, the icon list) scrolls natively.
    allowNestedScroll: true,
    stopInertiaOnNavigate: true,
    respectReducedMotion: true,
    prevent: (node) => !!node.closest?.('[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper], [data-lenis-prevent]'),
    virtualScroll: () => !pageLocked(),
  });
}
