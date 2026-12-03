// "새 버전이 나왔어요": asks the public image registry (ghcr.io) which versions exist, so the 최고관리자
// can be told when there is a newer one. Only the list of image tags is fetched; nothing about this site is sent.
// The server asks by itself on every hour (1:00, 2:00, …; startUpdateChecks), so a new version shows up by the next hour.
import { appVersion, config } from './config.ts';
import { getSettings } from './settings.ts';

const OK_TTL = 60 * 60_000; // a found answer counts as current this long (it is asked for again on every hour)
const FAIL_TTL = 30 * 60_000; // a failed check is tried again after 30 minutes

export interface UpdateInfo {
  /** 관리 → 설정 → 새 버전 확인 */
  enabled: boolean;
  current: string;
  /** Newest released version (x.y.z), null until a check worked. */
  latest: string | null;
  newer: boolean;
  checkedAt: number | null;
  /** The last check failed (no internet, registry down). */
  failed: boolean;
}

let cache: { latest: string | null; at: number; failed: boolean } | null = null;
let running: Promise<void> | null = null;

const parse = (v: string) => (/^(\d+)\.(\d+)\.(\d+)$/.exec(v) ?? []).slice(1).map(Number);

/** -1 / 0 / 1 for plain x.y.z versions. */
export function compareVersions(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** The newest x.y.z tag of the image (latest, 1, sha-… are skipped). */
async function fetchLatest(): Promise<string | null> {
  const reg = config.updateRegistry;
  const image = config.updateImage;
  const signal = AbortSignal.timeout(8000);
  // Public images still want a (free, anonymous) pull token.
  const t = await fetch(`${reg}/token?scope=repository:${image}:pull`, { signal });
  if (!t.ok) throw new Error(`token ${t.status}`);
  const { token } = (await t.json()) as { token?: string };
  const r = await fetch(`${reg}/v2/${image}/tags/list?n=1000`, { signal, headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!r.ok) throw new Error(`tags ${r.status}`);
  const { tags } = (await r.json()) as { tags?: unknown };
  const versions = (Array.isArray(tags) ? tags : []).filter((v): v is string => typeof v === 'string' && parse(v).length === 3);
  return versions.sort(compareVersions).at(-1) ?? null;
}

function check(): Promise<void> {
  running ??= fetchLatest()
    .then((latest) => void (cache = { latest, at: Date.now(), failed: false }))
    .catch(() => void (cache = { latest: cache?.latest ?? null, at: Date.now(), failed: true }))
    .finally(() => (running = null));
  return running;
}

/** Time until the next hh:00 (server time zone). */
export function msToNextHour(now = new Date()): number {
  const next = new Date(now);
  next.setMinutes(60, 0, 0); // rolls over into the next hour
  return next.getTime() - now.getTime();
}

/** From start: ask in a moment (the network may still be coming up), then on every hour, while 새 버전 알림 is on. */
export function startUpdateChecks(): void {
  const tick = () => {
    // Not again when someone asked a moment ago (지금 다시 확인, or the check right after start).
    const age = cache ? Date.now() - cache.at : Infinity;
    if (getSettings().updateCheck && age > 2 * 60_000) void check();
  };
  const onTheHour = () => {
    tick();
    setTimeout(onTheHour, msToNextHour()).unref();
  };
  setTimeout(tick, 15_000).unref();
  setTimeout(onTheHour, msToNextHour()).unref();
}

/** What the 최고관리자 sees. Asks right away when there is no recent answer (just turned on) or `fresh` is asked for. */
export async function updateInfo(fresh = false): Promise<UpdateInfo> {
  const enabled = getSettings().updateCheck;
  if (enabled) {
    const age = cache ? Date.now() - cache.at : Infinity;
    if (fresh) {
      // "지금 다시 확인" asks now: a check already under way (the hourly one) may have started before the new version was out.
      if (running) await running;
      await check();
    } else if (age > (cache?.failed ? FAIL_TTL : OK_TTL)) await check();
  }
  const latest = enabled ? (cache?.latest ?? null) : null;
  return {
    enabled,
    current: appVersion,
    latest,
    newer: !!latest && compareVersions(latest, appVersion) > 0,
    checkedAt: enabled ? (cache?.at ?? null) : null,
    failed: enabled && !!cache?.failed,
  };
}
