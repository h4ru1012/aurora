import { useEffect, useRef, useState } from 'react';

const MAX = 8;

/**
 * A photo to look at closely: wheel or two fingers to zoom where they are, drag to look around, a double click (or tap)
 * for close up and back. While zoomed in it keeps the touches to itself, so dragging doesn't leaf to the next one.
 */
export function ZoomImage({ src, alt, onError }: { src: string; alt: string; onError: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [zoomed, setZoomed] = useState(false);
  const v = useRef({ k: 1, x: 0, y: 0 });
  useEffect(() => {
    const el = box.current!;
    const pic = img.current!;
    const apply = (smooth = false) => {
      const s = v.current;
      s.k = Math.min(MAX, Math.max(1, s.k));
      // The picture's edge may not come further in than the middle of what it covers.
      const mx = Math.max(0, (pic.offsetWidth * s.k - el.clientWidth) / 2);
      const my = Math.max(0, (pic.offsetHeight * s.k - el.clientHeight) / 2);
      s.x = Math.min(mx, Math.max(-mx, s.x));
      s.y = Math.min(my, Math.max(-my, s.y));
      pic.style.transition = smooth ? 'transform 0.2s ease-out' : '';
      pic.style.transform = s.k === 1 ? '' : `translate(${s.x}px, ${s.y}px) scale(${s.k})`;
      setZoomed(s.k > 1.01);
    };
    /** Zooms so that what is under this point stays there. */
    const at = (cx: number, cy: number, k: number, smooth = false) => {
      const s = v.current;
      const r = el.getBoundingClientRect();
      const px = cx - r.left - r.width / 2;
      const py = cy - r.top - r.height / 2;
      const f = Math.min(MAX, Math.max(1, k)) / s.k;
      s.x = px - (px - s.x) * f;
      s.y = py - (py - s.y) * f;
      s.k *= f;
      apply(smooth);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      at(e.clientX, e.clientY, v.current.k * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) / 300));
    };
    const twice = (x: number, y: number) => at(x, y, v.current.k > 1.01 ? 1 : 2.5, true);
    let tapped = 0;
    // (Some touch screens send a double click after two taps as well: those were counted already.)
    const dbl = (e: MouseEvent) => Date.now() - tapped > 600 && twice(e.clientX, e.clientY);

    const fingers = new Map<number, { x: number; y: number }>();
    let tap = { at: 0, x: 0, y: 0 };
    let moved = 0;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      if (v.current.k > 1.01 || fingers.size > 1) el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const now = { x: e.clientX, y: e.clientY };
      moved += Math.hypot(now.x - was.x, now.y - was.y);
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const d0 = Math.hypot(was.x - other.x, was.y - other.y);
        const d1 = Math.hypot(now.x - other.x, now.y - other.y);
        v.current.x += (now.x - was.x) / 2;
        v.current.y += (now.y - was.y) / 2;
        if (d0 > 0) at((now.x + other.x) / 2, (now.y + other.y) / 2, (v.current.k * d1) / d0);
      } else if (v.current.k > 1.01) {
        v.current.x += now.x - was.x;
        v.current.y += now.y - was.y;
        apply();
      }
      fingers.set(e.pointerId, now);
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || e.type === 'pointercancel' || e.pointerType === 'mouse' || moved > 12) return;
      // Two taps in the same place (touch screens don't send a double click here).
      const t = Date.now();
      if (t - tap.at < 300 && Math.hypot(tap.x - e.clientX, tap.y - e.clientY) < 30) {
        tapped = t;
        twice(e.clientX, e.clientY);
        tap = { at: 0, x: 0, y: 0 };
      } else tap = { at: t, x: e.clientX, y: e.clientY };
    };
    // Leafing to the next file is the viewer's, but not while looking closely. (It leaves two fingers alone itself.)
    const touch = (e: TouchEvent) => v.current.k > 1.01 && e.stopPropagation();
    const size = () => apply();
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('dblclick', dbl);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('touchstart', touch);
    window.addEventListener('resize', size);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('dblclick', dbl);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('touchstart', touch);
      window.removeEventListener('resize', size);
    };
  }, []);
  return (
    <div ref={box} data-zoomed={zoomed || undefined} className={`grid size-full touch-none place-items-center overflow-hidden ${zoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`}>
      <img ref={img} src={src} alt={alt} draggable={false} onError={onError} className="max-h-full max-w-full select-none rounded-lg object-contain shadow-[0_30px_80px_rgba(0,0,0,0.5)]" />
    </div>
  );
}
