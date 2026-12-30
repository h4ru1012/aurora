import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { moonIllumination, moonPos, placeOnScreen, sunPos, type SkyPos } from '@/lib/sky/astro';
import { makeScene, SkyRenderer, type SkyScene } from '@/lib/sky/renderer';
import { skyClock, useSkyTest } from '@/lib/sky/test';
import { cn } from '@/lib/utils';

export interface SkyPlace {
  name: string;
  lat: number;
  lon: number;
  /** IANA time zone of the place; null = this device's own clock (the sky is over the viewer). */
  tz: string | null;
}
export interface SkyWeather {
  cloud: number;
  rain: number;
  snow: number;
  fog: number;
  name: string;
  temp: number | null;
}
export interface SkyInfo {
  place: SkyPlace;
  /** device = where this device is, ip = a guess from the internet address, server = the admin's place. */
  source: 'device' | 'ip' | 'server';
  /** The admin lets each viewer's own place be used. */
  viewer: boolean;
  weather: SkyWeather | null;
  /** The server is still asking the weather service: look again soon. */
  pending?: boolean;
}

/** Where this viewer is, to draw their own sky: device location, else a guess from their IP, else none. */
type Spot = { kind: 'pos'; lat: number; lon: number } | { kind: 'ip' } | { kind: 'none' };
const SPOT_KEY = 'aurora:skySpot';
const round2 = (n: number) => Math.round(n * 100) / 100;

let spotPromise: Promise<Spot> | null = null;
/** Asked once per page load and shared: the browser asks for permission the first time only. */
function findSpot(): Promise<Spot> {
  spotPromise ??= (async (): Promise<Spot> => {
    if (!('geolocation' in navigator) || !window.isSecureContext) return { kind: 'ip' };
    try {
      const st = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
      if (st?.state === 'denied') return { kind: 'ip' };
    } catch {
      // no Permissions API: just ask
    }
    return new Promise<Spot>((resolve) => {
      // Nobody answering the browser's question (it can sit there unanswered): use the IP's city meanwhile.
      const wait = window.setTimeout(() => resolve({ kind: 'ip' }), 10_000);
      navigator.geolocation.getCurrentPosition(
        (p) => {
          window.clearTimeout(wait);
          // About a kilometre: plenty for the sky, and not where exactly someone is.
          const spot = { kind: 'pos' as const, lat: round2(p.coords.latitude), lon: round2(p.coords.longitude) };
          try {
            localStorage.setItem(SPOT_KEY, JSON.stringify({ ...spot, at: Date.now() }));
          } catch {
            // storage blocked
          }
          resolve(spot);
        },
        () => {
          window.clearTimeout(wait);
          resolve({ kind: 'ip' });
        },
        { enableHighAccuracy: false, timeout: 15_000, maximumAge: 30 * 60_000 },
      );
    });
  })();
  return spotPromise;
}

/** The last device spot (up to 6 hours old), so the right sky shows at once while the browser answers. */
function savedSpot(): Spot | null {
  try {
    const j = JSON.parse(localStorage.getItem(SPOT_KEY) ?? 'null') as { lat: number; lon: number; at: number } | null;
    if (j && Date.now() - j.at < 6 * 3600_000 && Number.isFinite(j.lat) && Number.isFinite(j.lon)) return { kind: 'pos', lat: j.lat, lon: j.lon };
  } catch {
    // nothing saved
  }
  return null;
}

function useSpot(enabled: boolean | undefined): Spot | null {
  // The last device spot shows at once; the server ignores it if the admin has turned this off.
  const [spot, setSpot] = useState<Spot | null>(savedSpot);
  useEffect(() => {
    if (enabled === undefined) return;
    if (!enabled) return void setSpot({ kind: 'none' });
    let alive = true;
    void findSpot().then((s) => alive && setSpot(s));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return spot;
}

/**
 * The sky to draw: over this viewer (device location, else their IP's city) when the admin allows it,
 * else over the admin's place. The weather comes from the server (refreshed every half hour).
 */
export function useSky(path: '/api/sky' | '/api/sky/public' = '/api/sky') {
  const opts = {
    staleTime: 10 * 60_000,
    refetchInterval: (q: { state: { data?: SkyInfo } }) => (q.state.data?.pending ? 20_000 : 30 * 60_000),
  };
  const base = useQuery({ queryKey: ['sky', path], queryFn: () => api.get<SkyInfo>(path), ...opts });
  const spot = useSpot(base.data?.viewer);
  const qs = spot?.kind === 'pos' ? `?lat=${spot.lat}&lon=${spot.lon}` : spot?.kind === 'ip' ? '?ip=1' : '';
  const mine = useQuery({
    queryKey: ['sky', path, qs],
    queryFn: () => api.get<SkyInfo>(`${path}${qs}`),
    enabled: !!qs,
    ...opts,
  });
  const real = qs && mine.data ? mine : base;
  // A test server's '하늘 시험' panel can show another weather or place.
  const test = useSkyTest();
  if (!real.data || (!test.weather && !test.place)) return real;
  return { ...real, data: { ...real.data, place: test.place ?? real.data.place, weather: test.weather ?? real.data.weather } };
}

/** If the server can't say where it is, the sky still shows (over Seoul). */
const SEOUL: SkyPlace = { name: '서울', lat: 37.5665, lon: 126.978, tz: 'Asia/Seoul' };

/** Without weather the sky is a pleasant, lightly clouded one. */
const MILD: SkyWeather = { cloud: 0.35, rain: 0, snow: 0, fog: 0, name: '', temp: null };

/** The date and time at the place (its time zone), or on this device when tz is null. */
export function placeNow(ms = Date.now(), tz: string | null = null) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz ?? undefined,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
      weekday: 'short',
    }).formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    return { month: Number(get('month')), day: Number(get('day')), weekday: Math.max(0, wd), hour: Number(get('hour')) % 24, minute: Number(get('minute')) };
  } catch {
    const d = new Date(ms);
    return { month: d.getMonth() + 1, day: d.getDate(), weekday: d.getDay(), hour: d.getHours(), minute: d.getMinutes() };
  }
}

/** Korean time parts, whatever time zone the device is in. */
export const kstNow = (ms = Date.now()) => placeNow(ms, 'Asia/Seoul');

/** A plain gradient for devices without WebGL (or if the shader can't start). */
function fallbackBackground(hour: number): string {
  if (hour >= 5 && hour < 9) return 'linear-gradient(#7E9CCB, #E4B8BE 60%, #FFE3BC)';
  if (hour >= 9 && hour < 16) return 'linear-gradient(#2A64B8, #6FA5E3 55%, #DCEBF8)';
  if (hour >= 16 && hour < 19) return 'linear-gradient(#1F2A57, #9C5A8C 50%, #FBA463)';
  return 'linear-gradient(#01030B, #0A1636 60%, #1B2D58)';
}

/**
 * Quality steps for the moving sky, best first: how big the cloud picture is next to the screen, how many frames a
 * second, and how sharp the whole picture is. A device that can't keep up steps down; past the last it stays still.
 */
const LEVELS = [
  { cloud: 0.5, gap: 16, sharp: 1, steps: 48 },
  // First fewer frames (clouds move slowly; a screen held at 30 a second lands here at once), then softer clouds
  // with fewer steps through them, then fewer frames again. Only past the last does the sky stand still.
  { cloud: 0.5, gap: 33, sharp: 1, steps: 48 },
  { cloud: 0.42, gap: 33, sharp: 1, steps: 40 },
  { cloud: 0.35, gap: 33, sharp: 1, steps: 34 },
  { cloud: 0.3, gap: 33, sharp: 0.85, steps: 28 },
  { cloud: 0.25, gap: 50, sharp: 0.75, steps: 24 },
  { cloud: 0.2, gap: 66, sharp: 0.65, steps: 18 },
];
/** A still picture is drawn once: as many steps as there are. */
const STILL_STEPS = 64;
/** Phones start here (30 frames a second). */
const PHONE_LEVEL = 1;

/**
 * The sky picture (lib/sky/renderer.ts). `live`: redrawn up to 60 times a second, like a phone's weather screen —
 * clouds drift and change shape, rain and snow fall, stars twinkle. Otherwise (or with reduced motion) still:
 * drawn once, then every few minutes, on resize and when the tab comes back.
 */
function SkyCanvas({ place, weather, onFail, height, live = false }: { place: SkyPlace | null; weather: SkyWeather | null; onFail: () => void; height?: number; live?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ place, weather });
  latest.current = { place, weather };
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let r: SkyRenderer | null = null;
    let alive = true;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    // A moving sky that can't keep up turns into a still one (and then behaves exactly like one).
    let moving = live && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let level = coarse ? PHONE_LEVEL : 0;
    // Where the sun and moon sit changes slowly: worked out once a minute, not every frame.
    let scene: { key: string; at: number; s: SkyScene } | null = null;

    const start = (): boolean => {
      try {
        r = new SkyRenderer(canvas);
        return true;
      } catch {
        r = null;
        return false;
      }
    };

    const draw = (time = 0) => {
      const { place: p, weather: w0 } = latest.current;
      if (!alive || !r || !p) return;
      const L = LEVELS[Math.min(level, LEVELS.length - 1)];
      const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (!cw || !ch) return;
      // Screen sharpness (a little under on phones), never more than about 3.5 million pixels.
      const want = dpr * (coarse ? 0.85 : 1) * (moving ? L.sharp : 1);
      const fit = Math.min(1, Math.sqrt(3_500_000 / (cw * want * ch * want)));
      const W = Math.max(1, Math.round(cw * want * fit));
      const H = Math.max(1, Math.round(ch * want * fit));
      // A still picture gets sharper clouds (it is drawn once) and full sharpness.
      r.resize(W, H, moving ? L.cloud : 0.75);
      const now = skyClock();
      const w = w0 ?? MILD;
      const key = `${p.lat},${p.lon},${(W / H).toFixed(2)},${w.cloud},${w.rain},${w.snow},${w.fog},${w.name},${Math.round((now - Date.now()) / 60_000)}`;
      if (!scene || scene.key !== key || now - scene.at > 60_000) {
        const aspect = W / H;
        // South of the equator the sun and moon cross the northern sky: the picture looks north there
        // (east on the right), and the moon's lit side is the other way round.
        const south = p.lat < 0;
        const face = (pos: SkyPos): SkyPos => (south ? { az: Math.atan2(Math.sin(pos.az + Math.PI), Math.cos(pos.az + Math.PI)), alt: pos.alt } : pos);
        // The moon's lit side faces the sun: the bearing from the moon to the sun across the real sky (true
        // heights and directions here, not the squeezed on-screen ones), clockwise from straight up, where a larger
        // azimuth is to the right on screen. Changes with the place, the time and the season.
        const ms = face(moonPos(now, p.lat, p.lon));
        const ss = face(sunPos(now, p.lat, p.lon));
        const dAz = ss.az - ms.az;
        const tilt = Math.atan2(Math.sin(dAz) * Math.cos(ss.alt), Math.cos(ms.alt) * Math.sin(ss.alt) - Math.sin(ms.alt) * Math.cos(ss.alt) * Math.cos(dAz));
        scene = {
          key,
          at: now,
          s: makeScene({
            tilt,
            sun: placeOnScreen((t) => face(sunPos(t, p.lat, p.lon)), now, aspect),
            moon: placeOnScreen((t) => face(moonPos(t, p.lat, p.lon)), now, aspect),
            ill: moonIllumination(now),
            south,
            weather: w,
          }),
        };
      }
      r.render(scene.s, time, !moving, moving ? L.steps : STILL_STEPS);
    };

    // Resizes come in bursts (a window being dragged); a still picture is drawn again once they settle.
    let timer = 0;
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => draw(), 150);
    };
    redraw.current = moving ? () => {} : soon;

    let raf = 0;
    const startLoop = () => {
      const t0 = performance.now() - 60_000 * Math.random();
      let last = 0;
      let sum = 0;
      let n = 0;
      // The first frames are slow anyway (the graphics card is still preparing the programs), and so are the
      // first after the tab comes back: speed is only judged after this.
      let warmUntil = performance.now() + 2000;
      let hopeless = 0;
      // After a calm while at a lower level, try one level up again (a slow spell may have passed); waits
      // longer each time a try fails.
      const topLevel = level;
      let calmSince = performance.now();
      let upAfter = 30_000;
      const loop = (ts: number) => {
        raf = requestAnimationFrame(loop);
        const L = LEVELS[level];
        if (ts - last < L.gap - 2) return;
        const dt = last ? ts - last : 0;
        last = ts;
        draw((ts - t0) / 1000);
        // A long gap (the tab was hidden) says nothing about speed, and starts a new warm-up.
        if (dt >= 1000) warmUntil = ts + 1000;
        if (!dt || dt >= 1000 || ts < warmUntil) return;
        sum += dt;
        // Judged every 40 frames, or every 2 seconds when frames are slow.
        if (++n < 40 && !(sum >= 2000 && n >= 4)) return;
        const avg = sum / n;
        const target = Math.max(L.gap, 16.7);
        sum = 0;
        n = 0;
        if (avg <= target * 1.35) {
          hopeless = 0;
          if (level > topLevel && ts - calmSince > upAfter) {
            level--;
            calmSince = ts;
            upAfter = Math.min(upAfter * 2, 300_000);
            warmUntil = ts + 500;
          }
          return;
        }
        calmSince = ts;
        // Hopelessly slow twice in a row (software graphics, a tired old device): straight to a still sky.
        hopeless = avg > target * 4 ? hopeless + 1 : 0;
        level = hopeless >= 2 ? LEVELS.length : level + 1;
        if (level < LEVELS.length) return;
        // Can't keep up even at the lowest step: no more frames. From here it is a still sky — drawn once now,
        // sharp, and again on resize, every few minutes and when the tab comes back.
        cancelAnimationFrame(raf);
        raf = 0;
        level = LEVELS.length - 1;
        moving = false;
        redraw.current = soon;
        draw();
      };
      raf = requestAnimationFrame(loop);
    };

    if (!start()) {
      onFail();
      return;
    }
    if (moving) startLoop();
    else draw();
    const ro = new ResizeObserver(() => !moving && soon());
    ro.observe(canvas);
    const tick = window.setInterval(() => !moving && !document.hidden && draw(), 5 * 60_000);
    const onVisible = () => !moving && !document.hidden && draw();
    document.addEventListener('visibilitychange', onVisible);
    const onLost = (e: Event) => e.preventDefault();
    const onRestored = () => {
      if (!start()) return onFail();
      scene = null;
      if (!moving) draw();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.clearInterval(tick);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisible);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      r?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // New place or weather: draw again (a moving sky picks it up by itself).
  const { shift } = useSkyTest();
  const key = `${place?.lat},${place?.lon},${weather?.cloud},${weather?.rain},${weather?.snow},${weather?.fog},${weather?.name},${shift}`;
  useEffect(() => redraw.current(), [key]);

  // A banner that shrinks while scrolling keeps its full-size picture and slides it (--sky-shift), so the strip
  // shows the sky just above the bottom; scrolling never makes the sky redraw or stretch.
  if (height)
    return (
      <canvas
        ref={ref}
        aria-hidden="true"
        className="absolute inset-x-0 top-0 block w-full will-change-transform [transform:translate3d(0,var(--sky-shift,0px),0)]"
        style={{ height }}
      />
    );
  return <canvas ref={ref} aria-hidden="true" className="absolute inset-0 block size-full" />;
}

/** Full and shrunk banner heights for a shrinking banner, by screen width (the same steps as the tall banner). */
function collapseSizes(safeTop: number) {
  const w = window.innerWidth;
  const full = w >= 1024 ? 440 : w >= 640 ? 360 : 300;
  const min = (w >= 640 ? 72 : 60) + safeTop;
  return { full, min };
}

/**
 * Shrinks the banner as the page scrolls, down to a strip that stays at the top.
 * The banner keeps its full height and is sticky with a negative top, so it slides up until only its bottom
 * strip shows; what sits on it is moved back down by the same amount (--sky-s). Only transforms and opacity
 * change while scrolling, never sizes, so the browser never has to lay the page out again mid-scroll.
 * Sets --sky-p on the banner (0 = full, 1 = strip) and data-sky-stuck on <html> once it is a strip.
 */
function useCollapse(on: boolean) {
  const ref = useRef<HTMLElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  /** Sits right above the banner: how far down the page the banner starts (an update notice may be above it). */
  const top = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(() => (typeof window === 'undefined' ? 300 : collapseSizes(0).full));
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!on || !el) {
      root.removeAttribute('data-sky-stuck');
      return;
    }
    let frame = 0;
    let size = collapseSizes(0);
    let start = 0;
    // Sizes and where the banner starts change only on resize (or a notice above it coming and going).
    const measure = () => {
      size = collapseSizes(probe.current?.offsetHeight ?? 0);
      setFull(size.full);
      el.style.top = `${size.min - size.full}px`;
      start = top.current ? top.current.getBoundingClientRect().top + window.scrollY : 0;
      // The way from the big date line to the strip's one (both measured as they sit when the banner is full).
      const big = el.querySelector('[data-sky-when-big]');
      const small = el.querySelector('[data-sky-when-small]');
      if (big && small) {
        const was = el.style.getPropertyValue('--sky-p');
        el.style.setProperty('--sky-p', '0');
        const a = big.getBoundingClientRect();
        const b = small.getBoundingClientRect();
        // The block shrinks around its date line, so that point stays put while the block rises.
        const block = big.closest('[data-sky-big]');
        const c = block?.getBoundingClientRect();
        if (c) {
          el.style.setProperty('--sky-ox', `${Math.round(a.left - c.left)}px`);
          el.style.setProperty('--sky-oy', `${Math.round(a.top - c.top)}px`);
        }
        el.style.setProperty('--sky-p', was || '0');
        el.style.setProperty('--sky-dx', `${Math.round(b.left - a.left)}px`);
        el.style.setProperty('--sky-dy', `${Math.round(b.top - a.top)}px`);
      }
    };
    const update = () => {
      frame = 0;
      const { full: f, min } = size;
      // How far it has slid up: from when it reaches the top of the window until only the strip is left.
      const s = Math.min(f - min, Math.max(0, window.scrollY - start));
      const p = f > min ? s / (f - min) : 1;
      el.style.setProperty('--sky-s', `${s}px`);
      el.style.setProperty('--sky-p', p.toFixed(3));
      // The picture moves a little less than the banner, so the strip shows the sky just above the ridge.
      el.style.setProperty('--sky-shift', `${Math.round(s * 0.38)}px`);
      root.toggleAttribute('data-sky-stuck', p >= 1);
    };
    const soon = () => void (frame ||= requestAnimationFrame(update));
    const resized = () => {
      measure();
      soon();
    };
    measure();
    update();
    window.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', resized);
    // A notice above the banner (new version) appearing or going away moves where it starts.
    const ro = new ResizeObserver(resized);
    if (el.parentElement) ro.observe(el.parentElement);
    // What sits on the banner changes with the page (저장 공간 has its own): measure the glide again.
    let again = 0;
    const mo = new MutationObserver(() => void (again ||= requestAnimationFrame(() => ((again = 0), resized()))));
    mo.observe(el, { childList: true, subtree: true });
    // The text rises in when the page opens and the font may arrive late: measured mid-way, the big date line
    // would land a few pixels off the strip's one, and both showed while they cross-fade.
    let alive = true;
    const settled = () => void (alive && (again ||= requestAnimationFrame(() => ((again = 0), resized()))));
    el.addEventListener('animationend', settled);
    void document.fonts?.ready.then(settled);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', soon);
      window.removeEventListener('resize', resized);
      ro.disconnect();
      mo.disconnect();
      alive = false;
      el.removeEventListener('animationend', settled);
      cancelAnimationFrame(again);
      root.removeAttribute('data-sky-stuck');
      el.style.top = '';
      el.style.removeProperty('--sky-s');
      el.style.removeProperty('--sky-p');
      el.style.removeProperty('--sky-dx');
      el.style.removeProperty('--sky-dy');
      el.style.removeProperty('--sky-ox');
      el.style.removeProperty('--sky-oy');
      el.style.removeProperty('--sky-shift');
    };
  }, [on]);
  return { ref, probe, top, full };
}

/**
 * The sky across the top of the app, with whatever sits on it (menu button, greeting, account).
 * `collapse`: starts tall and shrinks to a strip that stays at the top as the page scrolls.
 */
export function SkyBanner({ tall, collapse = false, children }: { tall: boolean; collapse?: boolean; children: ReactNode }) {
  const { data, isError } = useSky();
  const [failed, setFailed] = useState(false);
  const place = data?.place ?? (isError ? SEOUL : null);
  const hour = placeNow(Date.now(), place?.tz ?? null).hour;
  const c = useCollapse(collapse);
  return (
    <>
      {collapse && <div ref={c.top} aria-hidden="true" className="h-0" />}
      <section
        ref={c.ref}
        aria-label="하늘"
        className={cn(
          'isolate overflow-hidden bg-[#0B1020]',
          collapse
            ? 'sticky top-0 z-[5] h-[300px] [--sky-p:0] sm:h-[360px] lg:h-[440px]'
            : cn(
                'relative transition-[height] duration-500 ease-[var(--ease-out)] motion-reduce:transition-none',
                tall ? 'h-[300px] sm:h-[360px] lg:h-[440px]' : 'h-[136px] lg:h-[160px]',
              ),
        )}
        style={failed ? { background: fallbackBackground(hour) } : undefined}
      >
        {collapse && <div ref={c.probe} aria-hidden="true" className="pointer-events-none absolute h-[env(safe-area-inset-top)] w-0" />}
        {!failed && <SkyCanvas live place={place} weather={data?.weather ?? null} onFail={() => setFailed(true)} height={collapse ? c.full : undefined} />}
        {/* Keeps white text readable on a bright or cloudy sky. */}
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(100deg,rgba(8,12,32,0.42),rgba(8,12,32,0.12)_45%,transparent_70%)]" />
        <div className={cn('relative h-full', collapse && 'will-change-transform [transform:translate3d(0,var(--sky-s,0px),0)]')}>{children}</div>
      </section>
    </>
  );
}

/**
 * Where the weather and the place's name come from. Open-Meteo asks for a link next to its weather and
 * OpenStreetMap for a visible credit; the name is from the map only when the place is this device's.
 */
export function SkyCredit({ sky, className }: { sky: SkyInfo | undefined; className?: string }) {
  const map = sky?.source === 'device';
  if (!sky?.weather && !map) return null;
  const link = 'underline decoration-white/30 underline-offset-2 hover:text-white hover:decoration-white';
  return (
    <p className={cn('text-[11px] font-medium text-white/75 [text-shadow:0_1px_10px_rgba(8,12,32,0.6)]', className)}>
      {sky.weather && (
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className={link}>
          날씨 Open-Meteo
        </a>
      )}
      {sky.weather && map && ' · '}
      {map && (
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className={link}>
          지명 © OpenStreetMap
        </a>
      )}
    </p>
  );
}

/** The login screen's sky: the same order as inside (device, address, the admin's place), without logging in. */
export const usePublicSky = () => useSky('/api/sky/public');

/**
 * The sky filling a box (the login screen's side): over the visitor when the admin allows it, like inside.
 * It moves: clouds drift and change shape, rain and snow fall (SkyCanvas live), and it zooms in when it appears.
 */
export function SkyPanel({ className, children }: { className?: string; children?: ReactNode }) {
  const { data, isError } = usePublicSky();
  const [failed, setFailed] = useState(false);
  const place = data?.place ?? (isError ? SEOUL : null);
  const hour = placeNow(Date.now(), place?.tz ?? null).hour;
  return (
    <section
      aria-label="하늘"
      className={cn('isolate overflow-hidden bg-[#0B1020]', className)}
      style={failed ? { background: fallbackBackground(hour) } : undefined}
    >
      {!failed && (
        <div aria-hidden="true" className="sky-in absolute inset-0">
          {place && <SkyCanvas live place={place} weather={data?.weather ?? null} onFail={() => setFailed(true)} />}
        </div>
      )}
      <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,rgba(8,12,32,0.32),transparent_30%,transparent_55%,rgba(8,12,32,0.55))]" />
      <div className="relative h-full">{children}</div>
    </section>
  );
}
