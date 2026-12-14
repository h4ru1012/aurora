// Where the sun and moon are, and how much of the moon is lit, from the usual low-precision formulas
// (good to a fraction of a degree, plenty for a picture). Azimuths are measured from south, west positive,
// because the banner looks south: west is on the right.

const rad = Math.PI / 180;
const J1970 = 2440588;
const J2000 = 2451545;
const OBL = rad * 23.4397;

const toDays = (ms: number) => ms / 864e5 - 0.5 + J1970 - J2000;
const rightAsc = (l: number, b: number) => Math.atan2(Math.sin(l) * Math.cos(OBL) - Math.tan(b) * Math.sin(OBL), Math.cos(l));
const declin = (l: number, b: number) => Math.asin(Math.sin(b) * Math.cos(OBL) + Math.cos(b) * Math.sin(OBL) * Math.sin(l));
const sidereal = (d: number, lw: number) => rad * (280.16 + 360.9856235 * d) - lw;
const azimuth = (H: number, phi: number, dec: number) => Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
const altitude = (H: number, phi: number, dec: number) => Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));

function sunCoords(d: number) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const L = M + rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + rad * 102.9372 + Math.PI;
  return { dec: declin(L, 0), ra: rightAsc(L, 0) };
}

function moonCoords(d: number) {
  const L = rad * (218.316 + 13.176396 * d);
  const M = rad * (134.963 + 13.064993 * d);
  const F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * Math.sin(M);
  const b = rad * 5.128 * Math.sin(F);
  return { ra: rightAsc(l, b), dec: declin(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

export interface SkyPos {
  /** radians from south, west positive */
  az: number;
  /** radians above the horizon */
  alt: number;
}

export function sunPos(ms: number, lat: number, lon: number): SkyPos {
  const d = toDays(ms);
  const c = sunCoords(d);
  const H = sidereal(d, -rad * lon) - c.ra;
  return { az: azimuth(H, rad * lat, c.dec), alt: altitude(H, rad * lat, c.dec) };
}

export function moonPos(ms: number, lat: number, lon: number): SkyPos {
  const d = toDays(ms);
  const c = moonCoords(d);
  const H = sidereal(d, -rad * lon) - c.ra;
  return { az: azimuth(H, rad * lat, c.dec), alt: altitude(H, rad * lat, c.dec) };
}

/** fraction: 0 new .. 1 full. waxing: lit on the right (northern hemisphere, looking south). */
export function moonIllumination(ms: number): { fraction: number; waxing: boolean } {
  const d = toDays(ms);
  const s = sunCoords(d);
  const m = moonCoords(d);
  const sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(
    Math.cos(s.dec) * Math.sin(s.ra - m.ra),
    Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra),
  );
  return { fraction: (1 + Math.cos(inc)) / 2, waxing: angle < 0 };
}

/**
 * A real position squeezed into the banner, as a direction (x right, y up, -z ahead):
 * the day's rise and set points land just past the left and right edges, and if the day's highest
 * point is above the picture, every height is scaled down so it sits a little under the top edge.
 * PITCH and FOV must match VIEW in renderer.ts.
 */
export const PITCH = 0.45;
export const FOV = 0.44;
export function placeOnScreen(posAt: (ms: number) => SkyPos, ms: number, aspect: number): [number, number, number] {
  let maxOff = 0.3;
  let maxAlt = 0.05;
  for (let k = -144; k <= 144; k += 2) {
    const p = posAt(ms + k * 600_000);
    if (p.alt > -0.02) {
      maxOff = Math.max(maxOff, Math.abs(p.az));
      maxAlt = Math.max(maxAlt, p.alt);
    }
  }
  const azMax = Math.max(0.2, aspect * FOV - 0.1);
  const topEl = PITCH + FOV - 0.13;
  const p = posAt(ms);
  const az = (p.az / maxOff) * azMax * 1.08;
  const el = maxAlt > topEl ? (p.alt * topEl) / maxAlt : p.alt;
  return [Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)];
}
