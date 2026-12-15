// The sky banner at the top of the app: where to draw the sky for (the browser works out the sun and moon
// from it) and the weather there right now. The place is, in order:
//   1. the viewer's device, when they allow the browser to say where it is (coordinates rounded to ~1 km);
//   2. the viewer's IP address, looked up as a rough city;
//   3. the place the admin picked in the settings (the NAS's town; Seoul until one is picked).
// Only the server talks to the outside services, so members' browsers never reach anyone else, and nothing
// about a viewer's place is stored (a short in-memory cache only).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isIP } from 'node:net';
import { clientInfo } from './audit.ts';
import { FailureLimiter, requireAdmin, requireUser } from './auth.ts';
import { config } from './config.ts';
import { getSettings } from './settings.ts';
import { SKY_CITIES, weatherFromCode } from './skycities.ts';

export { SKY_CITIES, weatherFromCode };

export interface SkyPlace {
  name: string;
  lat: number;
  lon: number;
  /** IANA time zone ("Asia/Seoul"), for the date and greeting; null = the viewer's own clock. */
  tz: string | null;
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

/** Where each outside service lives (tests point them all at one local stand-in). */
const svc = {
  weather: config.skyServices ? `${config.skyServices}/forecast` : 'https://api.open-meteo.com/v1/forecast',
  search: config.skyServices ? `${config.skyServices}/search` : 'https://geocoding-api.open-meteo.com/v1/search',
  reverse: config.skyServices ? `${config.skyServices}/reverse` : 'https://nominatim.openstreetmap.org/reverse',
  ip: config.skyServices ? `${config.skyServices}/ip/` : 'https://ipwho.is/',
};
const UA = { 'user-agent': 'aurora-nas (self-hosted file server)' };

/** GET some JSON from an outside service: 6 s at most, 64 KB at most. */
async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000), headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get('content-length') ?? 0) > 64_000) throw new Error('reply too big');
  const text = await res.text();
  if (text.length > 64_000) throw new Error('reply too big');
  return JSON.parse(text);
}

const validTz = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || tz.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** The answer if it comes within `ms`, else `fallback` (the work goes on and fills its cache for next time). */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

/** A small cache that forgets the oldest entries past `max`. */
class Memo<T> {
  private m = new Map<string, { v: T; at: number }>();
  private max: number;
  private ttl: number;
  constructor(max: number, ttl: number) {
    this.max = max;
    this.ttl = ttl;
  }
  get(k: string): T | undefined {
    const e = this.m.get(k);
    if (!e) return undefined;
    if (Date.now() - e.at > this.ttl) {
      this.m.delete(k);
      return undefined;
    }
    return e.v;
  }
  /** `ttl` shorter than the usual one: kept only that long (a failed lookup, say). */
  set(k: string, v: T, ttl = this.ttl): void {
    this.m.delete(k);
    this.m.set(k, { v, at: Date.now() - (this.ttl - ttl) });
    while (this.m.size > this.max) this.m.delete(this.m.keys().next().value!);
  }
  clear(): void {
    this.m.clear();
  }
}

// ------------------------------------------------------------------ the admin's place

export function serverPlace(): SkyPlace {
  const s = getSettings();
  if (s.skyCity === 'custom') return { name: s.skyName || '여기', lat: s.skyLat, lon: s.skyLon, tz: validTz(s.skyTz) ? s.skyTz : null };
  const c = Object.hasOwn(SKY_CITIES, s.skyCity) ? SKY_CITIES[s.skyCity] : SKY_CITIES.seoul;
  return { ...c, tz: 'Asia/Seoul' };
}

/** Kept for older callers: the admin's place without the time zone. */
export function skyPlace() {
  const { name, lat, lon } = serverPlace();
  return { name, lat, lon };
}

export interface PlaceHit {
  name: string;
  /** "전라남도 · 대한민국" */
  where: string;
  lat: number;
  lon: number;
  tz: string | null;
}

/** Towns and cities anywhere, small ones too (Open-Meteo's place search, names in Korean where known). */
export async function searchPlaces(q: string): Promise<PlaceHit[]> {
  const j = (await getJson(`${svc.search}?name=${encodeURIComponent(q)}&count=10&language=ko&format=json`)) as { results?: unknown[] };
  const out: PlaceHit[] = [];
  for (const r of Array.isArray(j?.results) ? j.results : []) {
    const x = r as Record<string, unknown>;
    if (typeof x.name !== 'string' || typeof x.latitude !== 'number' || typeof x.longitude !== 'number') continue;
    const where = [x.admin2, x.admin1, x.country].filter((v) => typeof v === 'string' && v && v !== x.name) as string[];
    out.push({
      name: x.name.slice(0, 40),
      where: [...new Set(where)].join(' · ').slice(0, 80),
      lat: Math.round(x.latitude * 10_000) / 10_000,
      lon: Math.round(x.longitude * 10_000) / 10_000,
      tz: validTz(x.timezone) ? x.timezone : null,
    });
  }
  return out;
}

// ------------------------------------------------------------------ the viewer's place

/** A city name for a device's (rounded) coordinates, from OpenStreetMap. Asked at most once a second. */
const names = new Memo<string | null>(2000, 7 * 24 * 3600_000);
let lastReverse = 0;
async function nameAt(lat: number, lon: number): Promise<string | null> {
  const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  const hit = names.get(key);
  if (hit !== undefined) return hit;
  if (Date.now() - lastReverse < 1100) return null; // their rule: one request a second
  lastReverse = Date.now();
  try {
    const j = (await getJson(`${svc.reverse}?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}&zoom=10&format=jsonv2&accept-language=ko`)) as {
      address?: Record<string, unknown>;
      name?: unknown;
    };
    const a = j?.address ?? {};
    const pick = [a.city, a.town, a.village, a.county, a.municipality, a.state, j?.name].find((v) => typeof v === 'string' && v);
    const name = typeof pick === 'string' ? pick.slice(0, 40) : null;
    names.set(key, name);
    return name;
  } catch {
    return null;
  }
}

/** A rough city for an internet address (ipwho.is). Private and local addresses have none. */
const ips = new Memo<SkyPlace | null>(5000, 24 * 3600_000);
function publicIp(ip: string): boolean {
  if (!isIP(ip)) return false;
  if (/^(10\.|127\.|169\.254\.|192\.168\.|0\.)/.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip))
    return false;
  if (/^(::1?$|fe80:|fc|fd)/i.test(ip)) return false;
  return true;
}
async function placeOfIp(ip: string): Promise<SkyPlace | null> {
  if (!publicIp(ip) && !config.skyServices) return null;
  const hit = ips.get(ip);
  if (hit !== undefined) return hit;
  try {
    const j = (await getJson(`${svc.ip}${encodeURIComponent(ip)}?lang=ko`)) as Record<string, unknown>;
    const tz = (j?.timezone as Record<string, unknown> | undefined)?.id;
    let place: SkyPlace | null = null;
    if (j?.success === true && typeof j.latitude === 'number' && typeof j.longitude === 'number') {
      const lat = Math.round(j.latitude * 100) / 100;
      const lon = Math.round(j.longitude * 100) / 100;
      // The lookup names places in English ("Seoul"); the map gives the Korean name where it has one.
      const name = (await nameAt(lat, lon)) ?? String(j.city || j.region || j.country || '여기').slice(0, 40);
      place = { name, lat, lon, tz: validTz(tz) ? tz : null };
    }
    ips.set(ip, place);
    return place;
  } catch {
    ips.set(ip, null, 10 * 60_000); // the lookup is down or refused: try again in a while
    return null;
  }
}

// ------------------------------------------------------------------ weather

const FRESH = 30 * 60_000; // ask again after this long
const KEEP = 3 * 3600_000; // after a failed ask, keep showing the last weather this long
const RETRY = 5 * 60_000; // after a failed ask, wait this long before the next one
interface Cached {
  tried: number;
  w: SkyWeather | null;
  tz: string | null;
}
// One entry per ~10 km square, so many viewers in one town share one ask.
const weather = new Memo<Cached>(1000, 24 * 3600_000);
const inflight = new Map<string, Promise<void>>();
// Places the weather service hasn't been asked about yet: at most this many a minute, so nobody can make the
// server ask about place after place (a known place is refreshed as usual).
const NEW_PER_MIN = 30;
let newAsks: number[] = [];

async function fetchWeather(lat: number, lon: number, key: string): Promise<void> {
  const now = Date.now();
  try {
    const j = (await getJson(
      `${svc.weather}?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,weather_code,cloud_cover&timezone=auto`,
    )) as { current?: { temperature_2m?: unknown; weather_code?: unknown; cloud_cover?: unknown }; timezone?: unknown };
    const cur = j?.current;
    if (!cur || typeof cur.weather_code !== 'number') throw new Error('bad reply');
    const temp = typeof cur.temperature_2m === 'number' && Number.isFinite(cur.temperature_2m) ? Math.round(cur.temperature_2m) : null;
    weather.set(key, { tried: now, w: { ...weatherFromCode(cur.weather_code, cur.cloud_cover as number), temp, at: now }, tz: validTz(j.timezone) ? j.timezone : null });
  } catch {
    const old = weather.get(key);
    weather.set(key, { tried: now - FRESH + RETRY, w: old?.w && now - old.w.at < KEEP ? old.w : null, tz: old?.tz ?? null });
  }
}

/**
 * The weather at a place, asking again when it is old. Waits at most a moment for a fresh answer:
 * the banner shouldn't stay empty because the weather service is slow. pending = still asking.
 */
async function weatherAt(lat: number, lon: number): Promise<{ weather: SkyWeather | null; tz: string | null; pending: boolean }> {
  if (!getSettings().skyWeather) return { weather: null, tz: null, pending: false };
  const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  const c = weather.get(key);
  if (!c) {
    const now = Date.now();
    newAsks = newAsks.filter((t) => now - t < 60_000);
    if (newAsks.length >= NEW_PER_MIN) return { weather: null, tz: null, pending: false };
    newAsks.push(now);
  }
  if (!c || Date.now() - c.tried > FRESH) {
    if (!inflight.has(key)) inflight.set(key, fetchWeather(lat, lon, key).finally(() => inflight.delete(key)));
    await Promise.race([inflight.get(key), new Promise((r) => setTimeout(r, 2500))]);
  }
  const now = weather.get(key);
  return { weather: now?.w ?? null, tz: now?.tz ?? null, pending: inflight.has(key) };
}

/** Login-screen sky asks with coordinates, per address (see /api/sky/public). */
const publicCoords = new FailureLimiter(20, 10 * 60_000);

/** For tests. */
export function resetSkyCache(): void {
  publicCoords.reset();
  newAsks = [];
  weather.clear();
  ips.clear();
  names.clear();
}

// ------------------------------------------------------------------ routes

const num = (v: unknown, lim: number) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= lim ? Math.round(n * 100) / 100 : null;
};

type Source = 'device' | 'ip' | 'server';

async function pickPlace(
  req: FastifyRequest<{ Querystring: { lat?: string; lon?: string; ip?: string } }>,
  coords = true,
): Promise<{ place: SkyPlace; source: Source }> {
  if (getSettings().skyViewer) {
    const lat = coords ? num(req.query.lat, 90) : null;
    const lon = coords ? num(req.query.lon, 180) : null;
    // Slow outside services don't hold the banner up: what isn't known in 2.5 s is used next time.
    if (lat !== null && lon !== null) return { place: { name: (await within(nameAt(lat, lon), 2500, null)) ?? '현재 위치', lat, lon, tz: null }, source: 'device' };
    if (req.query.ip === '1') {
      const p = await within(placeOfIp(clientInfo(req).ip), 2500, null);
      if (p) return { place: p, source: 'ip' };
    }
  }
  return { place: serverPlace(), source: 'server' };
}

export async function skyRoutes(app: FastifyInstance) {
  // ?lat=&lon= : the viewer's device; ?ip=1 : guess from their address; nothing : the admin's place.
  app.get<{ Querystring: { lat?: string; lon?: string; ip?: string } }>('/api/sky', { preHandler: requireUser }, async (req) => {
    const { place, source } = await pickPlace(req);
    const { weather, tz, pending } = await weatherAt(place.lat, place.lon);
    // A device's clock already is the viewer's; elsewhere the place's own time zone, if known.
    const out = { ...place, tz: source === 'device' ? null : (place.tz ?? tz) };
    return { place: out, source, viewer: getSettings().skyViewer, weather, pending };
  });

  // The login screen's sky, for people who aren't logged in: the same order as inside (their device, then their
  // address, then the admin's place) when the admin lets viewers' places be used. The admin's place goes out
  // without its name and only to about 10 km. Outside services stay bounded as inside: new weather places are
  // limited per minute, map names once a second, and an address can only ask about itself.
  app.get<{ Querystring: { lat?: string; lon?: string; ip?: string } }>('/api/sky/public', async (req) => {
    // Anyone can ask here, so one address gets only so many places a while (a page asks a few times an hour):
    // past that its coordinates are ignored, and nobody can use up the weather and map lookups everyone shares.
    const ip = clientInfo(req).ip;
    const asksPlace = req.query.lat !== undefined || req.query.lon !== undefined;
    const coords = !asksPlace || !publicCoords.isBlocked(ip);
    if (asksPlace && coords) publicCoords.recordFailure(ip);
    const { place, source } = await pickPlace(req, coords);
    const { weather, tz, pending } = await weatherAt(place.lat, place.lon);
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const out =
      source === 'server'
        ? { name: '', lat: r1(place.lat), lon: r1(place.lon), tz: place.tz ?? tz }
        : { ...place, tz: source === 'device' ? null : (place.tz ?? tz) };
    return { place: out, source, viewer: getSettings().skyViewer, weather, pending };
  });

  // 관리 → 설정 → 하늘 배너: find a town anywhere.
  app.get<{ Querystring: { q?: string } }>('/api/admin/sky/search', { preHandler: requireAdmin }, async (req, reply) => {
    const q = (req.query.q ?? '').trim().slice(0, 60);
    if (!q) return { results: [] };
    try {
      return { results: await searchPlaces(q) };
    } catch {
      return reply.code(502).send({ error: '장소를 찾는 서비스에 닿지 못했어요. 잠시 후 다시 해 주세요.' });
    }
  });
}
