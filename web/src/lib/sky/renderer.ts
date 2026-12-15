// Runs the three sky passes (shader.ts) on one canvas: the sky into a half-size texture once a minute, the clouds
// into a smaller texture every frame, then everything on screen. Plain WebGL 1, so it works nearly everywhere.
import { CLOUD_FRAG, FRAME_FRAG, SKY_FRAG, SKY_VERT } from './shader';

type Vec = number | [number, number] | [number, number, number];

export interface SkyScene {
  sunDir: [number, number, number];
  moonDir: [number, number, number];
  /** Sunlight colour after its way through the air (0..1 each). */
  sunCol: [number, number, number];
  lightDir: [number, number, number];
  lightCol: [number, number, number];
  moonUp: number;
  phase: number;
  /** On the moon's face (right, up): the way toward the sun. */
  moonTilt: [number, number];
  night: number;
  exposure: number;
  cloud: number;
  rain: number;
  snow: number;
  fog: number;
  thunder: number;
  stars: number;
  aurora: number;
  wind: [number, number];
}

/** Picture angles: the middle of the picture looks this high, and half its height spans this much (radians). */
export const VIEW: [number, number] = [0.45, 0.44];

interface Target {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}

class Program {
  readonly p: WebGLProgram;
  private loc = new Map<string, WebGLUniformLocation | null>();
  constructor(
    private gl: WebGLRenderingContext,
    frag: string,
  ) {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, SKY_VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    this.p = p;
  }
  use(): this {
    this.gl.useProgram(this.p);
    return this;
  }
  private at(name: string) {
    if (!this.loc.has(name)) this.loc.set(name, this.gl.getUniformLocation(this.p, name));
    return this.loc.get(name)!;
  }
  set(name: string, v: Vec): this {
    const l = this.at(name);
    if (!l) return this;
    if (typeof v === 'number') this.gl.uniform1f(l, v);
    else if (v.length === 2) this.gl.uniform2f(l, v[0], v[1]);
    else this.gl.uniform3f(l, v[0], v[1], v[2]);
    return this;
  }
  tex(name: string, unit: number, t: WebGLTexture): this {
    const l = this.at(name);
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
    if (l) this.gl.uniform1i(l, unit);
    return this;
  }
}

/** Smooth-noise texture: R random, G = R shifted by (37, 17) (one texture fetch gives two slices of 3D noise). */
function noiseTexture(gl: WebGLRenderingContext): WebGLTexture {
  const N = 256;
  const r = new Uint8Array(N * N);
  let seed = 1234567;
  for (let i = 0; i < r.length; i++) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    r[i] = seed >>> 24;
  }
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      px[i] = r[y * N + x];
      px[i + 1] = r[((y - 17 + N) % N) * N + ((x - 37 + N) % N)];
      px[i + 2] = 0;
      px[i + 3] = 255;
    }
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}

export class SkyRenderer {
  readonly gl: WebGLRenderingContext;
  private sky: Program;
  private cloud: Program;
  private frame: Program;
  private noise: WebGLTexture;
  private skyT: Target | null = null;
  private cloudT: Target | null = null;
  private W = 0;
  private H = 0;
  private skyKey = '';

  /** Throws if WebGL or the shaders aren't available (the page then shows a plain gradient). */
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    this.sky = new Program(gl, SKY_FRAG);
    this.cloud = new Program(gl, CLOUD_FRAG);
    this.frame = new Program(gl, FRAME_FRAG);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.noise = noiseTexture(gl);
  }

  private target(old: Target | null, w: number, h: number): Target {
    const gl = this.gl;
    if (old && old.w === w && old.h === h) return old;
    if (old) {
      gl.deleteTexture(old.tex);
      gl.deleteFramebuffer(old.fb);
    }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, w, h };
  }

  /** Picture size in pixels, and how big the cloud picture is next to it (0.2..1). */
  resize(W: number, H: number, cloudScale: number): void {
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    if (W !== this.W || H !== this.H) this.skyKey = '';
    this.W = W;
    this.H = H;
    this.skyT = this.target(this.skyT, Math.max(1, Math.round(W / 2)), Math.max(1, Math.round(H / 2)));
    this.cloudT = this.target(this.cloudT, Math.max(1, Math.round(W * cloudScale)), Math.max(1, Math.round(H * cloudScale)));
  }

  /**
   * Draw a quad into a target (or the screen), in strips when asked: each strip is a short job for the graphics
   * card, so a big still picture can't take so long that the card gives up half way.
   */
  private pass(t: Target | null, strips: boolean): void {
    const gl = this.gl;
    const w = t ? t.w : this.W;
    const h = t ? t.h : this.H;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
    gl.viewport(0, 0, w, h);
    if (!strips) {
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }
    gl.enable(gl.SCISSOR_TEST);
    for (let y = 0; y < h; y += 128) {
      gl.scissor(0, y, w, 128);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.flush();
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  /** One picture: the sky only when the scene changed, the clouds and the screen every time. */
  render(s: SkyScene, time: number, still: boolean, steps = 48): void {
    const gl = this.gl;
    if (gl.isContextLost() || !this.skyT || !this.cloudT) return;
    const key = JSON.stringify([s.sunDir, s.moonDir, s.moonUp, s.night, s.exposure, s.cloud, s.rain, this.W, this.H]);
    if (key !== this.skyKey) {
      this.skyKey = key;
      this.sky
        .use()
        .set('uRes', [this.skyT.w, this.skyT.h])
        .set('uView', VIEW)
        .set('uTime', time)
        .tex('uNoise', 0, this.noise)
        .set('uSunDir', s.sunDir)
        .set('uMoonDir', s.moonDir)
        .set('uMoonUp', s.moonUp)
        .set('uNight', s.night)
        .set('uExposure', s.exposure)
        .set('uCloud', s.cloud)
        .set('uRain', s.rain);
      this.pass(this.skyT, true);
    }
    this.cloud
      .use()
      .set('uRes', [this.cloudT.w, this.cloudT.h])
      .set('uView', VIEW)
      .set('uTime', time)
      .tex('uNoise', 0, this.noise)
      .tex('uSky', 1, this.skyT.tex)
      .set('uLightDir', s.lightDir)
      .set('uLightCol', s.lightCol)
      .set('uExposure', s.exposure)
      .set('uCover', s.cloud)
      .set('uRain', s.rain)
      .set('uSnow', s.snow)
      .set('uAurora', s.aurora)
      .set('uWind', s.wind)
      .set('uSteps', Math.max(8, Math.min(64, Math.round(steps))));
    this.pass(this.cloudT, still);
    this.frame
      .use()
      .set('uRes', [this.W, this.H])
      .set('uView', VIEW)
      .set('uTime', time)
      .tex('uNoise', 0, this.noise)
      .tex('uSky', 1, this.skyT.tex)
      .tex('uClouds', 2, this.cloudT.tex)
      .set('uCloudTexel', [1 / this.cloudT.w, 1 / this.cloudT.h])
      .set('uSunDir', s.sunDir)
      .set('uSunCol', s.sunCol)
      .set('uMoonDir', s.moonDir)
      .set('uMoonUp', s.moonUp)
      .set('uPhase', s.phase)
      .set('uMoonTilt', s.moonTilt)
      .set('uNight', s.night)
      .set('uExposure', s.exposure)
      .set('uCloud', s.cloud)
      .set('uRain', s.rain)
      .set('uSnow', s.snow)
      .set('uFog', s.fog)
      .set('uThunder', s.thunder)
      .set('uStars', s.stars);
    this.pass(null, still);
  }

  /**
   * Free what this made. The context itself is left alone: React may set the same canvas up again right away
   * (development mode does), and a context lost on purpose would leave it with nothing to draw with.
   */
  dispose(): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    for (const t of [this.skyT, this.cloudT]) {
      if (!t) continue;
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fb);
    }
    this.skyT = this.cloudT = null;
    gl.deleteTexture(this.noise);
    for (const p of [this.sky, this.cloud, this.frame]) gl.deleteProgram(p.p);
  }
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Sunlight after the air: reddens and dims toward the horizon (Kasten-Young air mass). */
export function sunColour(el: number): [number, number, number] {
  const deg = Math.max(el * (180 / Math.PI), -2);
  const am = 1 / (Math.sin(Math.max(el, -0.035)) + 0.50572 * Math.pow(deg + 6.07995, -1.6364));
  const k = [0.06, 0.12, 0.25];
  const up = smooth(-0.06, 0.02, el);
  return k.map((x) => Math.exp(-x * Math.max(am, 1)) * up) as [number, number, number];
}

export interface SceneInput {
  sun: [number, number, number];
  moon: [number, number, number];
  /** Lit part of the moon, 0..1, and whether it is growing. */
  ill: { fraction: number; waxing: boolean };
  south: boolean;
  /**
   * Which way the lit side faces, as an angle on the screen from straight up (clockwise, toward the right):
   * the bearing from the moon to the sun on the real sky (see moonTilt in SkyBanner).
   */
  tilt: number;
  weather: { cloud: number; rain: number; snow: number; fog: number; name: string };
}

/** Everything the passes need, from where the sun and moon are and the weather. */
export function makeScene(i: SceneInput): SkyScene {
  const sunEl = Math.asin(Math.max(-1, Math.min(1, i.sun[1])));
  const moonEl = Math.asin(Math.max(-1, Math.min(1, i.moon[1])));
  const night = smooth(0.02, -0.22, sunEl);
  const moonUp = (moonEl > 0 ? 1 : 0) * night;
  const sunCol = sunColour(sunEl);
  const w = i.weather;
  const dayLight = smooth(-0.06, 0.12, sunEl);
  const moonLight = 0.035 * (0.25 + 0.75 * i.ill.fraction) * moonUp;
  const useMoon = night > 0.5 && moonUp > 0;
  const lightCol: [number, number, number] = useMoon
    ? [0.55 * moonLight, 0.62 * moonLight, 0.75 * moonLight]
    : [sunCol[0] * 2.6 * dayLight, sunCol[1] * 2.6 * dayLight, sunCol[2] * 2.6 * dayLight];
  const clear = (1 - smooth(0.2, 0.25, w.cloud)) * (w.rain + w.snow + w.fog > 0.01 ? 0 : 1);
  return {
    sunDir: i.sun,
    moonDir: i.moon,
    sunCol,
    lightDir: useMoon ? i.moon : i.sun,
    lightCol,
    moonUp,
    phase: 1 - 2 * i.ill.fraction,
    moonTilt: [Math.sin(i.tilt), Math.cos(i.tilt)],
    night,
    exposure: 0.95 + (7.5 - 0.95) * night,
    cloud: w.cloud,
    rain: w.rain,
    snow: w.snow,
    fog: w.fog,
    thunder: w.name === '뇌우' ? 1 : 0,
    stars: 1 - smooth(0.3, 0.95, w.cloud),
    aurora: night * clear,
    // Stormy skies move faster.
    wind: [0.05 + 0.05 * w.rain, 0.012],
  };
}
