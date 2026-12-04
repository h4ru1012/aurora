// The sky banner at the top of the app: where the NAS is (the browser works out the sun and moon from it)
// and the weather there right now. Only the server asks the weather service, and only with the place's
// coordinates, so members' browsers never talk to anyone else.
import type { FastifyInstance } from 'fastify';
import { requireUser } from './auth.ts';
import { getSettings } from './settings.ts';
import { SKY_CITIES, weatherFromCode } from './skycities.ts';

export { SKY_CITIES, weatherFromCode };

export interface SkyPlace {
  name: string;
  lat: number;
  lon: number;
}

export interface SkyWeather {
  /** 0 clear .. 1 overcast */
  cloud: number;
  rain: number;
  snow: number;
  fog: number;
  /** "맑음", "흐림", "비" … */
  name: string;
  /** °C, rounded */
  temp: number | null;
  /** When it was fetched (ms). */
  at: number;
}

export function skyPlace(): SkyPlace {
  const s = getSettings();
  if (s.skyCity === 'custom') return { name: s.skyName || '여기', lat: s.skyLat, lon: s.skyLon };
  return Object.hasOwn(SKY_CITIES, s.skyCity) ? SKY_CITIES[s.skyCity] : SKY_CITIES.seoul;
}


const FRESH = 30 * 60_000; // ask again after this long
const KEEP = 3 * 3600_000; // after a failed ask, keep showing the last weather this long
const RETRY = 5 * 60_000; // after a failed ask, wait this long before the next one
let cache: { key: string; tried: number; w: SkyWeather | null } = { key: '', tried: 0, w: null };
let inflight: Promise<void> | null = null;

async function fetchWeather(p: SkyPlace, key: string): Promise<void> {
  const url =
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    p.lat.toFixed(4) +
    '&longitude=' +
    p.lon.toFixed(4) +
    '&current=temperature_2m,weather_code,cloud_cover&timezone=Asia%2FSeoul';
  const now = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'aurora-nas' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get('content-length') ?? 0) > 64_000) throw new Error('reply too big');
    const text = await res.text();
    if (text.length > 64_000) throw new Error('reply too big'); // a few hundred bytes is normal
    const j = JSON.parse(text) as { current?: { temperature_2m?: unknown; weather_code?: unknown; cloud_cover?: unknown } };
    const cur = j.current;
    if (!cur || typeof cur.weather_code !== 'number') throw new Error('bad reply');
    const temp = typeof cur.temperature_2m === 'number' && Number.isFinite(cur.temperature_2m) ? Math.round(cur.temperature_2m) : null;
    cache = { key, tried: now, w: { ...weatherFromCode(cur.weather_code, cur.cloud_cover as number), temp, at: now } };
  } catch {
    const old = cache.key === key && cache.w && now - cache.w.at < KEEP ? cache.w : null;
    cache = { key, tried: now - FRESH + RETRY, w: old };
  }
}

/**
 * The weather at the place, asking again when it is old. Waits at most a moment for a fresh answer:
 * the banner shouldn't stay empty because the weather service is slow. pending = still asking.
 */
export async function skyWeather(): Promise<{ weather: SkyWeather | null; pending: boolean }> {
  if (!getSettings().skyWeather) return { weather: null, pending: false };
  const p = skyPlace();
  const key = `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
  if (cache.key !== key || Date.now() - cache.tried > FRESH) {
    inflight ??= fetchWeather(p, key).finally(() => (inflight = null));
    await Promise.race([inflight, new Promise((r) => setTimeout(r, 2500))]);
  }
  return { weather: cache.key === key ? cache.w : null, pending: !!inflight };
}

/** For tests. */
export function resetSkyCache(): void {
  cache = { key: '', tried: 0, w: null };
}

export async function skyRoutes(app: FastifyInstance) {
  app.get('/api/sky', { preHandler: requireUser }, async () => {
    const { weather, pending } = await skyWeather();
    return { place: skyPlace(), weather, pending };
  });
}
