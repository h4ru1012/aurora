// The sky, worked out per pixel: air scattering (Rayleigh + Mie + ozone), two cloud layers, four ridges of
// hills, stars, the moon with its phase and, on clear nights, a soft aurora. Ported from docs/design/sky-shader.html.
// Sun and moon directions, the moon's phase and the weather come in as uniforms (see SkyBanner).
export const SKY_FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uPhase;    // moon terminator: -1 full, 0 half, near 1 thin crescent
uniform float uMoonSide; // +1 right side lit (waxing), -1 left side lit (waning)
uniform vec3 uSunDir;    // already placed for this screen by the page
uniform vec3 uMoonDir;
uniform float uCloud;    // 0 clear .. 1 overcast
uniform float uRain;
uniform float uSnow;
uniform float uFog;
#define PI 3.14159265

// ---------- noise ----------
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
const mat2 FM = mat2(1.6, 1.2, -1.2, 1.6);
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { v += a * noise(p); p = FM * p; a *= 0.5; } return v; }
float fbm4(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = FM * p; a *= 0.5; } return v; }

// ---------- atmosphere: Rayleigh + Mie scattering, ozone absorption ----------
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

vec3 atmosphere(vec3 r, vec3 pSun, float iSun, out vec3 trans){
  trans = vec3(1.0);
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
  trans = extinction(odR, odM, odO);
  vec3 single = iSun * (pR * K_RLH * tR + pM * K_MIE * tM);
  // Cheap stand-in for light that has bounced more than once: lifts the deep blue and the twilight.
  vec3 multi = iSun * K_RLH * tR * 0.04;
  return single + multi;
}

vec3 sunLight(vec3 pSun){
  float len = rsi(EYE, pSun, R_ATMOS).y;
  float st = len / 12.0, t = 0.0, odR = 0.0, odM = 0.0, odO = 0.0;
  for (int i = 0; i < 12; i++) {
    vec3 p = EYE + pSun * (t + st * 0.5);
    float h = length(p) - R_PLANET;
    odR += exp(-h / SH_RLH) * st; odM += exp(-h / SH_MIE) * st; odO += ozone(h) * st;
    t += st;
  }
  return extinction(odR, odM, odO);
}

// ---------- aurora ----------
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
  for (int k = 0; k < 40; k++) {
    float i = float(k);
    float pt = ((0.8 + pow(i, 1.4) * 0.002) - ro.y) / (rd.y * 2.0 + 0.4);
    vec3 bpos = ro + pt * rd;
    float rzt = triNoise2d(bpos.zx, 0.04);
    // Mostly oxygen green, a faint red-violet fringe up high.
    vec3 c = mix(vec3(0.18, 0.95, 0.55), vec3(0.55, 0.25, 0.75), smoothstep(14.0, 38.0, i));
    vec4 c2 = vec4(c * rzt, rzt);
    avg = mix(avg, c2, 0.5);
    col += avg * exp2(-i * 0.07 - 2.5) * smoothstep(0.0, 5.0, i);
  }
  col *= clamp(rd.y * 6.0, 0.0, 1.0);
  return col * 1.6;
}

// ---------- stars ----------
vec3 stars(vec3 rd, float px){
  vec3 col = vec3(0.0);
  for (int l = 0; l < 3; l++) {
    float sc = 120.0 + float(l) * 110.0;
    vec3 p = rd * sc;
    vec3 c = floor(p);
    vec3 f = fract(p) - 0.5;
    float h = hash3(c);
    if (h > 0.99) {
      vec3 o = vec3(hash3(c + 1.7), hash3(c + 3.1), hash3(c + 5.3)) - 0.5;
      float d = length(f - o * 0.6) / sc;            // angular distance in radians
      float b = exp(-pow(d / (px * 0.9), 2.0));        // about one pixel wide, never smaller
      float mag = pow((h - 0.99) / 0.01, 3.0);
      // Twinkle: each star at its own pace (still when the sky is drawn once).
      mag *= 0.7 + 0.3 * sin(uTime * (1.5 + hash3(c + 4.4) * 4.0) + h * 300.0);
      col += b * mag * mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.84, 1.0), hash3(c + 9.0)) * 2.2;
    }
  }
  vec3 n = normalize(vec3(0.35, 0.55, 0.76));
  float d = dot(rd, n);
  float band = exp(-d * d * 18.0);
  float az = atan(rd.x, -rd.z);
  float dust = fbm4(vec2(az * 2.5, rd.y * 5.0) + 7.0);
  float lanes = smoothstep(0.4, 0.7, fbm4(vec2(az * 6.0, rd.y * 12.0)));
  col += band * (0.05 * dust + 0.015) * vec3(0.78, 0.8, 1.0) * (1.0 - 0.55 * lanes);
  return col;
}

// ---------- clouds ----------
float cloudShape(vec2 p, float cover, float detail){
  // The warp itself drifts, so clouds swell and change shape as they move (still at uTime 0).
  vec2 q = vec2(fbm4(p * 0.7 + vec2(uTime * 0.012, 0.0)), fbm4(p * 0.7 + vec2(5.2, 1.3) - vec2(0.0, uTime * 0.01)));
  float n = fbm4(p + q * 0.8);
  n -= (1.0 - n) * fbm4(p * 3.7 + 2.0 + vec2(uTime * 0.045, -uTime * 0.02)) * 0.35 * detail;   // erode the edges into wisps
  return smoothstep(cover, cover + 0.22, n);
}
float hg(float mu, float g){ float gg = g * g; return (1.0 - gg) / (4.0 * PI * pow(1.0 + gg - 2.0 * g * mu, 1.5)); }

// ---------- mountains ----------
float ridge(float az, float seed, float freq, float base, float amp){
  float n = fbm(vec2(az * freq + seed, seed * 1.3));
  float sharp = 1.0 - abs(noise(vec2(az * freq * 2.3 + seed * 2.0, seed)) * 2.0 - 1.0);
  return base + amp * (n * 0.8 + sharp * 0.22);
}

vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y);
  float pitch = 0.22, fov = 0.42;
  // Angle-based view (like a panorama photo), so the sun and moon stay round near the edges.
  float vEl = pitch + uv.y * fov;
  float vAz = uv.x * fov / cos(vEl);   // widen higher rows so circles stay circles
  vec3 rd = vec3(cos(vEl) * sin(vAz), sin(vEl), -cos(vEl) * cos(vAz));
  float px = fov / (0.5 * uRes.y);        // size of one pixel, in radians

  vec3 sunDir = normalize(uSunDir);
  float sunEl = asin(clamp(sunDir.y, -1.0, 1.0));
  float sunAz = atan(sunDir.x, -sunDir.z);
  vec3 moonDir = normalize(uMoonDir);
  float moonEl = asin(clamp(moonDir.y, -1.0, 1.0));

  float night = smoothstep(0.02, -0.22, sunEl);
  float moonUp = step(0.0, moonEl) * night;
  vec3 sunCol = sunLight(sunDir);
  float SUN = 22.0;

  // ---- sky ----
  vec3 trans, tt;
  vec3 sky = atmosphere(rd, sunDir, SUN, trans);
  if (moonUp > 0.0) sky += atmosphere(rd, moonDir, SUN * 0.0035, tt) * moonUp;   // skipped when the moon is down
  sky += vec3(0.0006, 0.0011, 0.0028) * night;
  float mu = dot(rd, sunDir);
  // Sun disk with limb darkening, plus a soft bloom around it.
  float sd = acos(clamp(mu, -1.0, 1.0));
  float sunR = 0.03;
  float disk = 1.0 - smoothstep(sunR - px, sunR + px, sd);
  float limb = sqrt(max(1.0 - pow(sd / sunR, 2.0), 0.0));
  float veil = 1.0 - smoothstep(0.55, 0.95, uCloud) * 0.97;   // the sun hides behind an overcast sky
  sky += sunCol * trans * 60.0 * disk * (0.55 + 0.45 * limb) * veil;
  sky += veil * sunCol * trans * (0.45 * pow(max(mu, 0.0), 60.0) + 0.04 * pow(max(mu, 0.0), 40.0));

  // ---- night sky ----
  if (night > 0.0 && rd.y > -0.05) {
    float hz = smoothstep(-0.01, 0.1, rd.y);
    sky += stars(rd, px) * night * hz * 0.5;
    // The aurora only on a clear night ('맑음' is under a quarter of the sky clouded), never in rain, snow or fog.
    float clear = (1.0 - smoothstep(0.2, 0.25, uCloud)) * (1.0 - step(0.01, uRain + uSnow + uFog));
    vec4 au = clear > 0.0 ? smoothstep(0.0, 1.5, aurora(rd)) * night * clear : vec4(0.0);
    sky = sky * (1.0 - au.a * 0.12) + au.rgb * 0.12;
    float mm = dot(rd, moonDir);
    float md = acos(clamp(mm, -1.0, 1.0));
    float moonR = 0.032;
    float mdisk = (1.0 - smoothstep(moonR - px, moonR + px, md)) * moonUp;
    if (mdisk > 0.0) {
      vec3 local = rd - moonDir * mm;
      vec3 mRight = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
      vec3 mUp = cross(mRight, moonDir);
      vec2 q = vec2(dot(local, mRight), dot(local, mUp)) / moonR;    // -1..1 across the disc
      float maria = fbm4(q * 1.6 + 3.0);
      // The lit part ends at the terminator, an ellipse whose width follows the phase.
      float xt = uPhase * sqrt(max(1.0 - q.y * q.y, 0.0));
      float lit = smoothstep(xt - 0.05, xt + 0.05, q.x * uMoonSide);
      vec3 bright = vec3(0.92, 0.9, 0.82) * (0.7 + 0.35 * maria) * 0.9;
      vec3 earthshine = sky * 0.85 + vec3(0.006, 0.007, 0.009) * (0.8 + 0.4 * maria);
      sky = mix(sky, mix(earthshine, bright, lit), mdisk);
    }
    float moonLight = clamp((1.0 - uPhase) * 0.5, 0.05, 1.0);
    sky += vec3(0.75, 0.78, 0.85) * (0.04 * pow(max(mm, 0.0), 150.0) + 0.004 * pow(max(mm, 0.0), 60.0)) * moonUp * moonLight;
  }

  // ---- clouds: a low cumulus layer and a thin high cirrus layer ----
  vec3 skyTop = atmosphere(vec3(0.0, 1.0, 0.0), sunDir, SUN, tt) + vec3(0.0005, 0.0009, 0.002) * night;
  vec3 lightC = mix(sunCol * SUN * 0.11 * smoothstep(-0.06, 0.12, sunEl), vec3(0.0025, 0.0028, 0.0035), night);
  float phase = mix(hg(mu, 0.6), hg(mu, -0.25), 0.45) * 4.0 * PI;
  if (rd.y > 0.0) {
    float t = 1.0 / (rd.y + 0.03);
    float far = 1.0 - exp(-t * 0.055);                   // how much air sits between us and the cloud
    float detail = 1.0 - smoothstep(4.0, 14.0, t);       // fewer fine wisps far away, so no shimmer
    // cirrus
    vec2 cc = rd.xz * t * 0.25 + vec2(uTime * 0.018, uTime * 0.004);
    float ci = smoothstep(0.55, 0.85, fbm4(vec2(cc.x * 0.6, cc.y * 3.5) + 11.0)) * mix(0.2, 0.45, uCloud) * (1.0 - night * 0.7);
    vec3 ciCol = lightC * 0.9 * phase + skyTop * 1.2;
    sky = mix(sky, mix(ciCol, sky, far * 0.8), ci * (1.0 - far));
    // cumulus
    vec2 cp = rd.xz * t * 0.45 + vec2(uTime * 0.03, uTime * 0.006);
    float cover = mix(0.8, 0.28, uCloud) + night * 0.05;
    float d = cloudShape(cp, cover, detail);
    if (d > 0.001) {
      vec2 sd2 = normalize(sunDir.xz + 1e-4) * 0.07;
      float od = 0.0;
      for (int k = 1; k <= 3; k++) od += cloudShape(cp + sd2 * float(k), cover, detail * 0.5);
      float tr = exp(-od * 1.3);                          // light that gets through the cloud
      float powder = 1.0 - exp(-d * 3.0);
      vec3 cCol = lightC * tr * powder * phase * 1.4
                + skyTop * (0.9 + 0.3 * (1.0 - d))          // blue light from above
                + sunCol * 0.04 * (1.0 - night);            // light bounced up from the ground
      cCol = mix(cCol, sky, far);
      sky = mix(sky, cCol, d * 0.95 * (1.0 - night * 0.8));
    }
  }

  // ---- weather: grey overcast, rain darkens, fog whitens the horizon ----
  float grey = clamp((uCloud - 0.55) / 0.45, 0.0, 1.0) * 0.75 + uRain * 0.3 + uSnow * 0.2;
  float lum = dot(sky, vec3(0.3, 0.59, 0.11));
  sky = mix(sky, vec3(lum) * mix(1.0, 0.65, uRain), clamp(grey, 0.0, 0.9) * (1.0 - night * 0.6));

  // ---- mountains: four ridges with mist in the valleys, lit from the sun's side ----
  float az = atan(rd.x, -rd.z);
  float el = asin(clamp(rd.y, -1.0, 1.0));
  vec3 hzDir = normalize(vec3(rd.x, 0.02, rd.z));
  vec3 hzCol = atmosphere(hzDir, sunDir, SUN, tt) + vec3(0.0008, 0.0014, 0.003) * night;
  if (moonUp > 0.0) hzCol += atmosphere(hzDir, moonDir, SUN * 0.0035, tt) * moonUp;
  vec3 amb = skyTop * 0.75 + hzCol * 0.25;
  float fogAmt = uFog * smoothstep(0.3, 0.0, rd.y) * 0.7;
  // Fog drifts in slow banks along the hills.
  if (uFog > 0.0) fogAmt *= 0.75 + 0.5 * fbm4(vec2(atan(rd.x, -rd.z) * 3.0 + uTime * 0.025, rd.y * 9.0 - uTime * 0.01));
  sky = mix(sky, hzCol * 1.1, clamp(fogAmt, 0.0, 1.0));
  vec3 col = sky;
  vec3 hazeCol = mix(hzCol, skyTop * 1.2, mix(0.88, 0.65, smoothstep(0.0, 0.3, sunEl)));   // distant hills fade into blue, not yellow
  float sunUpF = smoothstep(-0.05, 0.15, sunEl);
  float eps = 0.035;
  // far to near: seed, frequency, base, amplitude, haze at the top, extra mist at the bottom
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    float seed = 1.0 + fk * 4.0;
    float freq = 2.2 + fk * 1.6;
    float base = 0.04 - fk * 0.038;
    float amp = 0.11 - fk * 0.01;
    float top = ridge(az, seed, freq, base, amp);
    float cover = smoothstep(-px, px, top - el);           // anti-aliased edge
    if (cover > 0.0) {
      float slope = (ridge(az + eps, seed, freq, base, amp) - ridge(az - eps, seed, freq, base, amp)) / (2.0 * eps);
      float facing = clamp(0.55 - slope * sign(sunAz - az) * 0.5, 0.25, 0.85);
      vec3 alb = mix(vec3(0.045, 0.075, 0.06), vec3(0.018, 0.058, 0.024), fk / 3.0);
      if (k >= 2) {   // forest: darker conifers mixed with lighter broadleaf, kept coarse
        float tf = fbm4(vec2(az * (22.0 + fk * 10.0), el * (30.0 + fk * 12.0)) + fk);
        alb = mix(alb * 0.65, alb * vec3(1.15, 1.35, 0.95), smoothstep(0.35, 0.7, tf));
      }
      vec3 lit = alb * (amb + lightC * 0.4 * facing * sunUpF * (1.0 - uCloud * 0.7) + vec3(0.002, 0.003, 0.004) * night);
      float depth = top - el;                                 // how far below the ridge line
      float haze = mix(0.6, 0.04, fk / 3.0) + uFog * 0.35;
      float mist = smoothstep(0.0, 0.07, depth) * (mix(0.28, 0.06, fk / 3.0) + uFog * 0.2);
      vec3 mcol = mix(lit, hazeCol, clamp(haze + mist, 0.0, 0.95));
      col = mix(col, mcol, cover);
    }
  }

  float exposure = mix(0.95, 7.5, night);
  col = aces(col * exposure);
  col = pow(col, vec3(1.0 / 2.2));
  // rain streaks and snowflakes, drawn on top in screen space
  if (uRain > 0.0) {
    // Three sheets of rain: near drops longer, brighter and faster, far ones fine and slow. They fall along
    // their slant as uTime runs; at uTime 0 the nearest sheet is the old still rain.
    for (int l = 0; l < 3; l++) {
      float fl = float(l);
      float sz = 1.0 + fl * 0.75;
      float yy = gl_FragCoord.y / uRes.y + uTime * (1.15 - fl * 0.3);
      vec2 rp = vec2(gl_FragCoord.x / uRes.y * 110.0 * sz + yy * 22.0 * sz + fl * 17.0, yy * 7.0 * sz);
      vec2 rc = floor(rp);
      float rh = hash(rc + fl * 31.0);
      float fy = fract(rp.y + rh * 7.0);
      float streak = step(0.9 + fl * 0.02, rh) * smoothstep(0.0, 0.35, fy) * smoothstep(1.0, 0.6, fy) * pow(max(1.0 - abs(fract(rp.x) - 0.5) * 2.0, 0.0), 6.0);
      col = mix(col, vec3(0.82, 0.86, 0.92), streak * (0.38 - fl * 0.1) * uRain);
    }
  }
  if (uSnow > 0.0) {
    for (int l = 0; l < 3; l++) {
      float sc = 26.0 + float(l) * 18.0;
      vec2 sp = gl_FragCoord.xy / uRes.y * sc + vec2(float(l) * 3.7 + sin(uTime * 0.6 + float(l)) * 0.35, uTime * sc * (0.05 + 0.03 * float(l)));
      vec2 scell = floor(sp);
      float shh = hash(scell + float(l) * 17.0);
      if (shh > 0.72) {
        vec2 so = vec2(hash(scell + 3.1), hash(scell + 7.3)) - 0.5;
        so.x += sin(uTime * (0.8 + shh) + shh * 40.0) * 0.25;   // each flake sways on its own
        float sd3 = length((fract(sp) - 0.5 - so * 0.6) / sc) * uRes.y;     // distance in pixels
        float flake = smoothstep(2.4 - float(l) * 0.6, 0.6, sd3);
        col = mix(col, vec3(0.97), flake * 0.85 * uSnow);
      }
    }
  }
  // gentle vignette and film-like dithering
  col *= 1.0 - 0.12 * pow(length(uv * vec2(0.32, 0.85)), 2.0);
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const SKY_VERT = `
attribute vec2 a;
void main(){ gl_Position = vec4(a, 0.0, 1.0); }
`;
