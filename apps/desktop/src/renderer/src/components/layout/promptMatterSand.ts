/**
 * @purpose Render a silky Prompt Matter-inspired WebGL2 curl-noise sand dissolve animation.
 * @role    GPU-accelerated fluid sand renderer used by `ParticleDissolve` when `pixel-sand` is active.
 * @deps    WebGL2, 3D Simplex curl-noise GLSL shader, and active chart palette RGBs.
 * @gotcha  Uses a single pre-warmed WebGL2 canvas/program cached for the session so clicking Save
 *          never stalls waiting for macOS ANGLE/Metal GLSL shader compilation.
 */

export interface SandRgb {
  r: number
  g: number
  b: number
}

export interface PromptMatterSandInput {
  /** Captured dialog snapshot image data (at 1x CSS capture resolution for fast readback). */
  imageData: ImageData
  /** Bounding rect of the dialog in CSS viewport coordinates. */
  rect: DOMRect
  /** Active chart theme palette (3+ RGB colors synced with `--chart-1..5`). */
  palette: SandRgb[]
  /** Whether the active app theme is dark mode. */
  isDark: boolean
  /** Modal backdrop scrim to fade out smoothly alongside the dissolve. */
  scrim: HTMLElement | null
  /** Optional total duration override in milliseconds (defaults to 1300ms). */
  durationMs?: number
  /** Attribute name placed on the overlay canvas so host-hiding CSS spares it. */
  layerAttr?: string
  /** Invoked once the animation finishes and all particles have evaporated. */
  onDone: () => void
}

const MAX_PARTICLES = 36_000
const DPR_CAP = 2

const NOISE_GLSL = `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+10.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));
  vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);
  vec3 l=1.0-g;
  vec3 i1=min(g.xyz,l.zxy);
  vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;
  vec3 x2=x0-i2+C.yyy;
  vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;
  vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);
  vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;
  vec4 y=y_*ns.x+ns.yyyy;
  vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);
  vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;
  vec4 s1=floor(b1)*2.0+1.0;
  vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
  vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);
  vec3 p1=vec3(a0.zw,h.y);
  vec3 p2=vec3(a1.xy,h.z);
  vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.5-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
  m=m*m;
  return 105.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
vec2 curl(vec2 p, float t){
  const float e=0.12;
  float n1=snoise(vec3(p.x,p.y+e,t));
  float n2=snoise(vec3(p.x,p.y-e,t));
  float n3=snoise(vec3(p.x+e,p.y,t));
  float n4=snoise(vec3(p.x-e,p.y,t));
  return vec2(n1-n2, n4-n3)/(2.0*e);
}
`

const VERTEX_SHADER = `#version 300 es
precision highp float;

in vec4 a_src;    // (x, y, u, rim) relative to dialog center, CSS px
in vec3 a_color;  // captured dialog RGB [0..1]
in vec4 a_rand;   // 4 uniform random values [0..1]

uniform float u_progress;  // Global normalized timeline [0..1]
uniform float u_time;      // Elapsed seconds
uniform vec2 u_center;     // Dialog center in viewport CSS px
uniform vec2 u_viewport;   // Viewport size in CSS px
uniform vec4 u_sweep;      // (dirX, dirY, minProj, maxProj)
uniform vec3 u_accent1;
uniform vec3 u_accent2;
uniform vec3 u_accent3;
uniform float u_restSize;  // Tight resting point size so frame 0 matches solid dialog
uniform float u_grainSize; // Fine airborne sand grain size
uniform float u_isDark;

out vec3 v_col;
out float v_alpha;
out float v_softness;

${NOISE_GLSL}

vec3 themeRamp(float u) {
  float t = clamp(u, 0.0, 1.0);
  return t < 0.55
    ? mix(u_accent1, u_accent2, t / 0.55)
    : mix(u_accent2, u_accent3, (t - 0.55) / 0.45);
}

void main() {
  vec2 p0 = a_src.xy;
  float u = a_src.z;
  float rim = a_src.w;

  // Smooth diagonal sweep wave with organic curl ripple along the peel boundary.
  float sweepProj = dot(p0, u_sweep.xy);
  float sweepNorm = smoothstep(u_sweep.z, u_sweep.w, sweepProj);
  float waveRipple = 0.045 * snoise(vec3(p0 * 0.009, 0.7));
  float delay = clamp(0.38 * sweepNorm + waveRipple + 0.045 * a_rand.y, 0.0, 0.44);

  // Single continuous per-particle lifecycle ti in [0..1]: zero abrupt phase switches.
  float ti = clamp((u_progress - delay) / 0.56, 0.0, 1.0);

  // Smooth acceleration out of rest so particles peel away effortlessly without snapping.
  float lift = pow(ti, 2.05);
  float flow = smoothstep(0.0, 1.0, ti);
  float midEnv = sin(3.14159265 * ti);

  // Two-octave curl noise advected along the particle's own travel path (silky laminar ribbons).
  vec2 c1 = curl(p0 * 0.0026 + vec2(0.0, -lift * 0.45), u_time * 0.34);
  vec2 pMid = p0 + c1 * (56.0 * lift);
  vec2 c2 = curl(pMid * 0.0062, u_time * 0.52 + a_rand.z * 0.35);

  // Gentle breeze carrying the sand upward-right with a subtle graceful curve.
  vec2 breeze = vec2(0.38, -0.82) * (62.0 + 115.0 * a_rand.x) * lift;
  vec2 pos = p0
    + c1 * (62.0 * lift)
    + c2 * (26.0 * lift * flow)
    + breeze
    + (a_rand.zw - 0.5) * (16.0 * lift);

  // 18% lighter mist grains detach slightly higher and catch a soft luminous glint.
  float mistBoost = 0.0;
  if (a_rand.w < 0.18) {
    float mist = lift * (0.65 + 0.35 * midEnv);
    pos += curl(pMid * 0.009, u_time * 0.72 + a_rand.z) * (42.0 * mist);
    pos += vec2(-0.18, -1.0) * (45.0 + 135.0 * a_rand.y * a_rand.y) * mist;
    mistBoost = midEnv;
  }

  // Subtle organic micro-motion only once the peel front reaches this particle.
  pos += 0.45 * smoothstep(0.0, 0.18, ti) * vec2(
    sin(u_time * (1.2 + a_rand.x * 1.6) + a_rand.y * 6.28318),
    cos(u_time * (1.4 + a_rand.z * 1.6) + a_rand.w * 6.28318)
  );

  // Color: starts as the exact dialog pixel, then blooms softly into the user's chart palette
  // along the active peel front and airborne ribbons.
  vec3 accent = themeRamp(clamp(u * 0.75 + a_rand.x * 0.25, 0.0, 1.0));
  if (u_isDark > 0.5) {
    accent *= 1.18;
  }
  float frontGlow = smoothstep(0.0, 0.18, ti) * (1.0 - smoothstep(0.22, 0.62, ti));
  float tintAmount = smoothstep(0.05, 0.65, ti) * 0.72 + rim * 0.22 * smoothstep(0.0, 0.25, ti);
  vec3 col = mix(a_color, accent, clamp(tintAmount, 0.0, 0.88));
  col = mix(col, accent * (u_isDark > 0.5 ? 1.32 : 1.08), frontGlow * 0.35 + mistBoost * 0.42);

  // Alpha: solid while still part of the unpeeled dialog, then airy shimmering fade-out.
  float shimmer = mix(1.0, 0.82 + 0.18 * sin(u_time * (2.0 + a_rand.z * 3.0) + a_rand.x * 40.0), smoothstep(0.0, 0.25, ti));
  float fadeOut = 1.0 - smoothstep(0.32, 1.0, ti);
  float alpha = fadeOut * shimmer * (1.0 - 0.18 * mistBoost);

  // Convert viewport CSS px to WebGL clip space (y flipped so +y is down).
  vec2 screenPos = u_center + pos;
  vec2 ndc = (screenPos / u_viewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);

  // Point size smoothly refines from seamless solid surface at rest into fine sand grains,
  // then tapers delicately as each grain evaporates.
  float airborneSize = u_grainSize * (0.85 + 0.35 * a_rand.y + 0.2 * mistBoost);
  float size = mix(u_restSize, airborneSize, smoothstep(0.0, 0.22, ti));
  size *= mix(1.0, 0.55, smoothstep(0.45, 1.0, ti));
  gl_PointSize = max(1.15, size);

  v_col = col;
  v_alpha = clamp(alpha, 0.0, 1.0);
  // Crisp square-ish coverage while resting at ti=0, soft circular sand grain once airborne.
  v_softness = smoothstep(0.0, 0.16, ti);
}
`

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 v_col;
in float v_alpha;
in float v_softness;
out vec4 o;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float circle = 1.0 - smoothstep(0.22, 0.50, d);
  float shape = mix(1.0, circle, v_softness);
  float a = v_alpha * shape;
  if (a <= 0.004) discard;
  o = vec4(v_col * a, a);
}
`

interface SandEngine {
  canvas: HTMLCanvasElement
  gl: WebGL2RenderingContext
  prog: WebGLProgram
  vao: WebGLVertexArrayObject
  srcGlBuf: WebGLBuffer
  colorGlBuf: WebGLBuffer
  randGlBuf: WebGLBuffer
  uProgress: WebGLUniformLocation | null
  uTime: WebGLUniformLocation | null
  uCenter: WebGLUniformLocation | null
  uViewport: WebGLUniformLocation | null
  uSweep: WebGLUniformLocation | null
  uAccent1: WebGLUniformLocation | null
  uAccent2: WebGLUniformLocation | null
  uAccent3: WebGLUniformLocation | null
  uRestSize: WebGLUniformLocation | null
  uGrainSize: WebGLUniformLocation | null
  uIsDark: WebGLUniformLocation | null
}

let cachedEngine: SandEngine | null | undefined = undefined

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error("Failed to create WebGL shader")
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`Shader compile error: ${info ?? "unknown"}`)
  }
  return shader
}

function linkProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
  const prog = gl.createProgram()
  if (!prog) throw new Error("Failed to create WebGL program")
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog)
    gl.deleteProgram(prog)
    throw new Error(`Program link error: ${info ?? "unknown"}`)
  }
  return prog
}

function getSandEngine(): SandEngine | null {
  if (cachedEngine !== undefined) {
    if (cachedEngine && cachedEngine.gl.isContextLost()) {
      cachedEngine = undefined
    } else {
      return cachedEngine
    }
  }
  if (typeof document === "undefined") return null

  const canvas = document.createElement("canvas")
  canvas.setAttribute("aria-hidden", "true")
  canvas.className = "bubo-dissolve__canvas"

  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  })
  if (!gl) {
    cachedEngine = null
    return null
  }

  let prog: WebGLProgram
  try {
    prog = linkProgram(gl)
  } catch {
    cachedEngine = null
    return null
  }

  const vao = gl.createVertexArray()
  const srcGlBuf = gl.createBuffer()
  const colorGlBuf = gl.createBuffer()
  const randGlBuf = gl.createBuffer()
  if (!vao || !srcGlBuf || !colorGlBuf || !randGlBuf) {
    cachedEngine = null
    return null
  }

  gl.bindVertexArray(vao)
  const bindAttr = (name: string, buf: WebGLBuffer, size: number) => {
    const loc = gl.getAttribLocation(prog, name)
    if (loc < 0) return
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0)
  }
  bindAttr("a_src", srcGlBuf, 4)
  bindAttr("a_color", colorGlBuf, 3)
  bindAttr("a_rand", randGlBuf, 4)
  gl.bindVertexArray(null)

  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(0, 0, 0, 0)

  cachedEngine = {
    canvas,
    gl,
    prog,
    vao,
    srcGlBuf,
    colorGlBuf,
    randGlBuf,
    uProgress: gl.getUniformLocation(prog, "u_progress"),
    uTime: gl.getUniformLocation(prog, "u_time"),
    uCenter: gl.getUniformLocation(prog, "u_center"),
    uViewport: gl.getUniformLocation(prog, "u_viewport"),
    uSweep: gl.getUniformLocation(prog, "u_sweep"),
    uAccent1: gl.getUniformLocation(prog, "u_accent1"),
    uAccent2: gl.getUniformLocation(prog, "u_accent2"),
    uAccent3: gl.getUniformLocation(prog, "u_accent3"),
    uRestSize: gl.getUniformLocation(prog, "u_restSize"),
    uGrainSize: gl.getUniformLocation(prog, "u_grainSize"),
    uIsDark: gl.getUniformLocation(prog, "u_isDark"),
  }
  return cachedEngine
}

/**
 * Pre-warm the WebGL2 context and compile the GLSL program during idle time after app launch,
 * so the very first Save click starts dissolving immediately with zero shader-compile stutter.
 */
export function prewarmPromptMatterSand(): void {
  if (typeof window === "undefined" || cachedEngine !== undefined) return
  const run = () => {
    getSandEngine()
  }
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 2500 })
  } else {
    globalThis.setTimeout(run, 1200)
  }
}

interface SampledBuffers {
  count: number
  srcBuf: Float32Array
  colorBuf: Float32Array
  randBuf: Float32Array
  cssStep: number
  minProj: number
  maxProj: number
}

const SWEEP_DIR_X = 0.78
const SWEEP_DIR_Y = -0.62

/**
 * Zero-object-allocation direct sampling into typed arrays (< 3ms on a full dialog).
 */
function sampleIntoTypedArrays(
  imageData: ImageData,
  rect: DOMRect,
  rand: () => number,
): SampledBuffers {
  const { width, height, data } = imageData
  const area = Math.max(1, width * height)
  const step = Math.max(1, Math.sqrt(area / MAX_PARTICLES))
  const scaleX = rect.width / Math.max(1, width)
  const scaleY = rect.height / Math.max(1, height)
  const halfW = rect.width / 2
  const halfH = rect.height / 2
  const invW = 1 / Math.max(1, rect.width)

  const cols = Math.ceil(width / step)
  const rows = Math.ceil(height / step)
  const capacity = cols * rows
  const srcBuf = new Float32Array(capacity * 4)
  const colorBuf = new Float32Array(capacity * 3)
  const randBuf = new Float32Array(capacity * 4)

  let count = 0
  let minProj = Infinity
  let maxProj = -Infinity
  const jitter = step * 0.45

  for (let fy = 0; fy < height; fy += step) {
    const py = fy < height - 1 ? fy | 0 : height - 1
    const rowOff = py * width
    for (let fx = 0; fx < width; fx += step) {
      const px = fx < width - 1 ? fx | 0 : width - 1
      const idx = (rowOff + px) * 4
      if (data[idx + 3]! < 24) continue

      const jx = (fx + (rand() - 0.5) * jitter) * scaleX - halfW
      const jy = (fy + (rand() - 0.5) * jitter) * scaleY - halfH
      const u = Math.max(0, Math.min(1, (jx + halfW) * invW))

      const edgeDist = Math.min(halfW - Math.abs(jx), halfH - Math.abs(jy))
      const rim = edgeDist < 10 ? 1 - Math.max(0, edgeDist) * 0.1 : 0

      const i4 = count * 4
      const i3 = count * 3
      srcBuf[i4] = jx
      srcBuf[i4 + 1] = jy
      srcBuf[i4 + 2] = u
      srcBuf[i4 + 3] = rim

      colorBuf[i3] = data[idx]! / 255
      colorBuf[i3 + 1] = data[idx + 1]! / 255
      colorBuf[i3 + 2] = data[idx + 2]! / 255

      randBuf[i4] = rand()
      randBuf[i4 + 1] = rand()
      randBuf[i4 + 2] = rand()
      randBuf[i4 + 3] = rand()

      const proj = jx * SWEEP_DIR_X + jy * SWEEP_DIR_Y
      if (proj < minProj) minProj = proj
      if (proj > maxProj) maxProj = proj
      count += 1
    }
  }

  return {
    count,
    srcBuf: srcBuf.subarray(0, count * 4),
    colorBuf: colorBuf.subarray(0, count * 3),
    randBuf: randBuf.subarray(0, count * 4),
    cssStep: step * Math.max(scaleX, scaleY),
    minProj,
    maxProj,
  }
}

/**
 * Start the WebGL2 Prompt Matter sand dissolve using the pre-warmed GPU engine.
 * Returns a cancel function, or `null` if WebGL2 cannot be initialized (caller falls back to 2D).
 */
export function startPromptMatterSandWebGL(input: PromptMatterSandInput): (() => void) | null {
  const { imageData, rect, palette, isDark, scrim, layerAttr, onDone } = input
  const engine = getSandEngine()
  if (!engine) return null

  const rand = mulberry32(Math.floor(performance.now() * 1000) ^ (rect.width * 31))
  const sampled = sampleIntoTypedArrays(imageData, rect, rand)
  if (sampled.count === 0) return null

  const { canvas, gl, prog, vao } = engine
  if (layerAttr) canvas.setAttribute(layerAttr, "")

  gl.bindBuffer(gl.ARRAY_BUFFER, engine.srcGlBuf)
  gl.bufferData(gl.ARRAY_BUFFER, sampled.srcBuf, gl.DYNAMIC_DRAW)
  gl.bindBuffer(gl.ARRAY_BUFFER, engine.colorGlBuf)
  gl.bufferData(gl.ARRAY_BUFFER, sampled.colorBuf, gl.DYNAMIC_DRAW)
  gl.bindBuffer(gl.ARRAY_BUFFER, engine.randGlBuf)
  gl.bufferData(gl.ARRAY_BUFFER, sampled.randBuf, gl.DYNAMIC_DRAW)

  const vw = window.innerWidth
  const vh = window.innerHeight
  const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP)
  const targetW = Math.max(1, Math.round(vw * dpr))
  const targetH = Math.max(1, Math.round(vh * dpr))
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }
  canvas.style.left = "0px"
  canvas.style.top = "0px"
  canvas.style.width = `${vw}px`
  canvas.style.height = `${vh}px`
  if (!canvas.parentNode) {
    document.body.appendChild(canvas)
  }

  const c1 = palette[0] ?? { r: 92, g: 94, b: 244 }
  const c2 = palette[1] ?? { r: 16, g: 185, b: 129 }
  const c3 = palette[2] ?? { r: 234, g: 179, b: 8 }

  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.useProgram(prog)
  gl.uniform2f(engine.uCenter, rect.left + rect.width / 2, rect.top + rect.height / 2)
  gl.uniform2f(engine.uViewport, vw, vh)
  gl.uniform4f(engine.uSweep, SWEEP_DIR_X, SWEEP_DIR_Y, sampled.minProj, sampled.maxProj)
  gl.uniform3f(engine.uAccent1, c1.r / 255, c1.g / 255, c1.b / 255)
  gl.uniform3f(engine.uAccent2, c2.r / 255, c2.g / 255, c2.b / 255)
  gl.uniform3f(engine.uAccent3, c3.r / 255, c3.g / 255, c3.b / 255)
  gl.uniform1f(engine.uRestSize, Math.max(2.0, sampled.cssStep * 1.15) * dpr)
  gl.uniform1f(engine.uGrainSize, 2.2 * dpr)
  gl.uniform1f(engine.uIsDark, isDark ? 1.0 : 0.0)

  const totalMs = input.durationMs ?? 1300
  let startTime = -1
  let rafId = 0
  let cancelled = false

  const detachCanvas = () => {
    gl.clear(gl.COLOR_BUFFER_BIT)
    canvas.remove()
  }

  const drawFrame = (progress: number, elapsedSec: number) => {
    if (scrim) {
      const scrimFade = Math.max(0, Math.min(1, (progress - 0.12) / 0.58))
      scrim.style.opacity = String(1 - scrimFade)
    }

    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(prog)
    gl.uniform1f(engine.uProgress, progress)
    gl.uniform1f(engine.uTime, elapsedSec)

    gl.bindVertexArray(vao)
    gl.drawArrays(gl.POINTS, 0, sampled.count)
    gl.bindVertexArray(null)
  }

  // Paint frame 0 synchronously so hiding the DOM dialog never produces a blank frame.
  drawFrame(0, 0)

  const tick = (now: number) => {
    if (cancelled) return
    // Anchor startTime on the first rAF after frame 0 so any initial GPU flush never skips frames.
    if (startTime < 0) startTime = now
    const elapsed = Math.max(0, now - startTime)
    const progress = Math.min(1, elapsed / totalMs)

    drawFrame(progress, elapsed / 1000)

    if (progress < 1) {
      rafId = window.requestAnimationFrame(tick)
    } else {
      detachCanvas()
      onDone()
    }
  }

  rafId = window.requestAnimationFrame(tick)

  return () => {
    cancelled = true
    window.cancelAnimationFrame(rafId)
    detachCanvas()
  }
}
