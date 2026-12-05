// Sky banner end-to-end check (npm run e2e:sky -- <account file> [case numbers, e.g. 1,4]).
// Needs a running test server on 3103 with TRUST_PROXY=127.0.0.1 (E:/claude/.claude/launch.json 'aurora-skytest'),
// and Microsoft Edge installed. Uses the real outside services (weather, map names, IP lookup).
// Each case opens a fresh Edge profile with a given permission / position / time zone / pretend IP,
// logs in with the test account (read from the file, never printed), and records what the banner shows.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = 'http://localhost:3103';
const OUT = path.join(import.meta.dirname, '..', 'data', 'sky-e2e');
fs.mkdirSync(OUT, { recursive: true });
const acct = fs.readFileSync(process.argv[2], 'utf8');
const username = /아이디:\s*(\S+)/.exec(acct)[1];
const password = /비밀번호:\s*(\S+)/.exec(acct)[1];

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function run(c) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    locale: 'ko-KR',
    timezoneId: c.tz ?? 'Asia/Seoul',
    ...(c.geo ? { geolocation: c.geo, permissions: ['geolocation'] } : {}),
    extraHTTPHeaders: c.ip ? { 'x-forwarded-for': c.ip } : {},
  });
  const page = await ctx.newPage();
  if (c.at) await page.clock.setFixedTime(new Date(c.at));
  const asks = [];
  page.on('request', (r) => r.url().includes('/api/sky') && asks.push(r.url().replace(BASE, '')));
  const login = await page.request.post(`${BASE}/api/auth/login`, { data: { username, password }, headers: { origin: BASE } });
  if (!login.ok()) throw new Error(`login ${login.status()}`);
  if (c.viewer !== undefined) await page.request.patch(`${BASE}/api/admin/settings`, { data: { skyViewer: c.viewer }, headers: { origin: BASE } });
  await page.goto(`${BASE}/files`);
  // Wait for the viewer's own sky (or the server's when there is none).
  await page.waitForFunction(() => /·/.test(document.querySelector('[aria-label="하늘"] .anim-rise div')?.textContent ?? ''), null, { timeout: 20_000 });
  await page.waitForTimeout(c.wait ?? 2500);
  const when = await page.locator('[aria-label="하늘"] .anim-rise div').first().textContent();
  const greet = await page.locator('[aria-label="하늘"] .anim-rise p').first().textContent();
  const last = asks.at(-1);
  const api = last ? await (await page.request.get(BASE + last)).json() : null;
  await page.locator('[aria-label="하늘"]').screenshot({ path: path.join(OUT, `${c.id}.png`) });
  await ctx.close();
  return { id: c.id, asks, source: api?.source, place: api?.place, weather: api?.weather && `${api.weather.name} ${api.weather.temp}°C`, when, greet };
}

const ONLY = process.argv[3]?.split(',');
const cases0 = [
  { id: '1-device-sydney', geo: { latitude: -33.8688, longitude: 151.2093 }, tz: 'Australia/Sydney' },
  { id: '2-device-paris', geo: { latitude: 48.8566, longitude: 2.3522 }, tz: 'Europe/Paris' },
  { id: '3-device-damyang', geo: { latitude: 35.3211, longitude: 126.9881 } },
  { id: '4-denied-ip-google-dns', ip: '8.8.8.8' },
  { id: '5-denied-ip-kt-dns', ip: '168.126.63.1' },
  { id: '6-denied-ip-japan', ip: '133.242.0.3' },
  { id: '7-denied-private-ip' },
  { id: '8-viewer-off', geo: { latitude: 48.8566, longitude: 2.3522 }, viewer: false },
  // The southern sky at fixed moments (Sydney local noon and night), drawn on the device's clock.
  { id: '9-sydney-noon', geo: { latitude: -33.8688, longitude: 151.2093 }, tz: 'Australia/Sydney', at: '2026-12-05T12:00:00+11:00', wait: 6000, viewer: true },
  { id: '10-sydney-night', geo: { latitude: -33.8688, longitude: 151.2093 }, tz: 'Australia/Sydney', at: '2026-12-05T22:30:00+11:00', wait: 6000, viewer: true },
  { id: '11-seoul-noon-compare', geo: { latitude: 37.5665, longitude: 126.978 }, at: '2026-12-05T12:00:00+09:00', wait: 6000, viewer: true },
];

const cases = ONLY ? cases0.filter((c) => ONLY.some((o) => c.id.startsWith(o + '-'))) : cases0;
const results = [];
for (const c of cases) {
  try {
    results.push(await run(c));
  } catch (e) {
    results.push({ id: c.id, error: String(e.message ?? e) });
  }
  // The map-name service allows one ask a second.
  await new Promise((r) => setTimeout(r, 1300));
}
// Leave the setting as it was.
{
  const ctx = await browser.newContext();
  await ctx.request.post(`${BASE}/api/auth/login`, { data: { username, password }, headers: { origin: BASE } });
  await ctx.request.patch(`${BASE}/api/admin/settings`, { data: { skyViewer: true }, headers: { origin: BASE } });
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
