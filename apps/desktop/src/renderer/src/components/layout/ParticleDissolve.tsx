/**
 * @purpose Dissolve the dialog that just saved: its grains drain through an hourglass throat into a
 *          black hole and are swallowed, leaving nothing behind.
 * @role    Mounted as the last child of a form dialog while it celebrates; calls `onDone` once the
 *          last grain has crossed the horizon so the caller can close the surface.
 * @deps    Canvas 2D plus the host dialog's own geometry and computed styles — no snapshot library.
 * @gotcha  A DOM snapshot through SVG `foreignObject` does not rasterise inside WKWebView, so the
 *          surface is repainted from the dialog itself (plates, borders, real text via fillText,
 *          images) into an offscreen canvas, and the grains are sampled from that canvas' pixels:
 *          one source of truth, so sand and surface always agree. Grains are written straight into
 *          a `Uint32Array` view of an `ImageData` — one store per pixel, no canvas call per grain —
 *          which is what makes a hundred thousand 1px grains affordable at 60fps; the buffer is
 *          then blitted with smoothing off so they stay crisp. The dialog clips its overflow, so
 *          the field canvas is created imperatively and appended onto `document.body` with fixed
 *          geometry at the dialog's box, while React only owns a hidden anchor node inside the
 *          dialog — unmounting this layer while the dialog is still mounted can therefore never
 *          fail `removeChild` on a reparented React node.
 *          Only the host's children are hidden with `visibility` — never unmounted — because the
 *          field must keep the geometry it was measured from. The scrim fades on the drain's clock,
 *          so the page behind sharpens while the sand is still on screen.
 *          Motion is closed-form from the run progress: a grain reads its position straight from
 *          `p`, so no frame depends on the ones before it.
 */

import { useEffect, useRef } from "react"

/** Marks this layer so the host-hiding rule in primitives.css can spare it. */
const LAYER_ATTR = "data-dissolve-layer"

/** Sand is a soft edge, not a retina test; capping the backing store keeps the frame cheap. */
const DPR_CAP = 1.25

/** Little-endian byte order decides how a colour packs into the `Uint32` pixel buffer. */
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x12345678]).buffer)[0] === 0x78

/**
 * The shapes the window can drain in. The shipped numbers are the reference animation at its
 * strongest settings: the slowest run, the hardest pinch, full spiral, one-pixel grains, and the
 * hybrid scatter that keeps the top tight while the throat is loose.
 */
export interface DissolveTuning {
  /** Grain pitch in CSS px. 1 puts a grain on every buffer pixel. */
  grainStep: number
  /** Ceiling on grains; the pitch widens automatically when the panel would exceed it. */
  maxGrains: number
  /** Run length in seconds. */
  duration: number
  /** Exponent on the closing width: higher pinches the funnel into a longer, thinner cone. */
  funnelPower: number
  /** Spiral twist near the throat, 0..1. */
  swirl: number
  /** Lateral scatter, in px, at the loosest point of the fall. */
  dispersion: number
  /** Below this progress the hybrid keeps the column tight (upper sand has not reached the throat). */
  hybridSplit: number
  /** Throat depth below the panel, as a share of the panel height. */
  holeGap: number
  /** Share of the run the drain wave takes to walk from the base to the header. */
  release: number
  /** Run length multiplier. */
  durationScale: number
}

/** The strongest settings of the reference demo, which is what the product ships. */
export const DEFAULT_DISSOLVE_TUNING: DissolveTuning = {
  grainStep: 1,
  maxGrains: 130000,
  duration: 2.4,
  funnelPower: 2.6,
  swirl: 1,
  dispersion: 11,
  hybridSplit: 0.35,
  holeGap: 0.14,
  release: 0.44,
  durationScale: 1,
}

/**
 * Warm sand ramp. The panel's luminance is mapped onto it, so the structure of the surface survives
 * — the title stays darker than the plate, an accent button still reads — but the material is sand
 * rather than the window's own grey. Five stops from the shadow between grains to sunlit quartz:
 * sampling this instead of the pixel is what stops the result looking like shredded paper.
 */
const SAND_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [16, 11, 7],
  [78, 50, 27],
  [154, 104, 56],
  [216, 168, 106],
  [250, 232, 194],
]

const SAND_LUT_SIZE = 64

function buildSandLut(): number[] {
  const lut: number[] = []
  for (let index = 0; index < SAND_LUT_SIZE; index += 1) {
    const t = (index / (SAND_LUT_SIZE - 1)) * (SAND_STOPS.length - 1)
    const slot = Math.min(SAND_STOPS.length - 2, Math.floor(t))
    const f = t - slot
    const from = SAND_STOPS[slot]!
    const to = SAND_STOPS[slot + 1]!
    lut.push(
      Math.round(from[0] + (to[0] - from[0]) * f),
      Math.round(from[1] + (to[1] - from[1]) * f),
      Math.round(from[2] + (to[2] - from[2]) * f),
    )
  }
  return lut
}

const SAND_LUT = buildSandLut()

interface Rgb {
  r: number
  g: number
  b: number
}

let probeCtx: CanvasRenderingContext2D | null = null

/** Pending "drop the inline scrim opacity" timers, keyed by the backdrop they belong to. */
const scrimResets = new WeakMap<HTMLElement, number>()
const colorCache = new Map<string, (Rgb & { a: number }) | null>()

/**
 * Resolve any CSS colour to RGB through the browser's own parser. `fillStyle` silently keeps its
 * previous value for an unsupported colour, so seed it with a sentinel and treat that as a miss.
 */
function resolveColor(value: string): (Rgb & { a: number }) | null {
  if (!value || value === "transparent" || value === "none") return null
  const cached = colorCache.get(value)
  if (cached !== undefined) return cached

  let result: (Rgb & { a: number }) | null = null
  if (!probeCtx) {
    const probe = document.createElement("canvas")
    probe.width = 1
    probe.height = 1
    probeCtx = probe.getContext("2d", { willReadFrequently: true })
  }
  if (probeCtx) {
    // `fillStyle` silently keeps its previous value for an unsupported colour, so read the
    // normalised sentinel back and treat an unchanged value as a miss instead of painting black.
    probeCtx.fillStyle = "#010203"
    const sentinel = probeCtx.fillStyle
    probeCtx.fillStyle = value
    if (probeCtx.fillStyle !== sentinel) {
      probeCtx.clearRect(0, 0, 1, 1)
      probeCtx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = probeCtx.getImageData(0, 0, 1, 1).data
      if (a > 0) result = { r, g, b, a: a / 255 }
    }
  }
  colorCache.set(value, result)
  return result
}

function css(rgb: Rgb): string {
  return `rgb(${rgb.r},${rgb.g},${rgb.b})`
}

/** Deterministic 0..1 hash on a point, so the same grain always leaves at the same moment. */
function noise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return n - Math.floor(n)
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

function paintRounded(
  ctx: CanvasRenderingContext2D,
  box: Box,
  radius: number,
  color: Rgb,
  alpha: number,
): void {
  if (box.width < 1 || box.height < 1) return
  ctx.globalAlpha = alpha
  ctx.fillStyle = css(color)
  const round = Math.min(radius, box.width / 2, box.height / 2)
  if (round >= 1 && typeof ctx.roundRect === "function") {
    ctx.beginPath()
    ctx.roundRect(box.left, box.top, box.width, box.height, round)
    ctx.fill()
    return
  }
  ctx.fillRect(box.left, box.top, box.width, box.height)
}

function radiusOf(style: CSSStyleDeclaration): number {
  return parseFloat(style.borderTopLeftRadius) || 0
}

/** Baseline for a line box, so canvas text lands where the layout put it. */
function baselineOf(line: Box, fontSize: number): number {
  return line.top + (line.height - fontSize) / 2 + fontSize * 0.8
}

function lineBoxes(node: Text): Box[] {
  const range = document.createRange()
  range.selectNodeContents(node)
  return Array.from(range.getClientRects())
    .filter((rect) => rect.width > 1 && rect.height > 1)
    .map((rect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }))
}

/** Draw one text node: whole string when it is a single line, per character when it wraps. */
function paintText(
  ctx: CanvasRenderingContext2D,
  node: Text,
  bounds: DOMRect,
  font: string,
  ink: Rgb,
  alpha: number,
): void {
  const text = node.textContent ?? ""
  if (text.trim().length === 0) return
  const fontSize = parseFloat(font.match(/(\d+(?:\.\d+)?)px/)?.[1] ?? "12")
  const lines = lineBoxes(node)
  if (lines.length === 0) return

  ctx.globalAlpha = alpha
  ctx.fillStyle = css(ink)
  ctx.font = font
  ctx.textBaseline = "alphabetic"

  const first = lines[0]!
  if (lines.length === 1) {
    ctx.fillText(
      text,
      first.left - bounds.left,
      baselineOf({ ...first, top: first.top - bounds.top }, fontSize),
    )
    return
  }

  // Wrapped text: each character carries its own box, so the layout does the line breaking.
  let index = 0
  while (index < text.length) {
    const char = String.fromCodePoint(text.codePointAt(index) ?? 32)
    const range = document.createRange()
    range.setStart(node, index)
    range.setEnd(node, index + char.length)
    const rect = range.getBoundingClientRect()
    if (char.trim().length > 0 && rect.width > 0.5) {
      ctx.fillText(
        char,
        rect.left - bounds.left,
        baselineOf(
          { left: rect.left, top: rect.top - bounds.top, width: rect.width, height: rect.height },
          fontSize,
        ),
      )
    }
    index += char.length
  }
}

/**
 * Repaint the dialog into an offscreen canvas, in paint order, at the fidelity the eye expects:
 * flat plates, hairlines, and the real glyphs. Everything the canvas cannot express (box shadows,
 * gradients, filters, vector icons) is simply left out — the mosaic that replaces this surface is
 * the same picture, so a missing shadow never turns into a hole.
 */
function captureSurface(
  panel: HTMLElement,
  dpr: number,
): { canvas: HTMLCanvasElement; bounds: DOMRect } | null {
  const bounds = panel.getBoundingClientRect()
  if (bounds.width < 4 || bounds.height < 4) return null

  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(bounds.width * dpr))
  canvas.height = Math.max(1, Math.round(bounds.height * dpr))
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  // Clip to the dialog silhouette, so the replay never paints outside the rounded panel.
  const radius = radiusOf(window.getComputedStyle(panel))
  ctx.beginPath()
  if (radius > 0 && typeof ctx.roundRect === "function") {
    ctx.roundRect(0, 0, bounds.width, bounds.height, radius)
  } else {
    ctx.rect(0, 0, bounds.width, bounds.height)
  }
  ctx.clip()

  const elements: Element[] = [panel, ...Array.from(panel.querySelectorAll("*"))]
  for (const el of elements) {
    if (el.hasAttribute(LAYER_ATTR) || el.closest(`[${LAYER_ATTR}]`)) continue
    if (el.tagName === "SCRIPT" || el.tagName === "STYLE") continue

    const style = window.getComputedStyle(el)
    if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") continue

    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) continue

    // Clip to the panel: a scroll container can hand back a child box larger than the surface.
    const left = Math.max(0, rect.left - bounds.left)
    const top = Math.max(0, rect.top - bounds.top)
    const right = Math.min(bounds.width, rect.right - bounds.left)
    const bottom = Math.min(bounds.height, rect.bottom - bounds.top)
    if (right - left < 1 || bottom - top < 1) continue
    const box: Box = { left, top, width: right - left, height: bottom - top }

    const background = resolveColor(style.backgroundColor)
    if (background && background.a > 0.02) {
      paintRounded(ctx, box, radiusOf(style), background, background.a)
    }

    const edgeColor = resolveColor(style.borderTopColor)
    const edgeWidth = parseFloat(style.borderTopWidth)
    if (edgeColor && edgeColor.a > 0.02 && edgeWidth > 0) {
      const edges: Box[] = [
        { left: box.left, top: box.top, width: box.width, height: edgeWidth },
        {
          left: box.left,
          top: box.top + box.height - edgeWidth,
          width: box.width,
          height: edgeWidth,
        },
        { left: box.left, top: box.top, width: edgeWidth, height: box.height },
        {
          left: box.left + box.width - edgeWidth,
          top: box.top,
          width: edgeWidth,
          height: box.height,
        },
      ]
      for (const edge of edges) paintRounded(ctx, edge, 0, edgeColor, edgeColor.a)
    }

    if (el instanceof HTMLImageElement) {
      try {
        ctx.globalAlpha = 1
        ctx.drawImage(el, box.left, box.top, box.width, box.height)
      } catch {
        // A not-yet-decoded image simply leaves the plate underneath in place.
      }
    }

    // Vector icons cannot be replayed stroke by stroke: a soft blob of the icon colour keeps the
    // shape's weight, which is all the mosaic would have kept of it anyway.
    if (el.tagName.toLowerCase() === "svg") {
      const ink = resolveColor(style.color) ?? { r: 120, g: 132, b: 148, a: 1 }
      ctx.globalAlpha = Math.min(1, ink.a * 0.7)
      ctx.fillStyle = css(ink)
      for (let y = box.top; y < box.top + box.height; y += 2) {
        for (let x = box.left; x < box.left + box.width; x += 2) {
          const cx = (x - (box.left + box.width / 2)) / (box.width / 2)
          const cy = (y - (box.top + box.height / 2)) / (box.height / 2)
          if (cx * cx + cy * cy > 1) continue
          ctx.fillRect(x, y, 1.6, 1.6)
        }
      }
    }

    const ink = resolveColor(style.color)
    if (ink && ink.a > 0.08) {
      const font =
        style.font || `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE) {
          paintText(ctx, node as Text, bounds, font, ink, ink.a)
        }
      }
    }
  }

  return { canvas, bounds }
}

/**
 * Sample the painted surface into grains: each cell takes the average colour and coverage of its
 * block, so falling sand carries exactly the colour of the pixels it came from.
 */
// ============================================================
// The grain field
// ============================================================

/**
 * One grain per sampled pixel, held in parallel typed arrays: the render loop never allocates, and
 * every field is a plain number so a frame is a straight multiply-add over the buffer.
 */
interface SandField {
  count: number
  step: number
  /** Resting position on the panel, in field coordinates. */
  ox: Float32Array
  oy: Float32Array
  /** Horizontal position across the panel, -1..1: drives the drain lead and the pinch asymmetry. */
  nx: Float32Array
  /** Moment this grain lets go. */
  start: Float32Array
  /** Share of the run its fall takes. */
  span: Float32Array
  /** Static lateral jitter, so a column of sand is not a straight line. */
  jitter: Float32Array
  /** Phase of the spiral near the throat. */
  phase: Float32Array
  /** Packed RGBA, already resolved to the sand ramp. */
  color: Uint32Array
}

function packColor(r: number, g: number, b: number, a: number): number {
  if (LITTLE_ENDIAN) {
    return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)
  }
  return ((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)
}

/**
 * Sample the repainted surface into grains. The release wave is the hourglass: the base drains
 * first and the header collapses onto it, the centre runs ahead of the outer corners, and every
 * grain is guaranteed to finish before the run ends so the hole can collapse on an empty stage.
 */
function buildParticles(
  surface: HTMLCanvasElement,
  dpr: number,
  width: number,
  height: number,
  tuning: DissolveTuning,
): SandField | null {
  const source = surface.getContext("2d", { willReadFrequently: true })
  if (!source) return null
  let data: Uint8ClampedArray
  try {
    data = source.getImageData(0, 0, surface.width, surface.height).data
  } catch {
    return null
  }

  // The pitch widens on a large panel rather than letting the count run away.
  const columns = Math.max(1, Math.floor(width / tuning.grainStep))
  const rows = Math.max(1, Math.floor(height / tuning.grainStep))
  const step =
    columns * rows > tuning.maxGrains
      ? tuning.grainStep * Math.ceil(Math.sqrt((columns * rows) / tuning.maxGrains))
      : tuning.grainStep

  const maxCount = Math.ceil(width / step) * Math.ceil(height / step)
  const field: SandField = {
    count: 0,
    step,
    ox: new Float32Array(maxCount),
    oy: new Float32Array(maxCount),
    nx: new Float32Array(maxCount),
    start: new Float32Array(maxCount),
    span: new Float32Array(maxCount),
    jitter: new Float32Array(maxCount),
    phase: new Float32Array(maxCount),
    color: new Uint32Array(maxCount),
  }

  let n = 0
  for (let y = 0; y < height; y += step) {
    const sy = Math.min(surface.height - 1, Math.round(y * dpr))
    const rowOffset = sy * surface.width
    for (let x = 0; x < width; x += step) {
      const sx = Math.min(surface.width - 1, Math.round(x * dpr))
      const index = (rowOffset + sx) * 4
      const alpha = data[index + 3] ?? 0
      if (alpha < 25) continue

      const luma = clamp01(
        (0.299 * (data[index] ?? 0) +
          0.587 * (data[index + 1] ?? 0) +
          0.114 * (data[index + 2] ?? 0)) /
          255,
      )
      // A third of the grains take a step up or down the ramp, and the coarse ones sit deeper in
      // the shadow: that spread is what makes a heap read as volume instead of a flat plate.
      const tone = 0.84 + noise(x * 0.9, y * 0.9) * 0.32
      const coarse = noise(x * 2.3 + 7, y * 2.3 + 19) > 0.86 ? 0.42 : 1
      const slot = Math.max(
        0,
        Math.min(SAND_LUT_SIZE - 1, Math.round(luma * tone * coarse * (SAND_LUT_SIZE - 1))),
      )

      const acrossX = (x - width / 2) / (width / 2)
      const down = y / height
      const fromBottom = 1 - down
      const centerLead = Math.pow(Math.abs(acrossX), 1.45) * 0.12

      field.ox[n] = x
      field.oy[n] = y
      field.nx[n] = acrossX
      field.start[n] = Math.max(
        0,
        fromBottom * tuning.release + centerLead + (Math.random() - 0.5) * 0.04,
      )
      field.span[n] = 0.2 + fromBottom * 0.1 + Math.random() * 0.02
      field.jitter[n] = (Math.random() - 0.5) * 2
      field.phase[n] = Math.random() * Math.PI * 2
      field.color[n] = packColor(
        SAND_LUT[slot * 3]!,
        SAND_LUT[slot * 3 + 1]!,
        SAND_LUT[slot * 3 + 2]!,
        alpha,
      )
      n += 1
    }
  }

  field.count = n
  return n === 0 ? null : field
}

// ============================================================
// The singularity
// ============================================================

/** One orbiting spark, fixed for the run so the disk does not flicker between frames. */
interface Spark {
  angle: number
  radius: number
  speed: number
  size: number
  hue: string
}

function makeSparks(count: number): Spark[] {
  return Array.from({ length: count }, () => ({
    angle: Math.random() * Math.PI * 2,
    radius: 14 + Math.random() * 44,
    speed: 1.8 + Math.random() * 2.6,
    size: 1 + Math.random() * 1.6,
    hue: Math.random() > 0.45 ? "rgba(167, 139, 250," : "rgba(255, 148, 114,",
  }))
}

/**
 * The throat: lensing halo, accretion arcs, orbiting sparks, a pitch-black horizon with a photon
 * ring, and a last pinpoint flash. It opens fast, pulses while it feeds, then collapses to nothing.
 */
function drawBlackHole(
  ctx: CanvasRenderingContext2D,
  progress: number,
  cx: number,
  cy: number,
  scale: number,
  swirl: number,
  sparks: Spark[],
): void {
  let strength = 0
  if (progress < 0.12) {
    strength = 1 - Math.pow(1 - progress / 0.12, 3)
  } else if (progress < 0.86) {
    strength = 1 + Math.sin(progress * 26) * 0.06
  } else if (progress < 1) {
    strength = Math.pow(1 - (progress - 0.86) / 0.14, 2.2)
  } else {
    return
  }
  if (strength <= 0.005) return

  ctx.save()
  ctx.translate(cx, cy)

  const outerRadius = 46 * scale * strength
  const halo = ctx.createRadialGradient(0, 0, 4 * scale * strength, 0, 0, outerRadius)
  halo.addColorStop(0, "rgba(0, 0, 0, 0.96)")
  halo.addColorStop(0.32, "rgba(20, 14, 42, 0.85)")
  halo.addColorStop(0.55, "rgba(124, 92, 255, 0.34)")
  halo.addColorStop(0.76, "rgba(255, 116, 82, 0.14)")
  halo.addColorStop(1, "rgba(0, 0, 0, 0)")
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(0, 0, outerRadius, 0, Math.PI * 2)
  ctx.fill()

  ctx.save()
  ctx.rotate(progress * 11)
  ctx.scale(1, 0.52)
  ctx.lineWidth = 1.6 * strength
  ctx.strokeStyle = `rgba(186, 166, 255, ${0.52 * strength})`
  ctx.beginPath()
  ctx.arc(0, 0, 18 * scale * strength, 0.2, Math.PI * 1.15)
  ctx.stroke()
  ctx.strokeStyle = `rgba(255, 142, 108, ${0.42 * strength})`
  ctx.beginPath()
  ctx.arc(0, 0, 23 * scale * strength, Math.PI * 1.1, Math.PI * 1.92)
  ctx.stroke()
  ctx.restore()

  for (let index = 0; index < sparks.length; index += 1) {
    const spark = sparks[index]!
    const cycle = (progress * spark.speed + index * 0.13) % 1
    const radius = spark.radius * scale * (1 - cycle) * strength
    if (radius < 2) continue
    const angle = spark.angle + cycle * (3.5 + swirl * 5)
    ctx.fillStyle = `${spark.hue} ${(Math.sin(cycle * Math.PI) * 0.75 * strength).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(
      Math.cos(angle) * radius,
      Math.sin(angle) * radius * 0.62,
      spark.size * scale * (0.4 + 0.6 * (1 - cycle)),
      0,
      Math.PI * 2,
    )
    ctx.fill()
  }

  const coreRadius = 11.5 * scale * strength
  ctx.fillStyle = "#020306"
  ctx.beginPath()
  ctx.ellipse(0, 0, coreRadius * 1.15, coreRadius * 0.78, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = `rgba(225, 215, 255, ${0.65 * strength})`
  ctx.lineWidth = 1.1
  ctx.beginPath()
  ctx.ellipse(0, 0, coreRadius * 1.18, coreRadius * 0.81, 0, 0, Math.PI * 2)
  ctx.stroke()

  if (progress > 0.91 && progress < 0.99) {
    const flash = Math.sin(((progress - 0.91) / 0.08) * Math.PI)
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 14 * scale * flash)
    glow.addColorStop(0, `rgba(255, 255, 255, ${0.9 * flash})`)
    glow.addColorStop(0.5, `rgba(167, 139, 250, ${0.45 * flash})`)
    glow.addColorStop(1, "rgba(0,0,0,0)")
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(0, 0, 14 * scale * flash, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

export function ParticleDissolve({
  onDone,
  tuning,
}: {
  onDone: () => void
  /** Optional overrides; the run is read once when the layer mounts. */
  tuning?: Partial<DissolveTuning>
}) {
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const tuningRef = useRef(tuning)
  tuningRef.current = tuning

  useEffect(() => {
    const config: DissolveTuning = { ...DEFAULT_DISSOLVE_TUNING, ...tuningRef.current }
    const panel = anchorRef.current?.parentElement
    if (!panel) {
      onDoneRef.current()
      return
    }

    // Reduced motion means "do not animate": a dissolve is exactly the kind of motion that
    // should be skipped, so the caller closes the dialog immediately instead.
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      onDoneRef.current()
      return
    }

    // Owned imperatively on `document.body` rather than rendered inside `panel` and moved:
    // React removes DOM nodes before passive effect cleanups run, so moving a React-managed
    // node out of `panel` would throw NotFoundError if this layer unmounts before the dialog.
    const canvas = document.createElement("canvas")
    canvas.setAttribute("aria-hidden", "true")
    canvas.className = "bubo-dissolve__canvas"
    canvas.setAttribute(LAYER_ATTR, "")
    const ctx = canvas.getContext("2d")
    if (!ctx) {
      onDoneRef.current()
      return
    }

    // A previous run may have left the panel half dissolved; always capture the real surface.
    panel.classList.remove("bubo-dissolve")

    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP)
    const surface = captureSurface(panel, dpr)
    if (!surface) {
      onDoneRef.current()
      return
    }

    const bounds = surface.bounds
    const fieldWidth = Math.round(bounds.width)
    const fieldHeight = Math.round(bounds.height)
    // The throat sits just under the panel; below it the field only needs room for the halo.
    const holeGap = Math.max(18, fieldHeight * config.holeGap)
    const holeX = fieldWidth / 2
    const holeY = fieldHeight + holeGap
    const canvasWidth = fieldWidth
    const canvasHeight = Math.ceil(holeY + Math.max(56, fieldWidth * 0.14))

    const step = config.grainStep
    const sandCanvas = document.createElement("canvas")
    sandCanvas.width = Math.ceil(canvasWidth / step) * step
    sandCanvas.height = Math.ceil(canvasHeight / step) * step
    const sandCtx = sandCanvas.getContext("2d")
    if (!sandCtx) {
      onDoneRef.current()
      return
    }
    const sandImage = sandCtx.createImageData(sandCanvas.width, sandCanvas.height)
    const sandBuffer = new Uint32Array(sandImage.data.buffer)
    const bufferWidth = sandCanvas.width

    const field = buildParticles(surface.canvas, dpr, fieldWidth, fieldHeight, config)
    if (!field) {
      onDoneRef.current()
      return
    }
    const sparks = makeSparks(28)
    const grainStep = field.step

    const pixelWidth = Math.max(1, Math.round(canvasWidth * dpr))
    const pixelHeight = Math.max(1, Math.round(canvasHeight * dpr))
    canvas.width = pixelWidth
    canvas.height = pixelHeight
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // Grains are one buffer pixel wide; smoothing would turn the stream into a smear.
    ctx.imageSmoothingEnabled = false

    const scrim = panel.closest('[data-slot="modal-backdrop"]') as HTMLElement | null
    if (scrim) {
      const pending = scrimResets.get(scrim)
      if (pending !== undefined) {
        window.clearTimeout(pending)
        scrimResets.delete(scrim)
      }
      scrim.style.opacity = "1"
      scrim.style.pointerEvents = "none"
    }
    panel.classList.add("bubo-dissolve")

    const duration = Math.max(600, config.duration * 1000 * config.durationScale)
    const funnelPower = config.funnelPower
    const swirl = config.swirl
    const isHybrid = config.dispersion > 6

    let frame = 0
    let start = 0
    let finished = false

    const finish = () => {
      if (finished) return
      finished = true
      onDoneRef.current()
    }

    /** Drain one frame of grains into the pixel buffer. */
    const renderGrains = (progress: number) => {
      sandBuffer.fill(0)
      const { count, ox, oy, nx, start: starts, span, jitter, phase, color } = field
      const settleGlobal = Math.min(1, progress * 1.15)

      for (let index = 0; index < count; index += 1) {
        const tStart = starts[index]!
        const acrossX = nx[index]!
        let x: number
        let y: number

        if (progress <= tStart) {
          // Before letting go the column settles: the centre sags more than the edges, which is
          // the dip an hourglass shows at the top of its upper bulb.
          const settling = tStart > 0.001 ? progress / tStart : 0
          const sag = (1 - Math.abs(acrossX) * 0.55) * settling * settling
          const pinch = 1 - sag * 0.14 * 0.4
          x = holeX + (ox[index]! - holeX) * pinch
          y = oy[index]! + sag * 26 * settleGlobal
        } else {
          const p = (progress - tStart) / span[index]!
          if (p >= 1) continue // swallowed

          const restY = oy[index]! + (1 - Math.abs(acrossX) * 0.55) * 26 * settleGlobal
          const easedY = p * p * (1.35 - 0.35 * p)
          y = restY + (holeY - restY) * easedY

          // The throat closes as the grain approaches it: this is the hourglass silhouette.
          const remaining = Math.max(0, 1 - p)
          const funnel = Math.pow(remaining, funnelPower)

          // Scatter is widest mid-fall. Hybrid keeps the upper column tight and only lets the
          // throat loosen, which reads as a solid block tipping into a funnel.
          const spread = Math.sin(p * Math.PI)
          const strength = isHybrid
            ? p < config.hybridSplit
              ? 2.5
              : config.dispersion
            : config.dispersion + 3
          const scatter = jitter[index]! * spread * strength * (0.25 + 0.75 * remaining)

          // Near the horizon the grain is dragged around the throat instead of straight in.
          const swirlEnv = Math.pow(p, 1.8) * remaining
          const twist =
            swirl > 0 ? Math.sin(p * 11 + phase[index]! + acrossX * 2.5) * 34 * swirl * swirlEnv : 0

          x = holeX + (ox[index]! - holeX) * funnel + scatter + twist
        }

        const ix = x | 0
        const iy = y | 0
        if (ix < 0 || iy < 0 || ix + grainStep > bufferWidth) continue
        if (iy + grainStep > sandCanvas.height) continue

        const packed = color[index]!
        if (grainStep === 1) {
          sandBuffer[iy * bufferWidth + ix] = packed
        } else {
          for (let row = 0; row < grainStep; row += 1) {
            const offset = (iy + row) * bufferWidth + ix
            for (let column = 0; column < grainStep; column += 1) {
              sandBuffer[offset + column] = packed
            }
          }
        }
      }

      sandCtx.putImageData(sandImage, 0, 0)
      ctx.drawImage(sandCanvas, 0, 0)
    }

    /** Paint the black core again over the sand, so grains visibly vanish INTO the throat. */
    const sealHorizon = (progress: number) => {
      if (progress <= 0.05 || progress >= 0.96) return
      let strength = 1
      if (progress < 0.12) strength = progress / 0.12
      else if (progress > 0.86) strength = Math.max(0, 1 - (progress - 0.86) / 0.1)
      const radius = 9.5 * (fieldWidth / 300) * strength
      if (radius <= 0.5) return
      ctx.save()
      ctx.fillStyle = "#020306"
      ctx.beginPath()
      ctx.ellipse(holeX, holeY, radius * 1.12, radius * 0.72, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    const draw = (now: number) => {
      if (start === 0) start = now
      const progress = Math.min(1.04, (now - start) / duration)
      ctx.clearRect(0, 0, canvasWidth, canvasHeight)

      // The page behind comes up while the lower half is already gone, so there is never a moment
      // where a fully dimmed scrim sits under a half-empty panel.
      if (scrim) {
        scrim.style.opacity = String(1 - easeInOutCubic(clamp01((progress - 0.02) / 0.55)))
      }

      const scale = fieldWidth / 300
      drawBlackHole(ctx, Math.min(1, progress), holeX, holeY, scale, swirl, sparks)
      renderGrains(Math.min(1, progress))
      sealHorizon(progress)

      if (progress < 1) {
        frame = requestAnimationFrame(draw)
        return
      }
      ctx.clearRect(0, 0, canvasWidth, canvasHeight)
      finish()
    }

    // The field has to live on the body to fall clear of the dialog's own clip.
    document.body.appendChild(canvas)
    canvas.style.left = `${bounds.left}px`
    canvas.style.top = `${bounds.top}px`
    canvas.style.width = `${canvasWidth}px`
    canvas.style.height = `${canvasHeight}px`

    frame = requestAnimationFrame(draw)

    return () => {
      cancelAnimationFrame(frame)
      panel.classList.remove("bubo-dissolve")
      if (scrim) {
        scrim.style.pointerEvents = ""
        // The scrim is already invisible by now; clearing the inline value while the dialog is
        // still animating out would flash the page dark again, so wait for the exit to finish.
        scrimResets.set(
          scrim,
          window.setTimeout(() => {
            scrimResets.delete(scrim)
            scrim.style.opacity = ""
          }, 320),
        )
      }
      canvas.remove()
    }
    // One run per mount: the caller unmounts this layer when the dialog closes.
  }, [])

  return (
    <span
      ref={anchorRef}
      aria-hidden="true"
      // Written out rather than spread from LAYER_ATTR: the hiding rule in primitives.css
      // matches this exact attribute, so the two must not drift.
      data-dissolve-layer=""
      hidden
      style={{ display: "none" }}
    />
  )
}
