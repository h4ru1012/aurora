// The sky, in three passes (see renderer.ts), like a phone's weather screen but worked out from the real sky:
//  1. SKY   — air scattering (Rayleigh + Mie + ozone) for this sun and moon. Smooth, so drawn at half size and only
//             once a minute or when the size changes.
//  2. CLOUD — a real layer of cloud, a kilometre or more thick, marched through per pixel: lit by the sun (or the
//             moon) through its own thickness, with a bright silver edge toward the light, darker bases and far
//             clouds fading into the haze. Drawn every frame, smaller than the screen (clouds are soft).
//  3. FRAME — on screen at full sharpness: the sky and clouds put together, the sun with its glow and rays,
//             the moon with its phase, twinkling stars and the odd shooting star, the aurora on clear nights,
//             lightning in a thunderstorm, drifting fog, and rain and snow in layers of depth.
// Noise comes from a 256x256 texture (renderer.ts makes it) instead of being worked out, which is what makes
// marching through clouds affordable 60 times a second.
// Values passed between passes are light already multiplied by the exposure, stored as sqrt(x / 4).

const COMMON = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;   // older phones: a little coarser, but still a sky
#endif
#define PI 3.14159265
uniform vec2 uRes;
uniform vec2 uView;        // x: how high the middle of the picture looks (radians), y: half the picture's height
uniform float uTime;
uniform sampler2D uNoise;

/** The direction a pixel looks in. Angle based (like a panorama photo), so the sun and moon stay round. */
vec3 viewDir(vec2 frag, out float px){
  vec2 uv = (frag - 0.5 * uRes) / (0.5 * uRes.y);
  float el = uView.x + uv.y * uView.y;
  float az = uv.x * uView.y / cos(el);
  px = uView.y / (0.5 * uRes.y);
  return vec3(cos(el) * sin(az), sin(el), -cos(el) * cos(az));
}
/** Where a direction lands on the picture, 0..1 (outside when off screen). */
vec2 onScreen(vec3 d){
  float el = asin(clamp(d.y, -1.0, 1.0));
  float az = atan(d.x, -d.z);
  vec2 uv = vec2(az * cos(el), el - uView.x) / uView.y;
  return (uv * 0.5 * uRes.y + 0.5 * uRes) / uRes;
}
vec3 dec(vec3 c){ return c * c * 4.0; }
vec3 enc(vec3 c){ return sqrt(clamp(c / 4.0, 0.0, 1.0)); }

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
/** Smooth noise from the texture: 2D, and 3D (slices offset by (37, 17), the G channel holds the next slice). */
float noise2(vec2 p){ return texture2D(uNoise, (p + 0.5) / 256.0).x; }
float noise3(vec3 x){
  vec3 p = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  vec2 uv = mod(p.xy + vec2(37.0, 17.0) * p.z, 256.0) + f.xy;
  vec2 rg = texture2D(uNoise, (uv + 0.5) / 256.0).yx;
  return mix(rg.x, rg.y, f.z);
}
float fbm2(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return v; }
float hg(float mu, float g){ float gg = g * g; return (1.0 - gg) / (4.0 * PI * pow(1.0 + gg - 2.0 * g * mu, 1.5)); }
`;

// ------------------------------------------------------------------ 1. sky

export const SKY_FRAG = `${COMMON}
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uMoonUp;
uniform float uNight;
uniform float uExposure;
uniform float uCloud;
uniform float uRain;

const float R_PLANET = 6371e3;
const float R_ATMOS = 6471e3;
const vec3 K_RLH = vec3(5.5e-6, 13.0e-6, 22.4e-6);
const float K_MIE = 5e-6;
const vec3 K_OZO = vec3(0.650e-6, 1.881e-6, 0.085e-6);
const float SH_RLH = 8e3;
const float SH_MIE = 1.2e3;
const float G_MIE = 0.76;
const vec3 EYE = vec3(0.0, R_PLANET + 500.0, 0.0);

float ozone(float h){ return max(0.0, 1.0 - abs(h - 25e3) / 15e3); }
vec2 rsi(vec3 r0, vec3 rd, float sr){
  float a = dot(rd, rd), b = 2.0 * dot(rd, r0), c = dot(r0, r0) - sr * sr;
  float d = b * b - 4.0 * a * c;
  if (d < 0.0) return vec2(1e5, -1e5);
  return vec2((-b - sqrt(d)) / (2.0 * a), (-b + sqrt(d)) / (2.0 * a));
}
vec3 extinction(float odR, float odM, float odO){ return exp(-(K_RLH * odR + K_MIE * 1.1 * odM + K_OZO * odO)); }
vec3 atmosphere(vec3 r, vec3 pSun, float iSun){
  vec2 p = rsi(EYE, r, R_ATMOS);
  if (p.x > p.y) return vec3(0.0);
  vec2 pp = rsi(EYE, r, R_PLANET);
  if (pp.x > 0.0) p.y = min(p.y, pp.x);
  float iStep = (p.y - max(p.x, 0.0)) / 16.0;
  float iT = max(p.x, 0.0);
  vec3 tR = vec3(0.0), tM = vec3(0.0);
  float odR = 0.0, odM = 0.0, odO = 0.0;
  float mu = dot(r, pSun), mumu = mu * mu, gg = G_MIE * G_MIE;
  float pR = 3.0 / (16.0 * PI) * (1.0 + mumu);
  float pM = 3.0 / (8.0 * PI) * ((1.0 - gg) * (mumu + 1.0)) / (pow(1.0 + gg - 2.0 * mu * G_MIE, 1.5) * (2.0 + gg));
  for (int i = 0; i < 16; i++) {
    vec3 ip = EYE + r * (iT + iStep * 0.5);
    float ih = length(ip) - R_PLANET;
    float sR = exp(-ih / SH_RLH) * iStep;
    float sM = exp(-ih / SH_MIE) * iStep;
    odR += sR; odM += sM; odO += ozone(ih) * iStep;
    float jStep = rsi(ip, pSun, R_ATMOS).y / 8.0;
    float jT = 0.0, jR = 0.0, jM = 0.0, jO = 0.0;
    for (int j = 0; j < 8; j++) {
      vec3 jp = ip + pSun * (jT + jStep * 0.5);
      float jh = length(jp) - R_PLANET;
      jR += exp(-jh / SH_RLH) * jStep;
      jM += exp(-jh / SH_MIE) * jStep;
      jO += ozone(jh) * jStep;
      jT += jStep;
    }
    vec3 att = extinction(odR + jR, odM + jM, odO + jO);
    tR += sR * att; tM += sM * att;
    iT += iStep;
  }
  vec3 single = iSun * (pR * K_RLH * tR + pM * K_MIE * tM);
  return single + iSun * K_RLH * tR * 0.04;   // a stand-in for light that bounced more than once
}

void main(){
  float px;
  vec3 rd = viewDir(gl_FragCoord.xy, px);
  rd.y = max(rd.y, 0.004);
  rd = normalize(rd);
  vec3 sky = atmosphere(rd, uSunDir, 22.0);
  if (uMoonUp > 0.0) sky += atmosphere(rd, uMoonDir, 22.0 * 0.0035) * uMoonUp;
  sky += vec3(0.0006, 0.0011, 0.0028) * uNight;
  // Under a grey or rainy sky the blue behind the clouds goes grey too.
  float grey = clamp((uCloud - 0.6) / 0.4, 0.0, 1.0) * 0.55 + uRain * 0.3;
  float lum = dot(sky, vec3(0.3, 0.59, 0.11));
  sky = mix(sky, vec3(lum) * mix(1.0, 0.75, uRain), clamp(grey, 0.0, 0.8));
  // A whisper of noise so the 8-bit picture has no steps in smooth twilight gradients.
  gl_FragColor = vec4(enc(sky * uExposure) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`;

// ------------------------------------------------------------------ 2. clouds

export const CLOUD_FRAG = `${COMMON}
uniform sampler2D uSky;
uniform vec3 uLightDir;    // the sun, or the moon at night
uniform vec3 uLightCol;    // its light on the clouds (before the exposure)
uniform float uExposure;
uniform float uCover;      // 0 clear .. 1 overcast
uniform float uRain;
uniform float uSnow;
uniform float uAurora;     // 0..1, clear nights only
uniform vec2 uWind;        // km per second, east and north
uniform float uSteps;      // steps through the cloud layer (fewer on slower devices, more for a still picture)

float cBase, cTop;

/** How thick the cloud is at p (km; y up). lite: the shape only, for the light's way out. */
float density(vec3 p, bool lite){
  float h = (p.y - cBase) / (cTop - cBase);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  // Seen from below, far clouds pile up along the horizon while the sky overhead covers so little ground that a
  // few big clouds leave it empty. With few clouds, the near ones come in smaller and a little more often, so they
  // spread over the whole sky (a gentle cheat on perspective, like a phone's weather screen).
  float away = length(p.xz);
  float few = 1.0 - smoothstep(0.35, 0.8, uCover);
  float zoom = 1.0 + 1.4 * few * (1.0 - smoothstep(2.0, 9.0, away));
  vec3 q = p * 0.55 * zoom + vec3(uWind.x, 0.0, -uWind.y) * uTime * 0.55;
  // Big shapes: two octaves, made to swell and change as they go.
  float s = noise3(q * 0.5 + vec3(0.0, uTime * 0.004, 0.0)) * 0.6 + noise3(q * 1.25 - vec3(uTime * 0.01, 0.0, 0.0)) * 0.4;
  float cov = mix(0.9, 0.2, pow(uCover, 0.8));
  cov += few * (0.16 * smoothstep(4.0, 18.0, away) - 0.1 * (1.0 - smoothstep(2.0, 8.0, away)));
  // Broken cloud (heaps): flat bottoms, rounded tops.
  float g = smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.45, h);
  // Below about 10% there are no clouds at all (no stray scraps to glow next to the sun or moon).
  float dc = (s - cov) / (1.0 - cov) * g * smoothstep(0.06, 0.25, uCover);
  // A closed grey layer (stratocumulus): lumpy cells whose thick middles hang lower and darker, with thin,
  // brighter seams between them where the light from above comes through. Blended in as the sky closes.
  float oc = smoothstep(0.6, 1.0, uCover);
  float lumps = noise3(q * 0.85 + vec3(0.0, uTime * 0.005, 0.0)) * 0.6 + noise3(q * 2.0 - vec3(uTime * 0.012, 0.0, 0.0)) * 0.4;
  float cell = smoothstep(0.36, 0.64, lumps);
  float hb = h + (0.5 - lumps) * 0.5;
  float go = smoothstep(0.0, 0.18, hb) * smoothstep(1.0, 0.55, hb);
  float thin = go * 0.008 * oc;
  float d = mix(dc, max(dc * 0.6, go * (0.008 + 0.42 * cell * cell)), oc);
  if (d <= 0.0) return 0.0;
  if (lite) return d;
  // Fine billows eat into the edges (and wander on their own); a closed layer keeps its thin seams.
  vec3 r = q * 3.4 + vec3(0.0, -uTime * 0.02, uTime * 0.015);
  float det = noise3(r) * 0.55 + noise3(r * 2.4) * 0.3 + noise3(r * 5.3) * 0.15;
  d -= (1.0 - d) * det * mix(0.62, 0.35, oc);
  d = max(d, thin);
  d *= smoothstep(0.0, 0.06, d);   // tiny scraps fade out instead of sparkling
  return clamp(d * 2.6, 0.0, 1.0);
}

// ---------- aurora (behind the clouds) ----------
mat2 mm2(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
const mat2 M2 = mat2(0.95534, 0.29552, -0.29552, 0.95534);
float tri(float x){ return clamp(abs(fract(x) - 0.5), 0.01, 0.49); }
vec2 tri2(vec2 p){ return vec2(tri(p.x) + tri(p.y), tri(p.y + tri(p.x))); }
float triNoise2d(vec2 p, float spd){
  float z = 1.8, z2 = 2.5, rz = 0.0;
  p *= mm2(p.x * 0.06);
  vec2 bp = p;
  for (int i = 0; i < 5; i++) {
    vec2 dg = tri2(bp * 1.85) * 0.75;
    dg *= mm2(uTime * spd);
    p -= dg / z2;
    bp *= 1.3; z2 *= 0.45; z *= 0.42;
    p *= 1.21 + (rz - 1.0) * 0.02;
    rz += tri(p.x + tri(p.y)) * z;
    p *= -M2;
  }
  return clamp(1.0 / pow(rz * 29.0, 1.3), 0.0, 0.55);
}
vec4 aurora(vec3 rd){
  vec3 ro = vec3(0.0, 0.0, -6.7);
  vec4 col = vec4(0.0), avg = vec4(0.0);
  for (int k = 0; k < 32; k++) {
    float i = float(k) * 1.25;
    float pt = ((0.8 + pow(i, 1.4) * 0.002) - ro.y) / (rd.y * 2.0 + 0.4);
    vec3 bpos = ro + pt * rd;
    float rzt = triNoise2d(bpos.zx, 0.06);
    vec3 c = mix(vec3(0.18, 0.95, 0.55), vec3(0.55, 0.25, 0.75), smoothstep(14.0, 38.0, i));
    avg = mix(avg, vec4(c * rzt, rzt), 0.5);
    col += avg * exp2(-i * 0.07 - 2.5) * smoothstep(0.0, 5.0, i) * 1.25;
  }
  col *= clamp(rd.y * 6.0, 0.0, 1.0);
  return col * 1.6;
}

void main(){
  float px;
  vec3 rd = viewDir(gl_FragCoord.xy, px);
  vec2 suv = gl_FragCoord.xy / uRes;
  vec3 skyHere = dec(texture2D(uSky, suv).rgb);
  vec3 skyTop = dec(texture2D(uSky, vec2(0.5, 0.97)).rgb);
  vec3 skyLow = dec(texture2D(uSky, vec2(suv.x, 0.03)).rgb);
  vec3 col = vec3(0.0);
  float T = 1.0;

  if (uAurora > 0.0) col += smoothstep(0.0, 1.5, aurora(rd)).rgb * 0.028 * uAurora * uExposure * smoothstep(0.6, 0.08, rd.y);

  cBase = mix(1.4, 0.7, max(uRain, uSnow));
  cTop = cBase + mix(0.9, 2.0, uCover) + 1.4 * max(uRain, uSnow);
  if (rd.y > 0.012) {
    float far = 38.0;
    float t0 = cBase / rd.y;
    float t1 = min(cTop / rd.y, far);
    if (t0 < far) {
      const int N = 64;
      float dt = (t1 - t0) / uSteps;
      // Interleaved gradient noise: an even spread of starting points that smooths out when scaled up.
      float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float t = t0 + dt * ign;
      float mu = dot(rd, uLightDir);
      // Forward scattering makes the silver edge toward the light; a little back scattering lights the rest.
      float phase = mix(hg(mu, 0.7), hg(mu, -0.25), 0.45) * 4.0 * PI;
      vec3 sun = uLightCol * uExposure;
      float wet = max(uRain, uSnow * 0.5);
      for (int i = 0; i < N; i++) {
        if (float(i) >= uSteps) break;
        vec3 p = rd * t;
        float d = density(p, false);
        if (d > 0.003) {
          // The light's way out of the cloud toward the sun: three steps, each longer.
          float od = 0.0;
          vec3 lp = p;
          float ls = 0.12;
          for (int j = 0; j < 3; j++) {
            lp += uLightDir * ls;
            od += density(lp, true) * ls;
            ls *= 2.2;
          }
          float ext = d * 18.0;
          float h = clamp((p.y - cBase) / (cTop - cBase), 0.0, 1.0);
          float beer = exp(-od * 11.0);
          float powder = 1.0 - exp(-ext * 0.25);   // edges facing away from the light stay darker
          vec3 lit = sun * (beer * phase * (0.35 + 0.65 * powder) + 0.06 * beer);
          vec3 amb = mix(skyLow * 0.7, skyTop * 1.2, h) * mix(0.28, 1.0, pow(h, 1.6));
          vec3 S = lit * mix(1.0, 0.25, wet) + amb * mix(1.0, 0.62, wet);
          float Ts = exp(-ext * dt);
          col += T * (1.0 - Ts) * S;
          T *= Ts;
          if (T < 0.015) break;
        }
        t += dt;
      }
      // Far clouds fade into the haze over the horizon.
      float haze = smoothstep(4.0, far, t0);
      col = mix(col, skyHere * (1.0 - T), haze * 0.9);
      T = mix(T, 1.0, haze * haze * 0.6);
    }
  }
  gl_FragColor = vec4(enc(col) + (hash(gl_FragCoord.xy + 3.1) - 0.5) / 255.0, 1.0 - T);
}
`;

// ------------------------------------------------------------------ 3. on screen

export const FRAME_FRAG = `${COMMON}
uniform sampler2D uSky;
uniform sampler2D uClouds;
uniform vec2 uCloudTexel;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uMoonDir;
uniform float uMoonUp;
uniform float uPhase;      // moon terminator: -1 full, 0 half, near 1 thin crescent
uniform vec2 uMoonTilt;    // on the moon's face (right, up): the way toward the sun, so the lit side faces it
uniform float uNight;
uniform float uExposure;
uniform float uCloud;
uniform float uRain;
uniform float uSnow;
uniform float uFog;
uniform float uThunder;
uniform float uStars;      // 0..1: how clear the night is

vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

vec3 stars(vec3 rd, float px){
  vec3 col = vec3(0.0);
  for (int l = 0; l < 3; l++) {
    float sc = 120.0 + float(l) * 110.0;
    vec3 p = rd * sc;
    vec3 c = floor(p);
    vec3 f = fract(p) - 0.5;
    float h = hash3(c);
    if (h > 0.988) {
      vec3 o = vec3(hash3(c + 1.7), hash3(c + 3.1), hash3(c + 5.3)) - 0.5;
      float d = length(f - o * 0.6) / sc;
      float b = exp(-pow(d / (px * 0.9), 2.0));
      float mag = pow((h - 0.988) / 0.012, 3.0);
      float tw = hash3(c + 4.4);
      mag *= 0.62 + 0.38 * sin(uTime * (1.2 + tw * 5.0) + h * 300.0) * sin(uTime * (0.7 + tw * 2.0) + tw * 50.0);
      col += b * mag * mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.84, 1.0), hash3(c + 9.0)) * 2.4;
    }
  }
  // The Milky Way: a faint band with dark lanes.
  vec3 n = normalize(vec3(0.35, 0.55, 0.76));
  float d = dot(rd, n);
  float band = exp(-d * d * 18.0);
  float az = atan(rd.x, -rd.z);
  float dust = fbm2(vec2(az * 4.0, rd.y * 8.0) + 7.0);
  float lanes = smoothstep(0.5, 0.75, fbm2(vec2(az * 11.0, rd.y * 20.0) + 3.0));
  col += band * (0.018 * dust + 0.006) * vec3(0.78, 0.8, 1.0) * (1.0 - 0.45 * lanes);
  return col;
}

/**
 * Shooting stars: three independent timers (so several can come close together), each sometimes sending one
 * across the upper sky. The clearer the night, the more often; a bright head with a fading tail.
 */
vec3 meteor(vec2 p, float aspect, float k, float chance){
  float period = 3.1 + k * 1.37;
  float tt = uTime + k * 11.3;
  float slot = floor(tt / period);
  if (hash(vec2(slot, 3.7 + k)) > chance) return vec3(0.0);
  float life = 0.55 + 0.5 * hash(vec2(slot, 6.1 + k));
  float age = (tt - slot * period - hash(vec2(slot, 9.1 + k)) * (period - life)) / life;
  if (age < 0.0 || age > 1.0) return vec3(0.0);
  vec2 a = vec2(hash(vec2(slot, 1.3 + k)) * aspect, 0.5 + 0.45 * hash(vec2(slot, 5.9 + k)));
  vec2 dir = normalize(vec2(mix(-1.0, 1.0, step(0.5, hash(vec2(slot, 8.8 + k)))) * (0.6 + 0.5 * hash(vec2(slot, 2.2 + k))), -0.5));
  vec2 head = a + dir * age * (0.35 + 0.25 * hash(vec2(slot, 4.4 + k)));
  vec2 rel = p - head;
  float along = dot(rel, -dir);
  float across = abs(dot(rel, vec2(-dir.y, dir.x)));
  float tail = 0.12 + 0.1 * hash(vec2(slot, 7.7 + k));
  float s = step(0.0, along) * pow(1.0 - clamp(along / tail, 0.0, 1.0), 2.0) * exp(-across * across / 0.0000035);
  s += exp(-dot(rel, rel) / 0.000012) * 0.8;   // the bright head
  float bright = 0.8 + 0.8 * hash(vec2(slot, 0.7 + k));
  return vec3(0.9, 0.95, 1.0) * s * sin(age * PI) * bright * 1.6;
}

void main(){
  float px;
  vec3 rd = viewDir(gl_FragCoord.xy, px);
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 sp = gl_FragCoord.xy / uRes.y;           // screen units, 1 = the picture's height
  // Rain and snow keep the same size on a short wide banner as on a tall panel.
  vec2 wp = gl_FragCoord.xy / max(uRes.y, uRes.x * 0.55);
  float aspect = uRes.x / uRes.y;
  vec3 sky = dec(texture2D(uSky, suv).rgb);

  // ---- behind the clouds: sun disk, stars, the moon ----
  float mu = dot(rd, uSunDir);
  float sd = acos(clamp(mu, -1.0, 1.0));
  float sunR = 0.026;
  float disk = 1.0 - smoothstep(sunR - px * 1.5, sunR + px * 1.5, sd);
  float limb = sqrt(max(1.0 - pow(sd / sunR, 2.0), 0.0));
  vec3 sun = uSunCol * uExposure;
  sky += sun * 40.0 * disk * (0.55 + 0.45 * limb) * (1.0 - smoothstep(0.75, 1.0, uCloud) * 0.9);
  sky += sun * (0.9 * pow(max(mu, 0.0), 2500.0) + 0.3 * pow(max(mu, 0.0), 400.0) + 0.04 * pow(max(mu, 0.0), 60.0));

  if (uNight > 0.0) {
    float hz = smoothstep(-0.01, 0.12, rd.y);
    // Stars and shooting stars go on after the moon, so none shine through its dark part.
    vec3 night = stars(rd, px) * uNight * hz * 0.5 * uExposure * uStars;
    // About one every two or three seconds on a clear night, rarer as clouds come in.
    float chance = 0.75 * smoothstep(0.15, 0.95, uStars);
    for (int k = 0; k < 3; k++) night += meteor(sp, aspect, float(k), chance) * uNight * uStars;
    float mm = dot(rd, uMoonDir);
    float md = acos(clamp(mm, -1.0, 1.0));
    float moonR = 0.03;
    float mshape = 1.0 - smoothstep(moonR - px * 1.5, moonR + px * 1.5, md);
    float mdisk = mshape * uMoonUp;
    if (mdisk > 0.0) {
      vec3 local = rd - uMoonDir * mm;
      vec3 mRight = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
      vec3 mUp = cross(mRight, uMoonDir);
      vec2 q = vec2(dot(local, mRight), dot(local, mUp)) / moonR;
      float maria = fbm2(q * 9.0 + 30.0);
      // Turn the face so +x points at the sun (worked out from where the sun and moon really are, for this
      // place and time): the lit side faces the sun and the terminator tilts as it does in the real sky.
      vec2 qs = vec2(dot(q, uMoonTilt), dot(q, vec2(-uMoonTilt.y, uMoonTilt.x)));
      float xt = uPhase * sqrt(max(1.0 - qs.y * qs.y, 0.0));
      float lit = smoothstep(xt - 0.05, xt + 0.05, qs.x);
      float rim = sqrt(max(1.0 - dot(q, q), 0.0));
      vec3 bright = vec3(0.93, 0.91, 0.84) * (0.62 + 0.45 * maria) * (0.75 + 0.25 * rim) * 0.9 * uExposure;
      vec3 earthshine = sky * 0.85 + vec3(0.006, 0.007, 0.009) * (0.8 + 0.4 * maria) * uExposure;
      sky = mix(sky, mix(earthshine, bright, lit), mdisk);
    }
    sky += night * (1.0 - mshape * step(0.001, uMoonUp));
    float moonLight = clamp((1.0 - uPhase) * 0.5, 0.05, 1.0);
    sky += vec3(0.75, 0.78, 0.85) * (0.05 * pow(max(mm, 0.0), 160.0) + 0.006 * pow(max(mm, 0.0), 50.0)) * uMoonUp * moonLight * uExposure;
  }

  // ---- the clouds, smoothed while scaled up ----
  vec2 o = uCloudTexel * 0.75;
  vec4 c = 0.25 * (texture2D(uClouds, suv + vec2(-o.x, -o.y)) + texture2D(uClouds, suv + vec2(o.x, -o.y))
                 + texture2D(uClouds, suv + vec2(-o.x, o.y)) + texture2D(uClouds, suv + vec2(o.x, o.y)));
  vec3 col = sky * (1.0 - c.a) + dec(c.rgb);

  // ---- in front: the sun's glare and rays, dimmed by whatever cloud is in front of it ----
  vec2 sunUV = onScreen(uSunDir);
  float inside = step(0.0, sunUV.x) * step(sunUV.x, 1.0) * step(0.0, sunUV.y) * step(sunUV.y, 1.0);
  float sunVis = mix(1.0 - uCloud * 0.85, 1.0 - texture2D(uClouds, clamp(sunUV, 0.0, 1.0)).a, inside);
  sunVis *= smoothstep(-0.04, 0.02, uSunDir.y);
  vec3 toSun = rd - uSunDir * mu;
  float ang = atan(dot(toSun, vec3(uSunDir.z, 0.0, -uSunDir.x)), toSun.y);
  float rays = 0.55 + 0.45 * noise2(vec2(ang * 9.0 + 40.0, uTime * 0.08)) * noise2(vec2(ang * 23.0, uTime * 0.05 + 9.0));
  col += sun * sunVis * (0.16 * pow(max(mu, 0.0), 160.0) + 0.05 * pow(max(mu, 0.0), 30.0) * (0.5 + 0.8 * rays) + 0.012 * pow(max(mu, 0.0), 6.0));

  // ---- lightning: a flash inside the clouds, now and then twice ----
  if (uThunder > 0.0) {
    float slot = floor(uTime / 4.5);
    float hh = hash(vec2(slot, 7.7));
    float at = uTime - slot * 4.5 - hash(vec2(slot, 2.9)) * 3.0;
    float f = hh > 0.35 && at > 0.0 ? exp(-at * 14.0) + 0.7 * exp(-max(at - 0.16, 0.0) * 16.0) * step(0.16, at) : 0.0;
    vec2 bolt = vec2(hash(vec2(slot, 4.4)) * aspect, 0.55 + 0.35 * hash(vec2(slot, 8.8)));
    float near = exp(-dot(sp - bolt, sp - bolt) * 3.0);
    col += vec3(0.75, 0.8, 1.0) * f * uThunder * (0.12 + c.a * (0.25 + 1.4 * near)) * 2.2;
  }

  // ---- fog: a milky veil over everything, thickest low down, with soft banks drifting through it ----
  if (uFog > 0.0) {
    // Fog is lit like the low sky, a little brighter, and goes dark grey at night.
    vec3 low = dec(texture2D(uSky, vec2(suv.x, 0.06)).rgb);
    vec3 fogCol = mix(low * 1.35 + vec3(0.03) * uExposure, vec3(0.78, 0.8, 0.82) * uExposure * mix(0.95, 0.012, uNight), 0.45);
    // Three layers at different heights and speeds (the near, low one fastest), their shapes curling as they go.
    float banks = 0.0;
    for (int l = 0; l < 3; l++) {
      float fl = float(l);
      vec2 q = vec2(sp.x * (1.1 + fl * 0.6) + uTime * (0.045 - fl * 0.012) + fl * 7.3, sp.y * (2.4 + fl * 1.3) + fl * 3.1);
      vec2 warp = vec2(fbm2(q * 1.4 + vec2(uTime * 0.02, 0.0)), fbm2(q * 1.4 + vec2(5.2, uTime * 0.015)));
      float b = smoothstep(0.32, 0.72, fbm2(q * 2.3 + warp * 1.6));
      float band = smoothstep(0.95 - fl * 0.12, 0.05 + fl * 0.1, sp.y);   // each layer sits lower than the one behind
      banks += b * band * (0.55 - fl * 0.13);
    }
    float veil = mix(0.42, 0.82, smoothstep(0.95, 0.0, sp.y));
    float f = clamp((veil + banks * 0.75) * uFog, 0.0, 0.95);
    col = mix(col, fogCol * (0.84 + 0.34 * banks), f);
    // The sun is a pale disc glowing through it.
    col += sun * sunVis * uFog * (0.6 * pow(max(mu, 0.0), 900.0) + 0.08 * pow(max(mu, 0.0), 12.0));
  }

  // ---- rain: four sheets of streaks, near ones longer, wider, brighter and faster ----
  if (uRain > 0.0) {
    float tilt = -0.16;
    vec2 rp0 = vec2(wp.x + wp.y * tilt, wp.y);
    vec3 rainCol = mix(vec3(0.75, 0.8, 0.88), vec3(0.32, 0.36, 0.45), uNight) * uExposure * mix(0.55, 0.06, uNight);
    for (int l = 0; l < 4; l++) {
      float fl = float(l);
      float z = 1.0 + fl * 0.85;                       // 1 = nearest
      vec2 cells = vec2(34.0, 3.2) * z;
      vec2 q = rp0 * cells + vec2(fl * 13.7, uTime * (3.4 / z + 0.8) * cells.y);
      vec2 cell = floor(q);
      vec2 f = fract(q);
      float h = hash(cell + fl * 31.0);
      if (h < 0.42 * uRain + 0.08) {
        float x0 = 0.2 + 0.6 * hash(cell + 1.7);
        float len = 0.35 + 0.45 * hash(cell + 2.3);
        float y0 = hash(cell + 4.1) * (1.0 - len);
        float wpx = (1.0 / z + 0.3);                    // width in pixels
        float cellW = max(uRes.y, uRes.x * 0.55) / cells.x;
        float dx = abs(f.x - x0) * cellW / wpx;
        float yy = (f.y - y0) / len;
        float along = step(0.0, yy) * step(yy, 1.0) * smoothstep(0.0, 0.25, yy) * smoothstep(1.0, 0.8, yy);
        col += rainCol * along * exp(-dx * dx * 1.6) * (0.55 / z + 0.1);
      }
    }
  }

  // ---- snow: four layers; the nearest flakes big and soft, the far ones small and sharp ----
  if (uSnow > 0.0) {
    vec3 snowCol = mix(vec3(0.95), vec3(0.55, 0.6, 0.7), uNight) * uExposure * mix(0.9, 0.12, uNight);
    for (int l = 0; l < 4; l++) {
      float fl = float(l);
      float z = 1.0 + fl * 0.9;
      float sc = 7.0 * z;
      vec2 q = wp * sc + vec2(fl * 5.3, uTime * (0.11 / z + 0.05) * sc);
      vec2 cell = floor(q);
      vec2 f = fract(q) - 0.5;
      float h = hash(cell + fl * 17.0);
      if (h < 0.75) {
        vec2 off = vec2(hash(cell + 3.1), hash(cell + 7.3)) - 0.5;
        off.x += sin(uTime * (0.6 + h) + h * 40.0) * 0.22;
        off.y += cos(uTime * (0.5 + h * 0.7) + h * 20.0) * 0.08;
        float rpx = mix(1.2, 7.5, pow(1.0 - fl / 3.0, 2.0)) * (0.7 + 0.6 * hash(cell + 5.5));
        float dpx = length(f - off * 0.7) * max(uRes.y, uRes.x * 0.55) / sc;
        float soft = mix(0.6, rpx * 0.75, 1.0 - fl / 3.0);
        float flake = 1.0 - smoothstep(rpx - soft, rpx + soft * 0.4, dpx);
        col += snowCol * flake * mix(0.95, 0.35, (1.0 - fl / 3.0) * 0.8) * uSnow;
      }
    }
  }

  col = aces(col);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(lum), col, 1.25), 0.0, 1.0);
  col = pow(col, vec3(1.0 / 2.2));
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const SKY_VERT = `
attribute vec2 a;
void main(){ gl_Position = vec4(a, 0.0, 1.0); }
`;
