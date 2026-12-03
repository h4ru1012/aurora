// The sky banner's sums: sun and moon from the web code, weather codes from the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moonIllumination, placeOnScreen, sunPos } from '../web/src/lib/sky/astro.ts';
import { weatherFromCode } from '../server/skycities.ts';

const deg = (r: number) => (r * 180) / Math.PI;
const kst = (iso: string) => Date.parse(iso + '+09:00');

test('sun height and direction match the real sky in Korea', () => {
  // Gwangju, early December, about noon: low winter sun, due south.
  const noon = sunPos(kst('2026-12-04T12:30:00'), 35.1595, 126.8526);
  assert.ok(Math.abs(deg(noon.alt) - 32.5) < 2, `alt ${deg(noon.alt)}`);
  assert.ok(Math.abs(deg(noon.az)) < 10, `az ${deg(noon.az)}`);
  // Seoul, midsummer noon: high sun.
  const summer = sunPos(kst('2026-06-21T12:40:00'), 37.5665, 126.978);
  assert.ok(Math.abs(deg(summer.alt) - 75.9) < 2, `alt ${deg(summer.alt)}`);
  // Morning sun is in the east (left, negative), evening sun in the west (right, positive).
  assert.ok(sunPos(kst('2026-12-04T09:00:00'), 35.16, 126.85).az < 0);
  assert.ok(sunPos(kst('2026-12-04T15:00:00'), 35.16, 126.85).az > 0);
  // Night: below the horizon.
  assert.ok(sunPos(kst('2026-12-04T23:00:00'), 35.16, 126.85).alt < 0);
});

test('moon phase and the on-screen path', () => {
  // Early December 2026 sits between last quarter (Dec 1) and new moon (Dec 9): a thin, waning moon.
  const m = moonIllumination(kst('2026-12-04T00:13:00'));
  assert.ok(m.fraction > 0.15 && m.fraction < 0.4, `fraction ${m.fraction}`);
  assert.equal(m.waxing, false);
  // Whatever the real height, the sun stays inside the picture.
  const d = placeOnScreen((t) => sunPos(t, 37.5665, 126.978), kst('2026-06-21T12:40:00'), 2.3);
  const el = Math.asin(d[1]);
  assert.ok(el > 0 && el < 0.22 + 0.42, `el ${el}`);
});

test('weather codes become sky settings', () => {
  assert.equal(weatherFromCode(0, 5).name, '맑음');
  assert.equal(weatherFromCode(3, 100).name, '흐림');
  assert.equal(weatherFromCode(61, 90).rain, 1);
  assert.equal(weatherFromCode(73, 90).snow, 1);
  assert.equal(weatherFromCode(45, 20).fog, 1);
  assert.equal(weatherFromCode(95, 100).name, '뇌우');
  assert.equal(weatherFromCode(2, null).cloud, 0.5);
});
