/**
 * @purpose Play the user's chosen save celebration on a closing dialog: either morph into an
 *          ASCII snowy owl (bubo's mascot) that flies out of the window, or dissolve into crisp
 *          theme-harmonized 2px pixel sand draining through a compact pixel aperture.
 * @role    Mounted as the last child of a form dialog while it celebrates; calls `onDone` once the
 *          animation completes (or immediately when disabled / reduced-motion) to close the modal.
 * @deps    Canvas 2D, Jotai `saveAnimationAtom`, host dialog geometry, and `--chart-1..5` tokens.
 * @gotcha  A DOM snapshot through SVG `foreignObject` does not rasterise inside WKWebView, so the
 *          dialog is repainted into an offscreen canvas. The animation canvas is created
 *          imperatively on `document.body`, while React only owns a hidden anchor inside the
 *          dialog — unmounting this layer early can never fail `removeChild`.
 */

import { useEffect, useRef } from "react"
import { useAtomValue } from "jotai"
import { saveAnimationAtom, type SaveAnimation } from "../../lib/state/uiAtoms"
import { prewarmPromptMatterSand, startPromptMatterSandWebGL } from "./promptMatterSand"

// Pre-warm the WebGL2 sand shader during idle time so the very first save has zero compile stall.
prewarmPromptMatterSand()

/** Marks this layer so the host-hiding rule in primitives.css can spare it. */
const LAYER_ATTR = "data-dissolve-layer"

/** Cap DPR so crisp ASCII & pixel blocks stay sharp without wasting fill rate. */
const DPR_CAP = 2
const SAND_DPR_CAP = 1.25

/** Little-endian byte order decides how a colour packs into the `Uint32` pixel buffer. */
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x12345678]).buffer)[0] === 0x78

export interface DissolveTuning {
  /** Grain pitch in CSS px (controls ASCII or pixel-sand sampling density). */
  grainStep: number
  /** Ceiling on sampled grains / glyphs. */
  maxGrains: number
  /** Run length in seconds. */
  duration: number
  funnelPower: number
  swirl: number
  dispersion: number
  hybridSplit: number
  holeGap: number
  release: number
  /** Run length multiplier. */
  durationScale: number
}

export const DEFAULT_DISSOLVE_TUNING: DissolveTuning = {
  grainStep: 10,
  maxGrains: 900,
  duration: 2.0,
  funnelPower: 2.35,
  swirl: 0.42,
  dispersion: 7.5,
  hybridSplit: 0.32,
  holeGap: 0.08,
  release: 0.46,
  durationScale: 1,
}

const DEFAULT_PIXEL_SAND_TUNING: DissolveTuning = {
  grainStep: 2,
  maxGrains: 68000,
  duration: 1.55,
  funnelPower: 2.35,
  swirl: 0.42,
  dispersion: 7.5,
  hybridSplit: 0.32,
  holeGap: 0.08,
  release: 0.46,
  durationScale: 1,
}

/** 4×4 Bayer ordered dithering matrix (normalized 0..1) for crisp pixel-wave dissolution. */
const BAYER_4X4 = [
  0 / 16,
  8 / 16,
  2 / 16,
  10 / 16,
  12 / 16,
  4 / 16,
  14 / 16,
  6 / 16,
  3 / 16,
  11 / 16,
  1 / 16,
  9 / 16,
  15 / 16,
  7 / 16,
  13 / 16,
  5 / 16,
] as const

interface Rgb {
  r: number
  g: number
  b: number
}

interface ChartPaletteRgb {
  c1: Rgb
  c2: Rgb
  c3: Rgb
  c4: Rgb
  c5: Rgb
  ink: Rgb
  surface: Rgb
  isDark: boolean
}

let probeCtx: CanvasRenderingContext2D | null = null
const scrimResets = new WeakMap<HTMLElement, number>()
const colorCache = new Map<string, (Rgb & { a: number }) | null>()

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

function css(rgb: Rgb, alpha = 1): string {
  if (alpha >= 0.999) return `rgb(${rgb.r},${rgb.g},${rgb.b})`
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha.toFixed(3)})`
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp01(t)
  return {
    r: Math.round(a.r + (b.r - a.r) * k),
    g: Math.round(a.g + (b.g - a.g) * k),
    b: Math.round(a.b + (b.b - a.b) * k),
  }
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function easeInOutCubic(t: number): number {
  const k = clamp01(t)
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
}

function easeOutCubic(t: number): number {
  const k = clamp01(t)
  return 1 - Math.pow(1 - k, 3)
}

function easeInCubic(t: number): number {
  const k = clamp01(t)
  return k * k * k
}

function noise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return n - Math.floor(n)
}

function bayerAt(gx: number, gy: number): number {
  return BAYER_4X4[((gy & 3) << 2) | (gx & 3)]!
}

function packColor(r: number, g: number, b: number, a: number): number {
  if (LITTLE_ENDIAN) {
    return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)
  }
  return ((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)
}

/** Read the user's currently configured Bklit chart palette (`--chart-1..5`) from `:root`. */
function resolveChartPalette(): ChartPaletteRgb {
  const root = document.documentElement
  const styles = window.getComputedStyle(root)
  const isDark = root.dataset.theme === "dark"
  const read = (name: string, fallback: Rgb): Rgb =>
    resolveColor(styles.getPropertyValue(name).trim()) ?? fallback

  const c1 = read("--chart-1", isDark ? { r: 129, g: 140, b: 248 } : { r: 79, g: 70, b: 229 })
  const c2 = read("--chart-2", isDark ? { r: 250, g: 204, b: 21 } : { r: 217, g: 119, b: 6 })
  const c3 = read("--chart-3", isDark ? { r: 192, g: 132, b: 252 } : { r: 124, g: 58, b: 237 })
  const c4 = read("--chart-4", isDark ? { r: 148, g: 163, b: 184 } : { r: 100, g: 116, b: 139 })
  const c5 = read("--chart-5", isDark ? { r: 244, g: 244, b: 245 } : { r: 24, g: 24, b: 27 })
  const ink = read("--ink", isDark ? { r: 243, g: 244, b: 246 } : { r: 22, g: 30, b: 25 })
  const surface = read("--surface-1", isDark ? { r: 17, g: 17, b: 17 } : { r: 255, g: 255, b: 255 })
  return { c1, c2, c3, c4, c5, ink, surface, isDark }
}

// ============================================================
// Offscreen dialog capture (WKWebView-safe Canvas 2D repaint)
// ============================================================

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
        // Skip undecoded image.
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

// ============================================================
// Mode A: ASCII Snowy Owl (bubo mascot) morph & fly-out
// ============================================================

type OwlRole = "body" | "wing" | "speckle" | "eye" | "pupil" | "beak" | "feet"

interface OwlCell {
  col: number
  row: number
  char: string
  role: OwlRole
}

interface OwlFrameSpec {
  art: readonly string[]
  map: readonly string[]
}

const OWL_PERCHED: OwlFrameSpec = {
  art: [
    "        .::*#*::.        ",
    "      .:#@%***%@#:.      ",
    "     :#@*  . .  *@#:     ",
    "    :@% ( ● ) ( ● ) %@:  ",
    "    :@%  `-' v `-'  %@:  ",
    "    :#@*   .===.   *@#:  ",
    "     :#@%*.:::::.*%@#:   ",
    "      ':#%@@@@@@@%#:'    ",
    "        '~~=====~~'      ",
    "          ^^   ^^        ",
  ],
  map: [
    "        444141444        ",
    "      4411444441144      ",
    "     1114  4 4  4111     ",
    "    111 E P E E P E 111  ",
    "    111  EEE B EEE  111  ",
    "    2114   44444   4112  ",
    "     21114444444441112   ",
    "      321111111111123    ",
    "        33322222333      ",
    "          FF   FF        ",
  ],
}

const OWL_BLINK: OwlFrameSpec = {
  art: [
    "        .::*#*::.        ",
    "      .:#@%***%@#:.      ",
    "     :#@*  . .  *@#:     ",
    "    :@% ( - ) ( - ) %@:  ",
    "    :@%  `-' v `-'  %@:  ",
    "    :#@*   .===.   *@#:  ",
    "     :#@%*.:::::.*%@#:   ",
    "      ':#%@@@@@@@%#:'    ",
    "        '~~=====~~'      ",
    "          ^^   ^^        ",
  ],
  map: OWL_PERCHED.map,
}

const OWL_WINGS_UP: OwlFrameSpec = {
  art: [
    "  \\~=.  .::*#*::.  .=~/  ",
    "   \\\\~=#@%***%@#=~//    ",
    "    \\~#@*  . .  *@#~/    ",
    "     :@% ( ● ) ( ● ) %@: ",
    "      :@% `-' v `-' %@:  ",
    "       :#@*.===.*@#:     ",
    "        ':#%@@@%#:'      ",
    "          '~===~'        ",
    "           ^   ^         ",
  ],
  map: [
    "  3222  444141444  2223  ",
    "   33221144444112233     ",
    "    32114  4 4  41123    ",
    "     111 E P E E P E 111 ",
    "      111 EEE B EEE 111  ",
    "       2114444444112     ",
    "        32111111123      ",
    "          3322233        ",
    "           F   F         ",
  ],
}

const OWL_WINGS_DOWN: OwlFrameSpec = {
  art: [
    "        .::*#*::.        ",
    "      .:#@%***%@#:.      ",
    "     :#@*  . .  *@#:     ",
    "   .=:@% ( ● ) ( ● ) %@:=",
    "  /~~:@%  `-' v `-'  %@:~\\",
    " //~ :#@*  .===.  *@#: ~\\\\",
    "/'    ':#%@@@@@@@%#:'    '\\",
    "        '~~=====~~'      ",
    "          ^     ^        ",
  ],
  map: [
    "        444141444        ",
    "      4411444441144      ",
    "     1114  4 4  4111     ",
    "   22111 E P E E P E 1112",
    "  322111  EEE B EEE  11123",
    " 332 2114  44444  4112 233",
    "33    321111111111123    33",
    "        33322222333      ",
    "          F     F        ",
  ],
}

function parseRole(code: string | undefined): OwlRole {
  switch (code) {
    case "2":
      return "wing"
    case "3":
      return "feet"
    case "4":
      return "speckle"
    case "E":
      return "eye"
    case "P":
      return "pupil"
    case "B":
      return "beak"
    case "F":
      return "feet"
    default:
      return "body"
  }
}

function parseOwlFrame(spec: OwlFrameSpec): { cells: OwlCell[]; cols: number; rows: number } {
  const cells: OwlCell[] = []
  let maxCols = 0
  const rows = spec.art.length
  for (let row = 0; row < rows; row += 1) {
    const line = Array.from(spec.art[row] ?? "")
    const mapLine = Array.from(spec.map[row] ?? "")
    if (line.length > maxCols) maxCols = line.length
    for (let col = 0; col < line.length; col += 1) {
      const char = line[col]!
      if (char === " ") continue
      cells.push({ col, row, char, role: parseRole(mapLine[col]) })
    }
  }
  return { cells, cols: maxCols, rows }
}

const FRAME_PERCHED = parseOwlFrame(OWL_PERCHED)
const FRAME_BLINK = parseOwlFrame(OWL_BLINK)
const FRAME_UP = parseOwlFrame(OWL_WINGS_UP)
const FRAME_DOWN = parseOwlFrame(OWL_WINGS_DOWN)

function roleColor(role: OwlRole, palette: ChartPaletteRgb): Rgb {
  switch (role) {
    case "body":
      return palette.c1
    case "wing":
      return palette.c2
    case "feet":
      return palette.c3
    case "speckle":
      return palette.c4
    case "beak":
      return palette.c2
    case "eye":
      return palette.ink
    case "pupil":
      return palette.isDark ? palette.c5 : palette.ink
  }
}

const ASCII_RAMP = " .:-=+*#%@"

interface MorphGlyph {
  sx: number
  sy: number
  tx: number
  ty: number
  srcChar: string
  dstChar: string
  srcRgb: Rgb
  dstRgb: Rgb
  isOwlCell: boolean
  delay: number
  arc: number
}

interface FlightSparkle {
  bornAt: number
  ox: number
  oy: number
  vx: number
  vy: number
  char: string
  color: Rgb
}

function buildMorphGlyphs(
  surface: HTMLCanvasElement,
  bounds: DOMRect,
  dpr: number,
  owlOriginX: number,
  owlOriginY: number,
  cellW: number,
  cellH: number,
  palette: ChartPaletteRgb,
  tuning: DissolveTuning,
): MorphGlyph[] | null {
  const source = surface.getContext("2d", { willReadFrequently: true })
  if (!source) return null
  let data: Uint8ClampedArray
  try {
    data = source.getImageData(0, 0, surface.width, surface.height).data
  } catch {
    return null
  }

  const targetStep = Math.max(8, tuning.grainStep)
  const cols = Math.max(8, Math.floor(bounds.width / targetStep))
  const rows = Math.max(6, Math.floor(bounds.height / (targetStep * 1.25)))
  const scaleStep = cols * rows > tuning.maxGrains ? Math.sqrt((cols * rows) / tuning.maxGrains) : 1
  const stepX = Math.max(8, Math.round(targetStep * scaleStep))
  const stepY = Math.max(10, Math.round(targetStep * 1.25 * scaleStep))

  interface SampledCell {
    x: number
    y: number
    char: string
    rgb: Rgb
  }

  const samples: SampledCell[] = []
  const cx = bounds.left + bounds.width / 2
  const cy = bounds.top + bounds.height / 2

  for (let y = stepY / 2; y < bounds.height; y += stepY) {
    const sy = Math.min(surface.height - 1, Math.round(y * dpr))
    const rowOffset = sy * surface.width
    for (let x = stepX / 2; x < bounds.width; x += stepX) {
      const sx = Math.min(surface.width - 1, Math.round(x * dpr))
      const idx = (rowOffset + sx) * 4
      const alpha = data[idx + 3] ?? 0
      if (alpha < 25) continue

      const r = data[idx] ?? 0
      const g = data[idx + 1] ?? 0
      const b = data[idx + 2] ?? 0
      const luma = clamp01((0.299 * r + 0.587 * g + 0.114 * b) / 255)
      const density = palette.isDark ? luma : 1 - luma
      const rampIndex = Math.max(
        1,
        Math.min(ASCII_RAMP.length - 1, Math.round(density * (ASCII_RAMP.length - 1))),
      )
      samples.push({
        x: bounds.left + x,
        y: bounds.top + y,
        char: ASCII_RAMP[rampIndex]!,
        rgb: { r, g, b },
      })
    }
  }

  if (samples.length === 0) return null

  const owlCenterX = owlOriginX + (FRAME_PERCHED.cols * cellW) / 2
  const owlCenterY = owlOriginY + (FRAME_PERCHED.rows * cellH) / 2

  const owlTargets = FRAME_PERCHED.cells
    .map((cell) => {
      const tx = owlOriginX + cell.col * cellW
      const ty = owlOriginY + cell.row * cellH
      return { cell, tx, ty, angle: Math.atan2(ty - owlCenterY, tx - owlCenterX) }
    })
    .sort((a, b) => a.angle - b.angle)

  const sortedByAngle = [...samples].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  )

  const glyphs: MorphGlyph[] = []
  const usedIndices = new Set<number>()
  const totalSamples = sortedByAngle.length

  for (let i = 0; i < owlTargets.length; i += 1) {
    const target = owlTargets[i]!
    const sampleIdx = Math.min(totalSamples - 1, Math.floor((i / owlTargets.length) * totalSamples))
    usedIndices.add(sampleIdx)
    const sample = sortedByAngle[sampleIdx]!
    glyphs.push({
      sx: sample.x,
      sy: sample.y,
      tx: target.tx,
      ty: target.ty,
      srcChar: sample.char,
      dstChar: target.cell.char,
      srcRgb: sample.rgb,
      dstRgb: roleColor(target.cell.role, palette),
      isOwlCell: true,
      delay: noise(target.cell.col * 1.3, target.cell.row * 1.7) * 0.18,
      arc: (noise(target.cell.col, target.cell.row + 7) - 0.5) * 36,
    })
  }

  const paletteCycle = [palette.c1, palette.c2, palette.c3, palette.c4]
  for (let i = 0; i < sortedByAngle.length; i += 1) {
    if (usedIndices.has(i)) continue
    const sample = sortedByAngle[i]!
    const angle = Math.atan2(sample.y - cy, sample.x - cx)
    glyphs.push({
      sx: sample.x,
      sy: sample.y,
      tx: cx + Math.cos(angle) * 28,
      ty: cy + Math.sin(angle) * 22,
      srcChar: sample.char,
      dstChar: "·",
      srcRgb: sample.rgb,
      dstRgb: paletteCycle[i % paletteCycle.length]!,
      isOwlCell: false,
      delay: noise(sample.x * 0.1, sample.y * 0.1) * 0.16,
      arc: (noise(sample.y * 0.1, sample.x * 0.1) - 0.5) * 24,
    })
  }

  return glyphs
}

function makeFlightSparkles(palette: ChartPaletteRgb): FlightSparkle[] {
  const chars = ["·", "+", "*", "✦", ":"]
  const colors = [palette.c1, palette.c2, palette.c3, palette.c4]
  return Array.from({ length: 24 }, (_, i) => ({
    bornAt: 0.58 + (i / 24) * 0.34,
    ox: (noise(i * 3.1, 1.7) - 0.5) * 44,
    oy: (noise(2.3, i * 4.7) - 0.5) * 24,
    vx: -18 - noise(i, 9.1) * 32,
    vy: 10 + noise(7.4, i) * 26,
    char: chars[i % chars.length]!,
    color: colors[i % colors.length]!,
  }))
}

function runOwlAnimation(
  panel: HTMLElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  scrim: HTMLElement | null,
  palette: ChartPaletteRgb,
  config: DissolveTuning,
  onComplete: () => void,
): (() => void) | null {
  const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP)
  const surface = captureSurface(panel, dpr)
  if (!surface) return null

  const bounds = surface.bounds
  const viewW = Math.max(window.innerWidth || 0, Math.ceil(bounds.right + 80))
  const viewH = Math.max(window.innerHeight || 0, Math.ceil(bounds.bottom + 80))

  const fontSize = 13
  const cellW = 8.4
  const cellH = 14
  const owlW = FRAME_PERCHED.cols * cellW
  const owlH = FRAME_PERCHED.rows * cellH
  const owlOriginX = bounds.left + (bounds.width - owlW) / 2
  const owlOriginY = bounds.top + (bounds.height - owlH) / 2

  const glyphs = buildMorphGlyphs(
    surface.canvas,
    bounds,
    dpr,
    owlOriginX,
    owlOriginY,
    cellW,
    cellH,
    palette,
    config,
  )
  if (!glyphs) return null
  const sparkles = makeFlightSparkles(palette)

  canvas.width = Math.max(1, Math.round(viewW * dpr))
  canvas.height = Math.max(1, Math.round(viewH * dpr))
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.font = `600 ${fontSize}px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace`
  ctx.textBaseline = "middle"
  ctx.textAlign = "center"

  const duration = Math.max(600, config.duration * 1000 * config.durationScale)
  const flyDx = Math.max(260, viewW - owlOriginX + 120)
  const flyDy = -(owlOriginY + owlH + 100)

  let frame = 0
  let start = 0

  const drawOwlFrame = (
    spec: { cells: OwlCell[]; cols: number; rows: number },
    offsetX: number,
    offsetY: number,
    tiltRad: number,
    alpha: number,
  ) => {
    if (alpha <= 0.01) return
    const centerX = owlOriginX + owlW / 2 + offsetX
    const centerY = owlOriginY + owlH / 2 + offsetY
    ctx.save()
    ctx.translate(centerX, centerY)
    if (tiltRad !== 0) ctx.rotate(tiltRad)

    const aura = ctx.createRadialGradient(0, 0, 6, 0, 0, Math.max(owlW, owlH) * 0.62)
    aura.addColorStop(0, css(palette.surface, 0.78 * alpha))
    aura.addColorStop(0.7, css(palette.surface, 0.32 * alpha))
    aura.addColorStop(1, css(palette.surface, 0))
    ctx.fillStyle = aura
    ctx.beginPath()
    ctx.arc(0, 0, Math.max(owlW, owlH) * 0.62, 0, Math.PI * 2)
    ctx.fill()

    const halfW = (spec.cols * cellW) / 2
    const halfH = (spec.rows * cellH) / 2
    for (let i = 0; i < spec.cells.length; i += 1) {
      const cell = spec.cells[i]!
      ctx.fillStyle = css(roleColor(cell.role, palette), alpha)
      ctx.fillText(
        cell.char,
        cell.col * cellW - halfW + cellW / 2,
        cell.row * cellH - halfH + cellH / 2,
      )
    }
    ctx.restore()
  }

  const flightPosAt = (p: number) => {
    const f = clamp01((p - 0.58) / 0.42)
    const easeX = easeInCubic(f) * 0.85 + f * 0.15
    const easeY = easeInCubic(f) * 0.75 + easeOutCubic(f) * 0.25
    const bob = Math.sin(f * Math.PI * 6) * 8 * (1 - f * 0.35)
    return { x: flyDx * easeX, y: flyDy * easeY + bob, f }
  }

  const draw = (now: number) => {
    if (start === 0) start = now
    const progress = Math.min(1.02, (now - start) / duration)
    ctx.clearRect(0, 0, viewW, viewH)

    if (scrim) {
      scrim.style.opacity = String(1 - easeInOutCubic(clamp01((progress - 0.04) / 0.38)))
    }

    if (progress < 0.44) {
      const phaseT = progress / 0.44
      for (let i = 0; i < glyphs.length; i += 1) {
        const g = glyphs[i]!
        const local = clamp01((phaseT - g.delay) / Math.max(0.1, 1 - g.delay))
        const eased = easeInOutCubic(local)
        const x = g.sx + (g.tx - g.sx) * eased + Math.sin(eased * Math.PI) * g.arc
        const y = g.sy + (g.ty - g.sy) * eased - Math.sin(eased * Math.PI) * Math.abs(g.arc) * 0.4

        if (!g.isOwlCell) {
          const fade = 1 - easeOutCubic(local)
          if (fade <= 0.02) continue
          ctx.fillStyle = css(mixRgb(g.srcRgb, g.dstRgb, eased), fade * 0.85)
          ctx.fillText(local > 0.55 ? g.dstChar : g.srcChar, x, y)
        } else {
          ctx.fillStyle = css(mixRgb(g.srcRgb, g.dstRgb, eased), 0.92 + 0.08 * eased)
          ctx.fillText(local > 0.48 ? g.dstChar : g.srcChar, x, y)
        }
      }
    } else if (progress < 0.58) {
      const isBlinking = progress >= 0.49 && progress <= 0.54
      const settleBounce = Math.sin(((progress - 0.44) / 0.14) * Math.PI) * -3
      drawOwlFrame(isBlinking ? FRAME_BLINK : FRAME_PERCHED, 0, settleBounce, 0, 1)
    } else {
      const { x, y, f } = flightPosAt(progress)
      const flapCycle = Math.floor(f * 7.5) % 2
      const activeFrame = flapCycle === 0 ? FRAME_UP : FRAME_DOWN
      const tilt = -0.14 * Math.min(1, f * 2.2) + (flapCycle === 0 ? -0.04 : 0.04)
      const fadeOut = f > 0.82 ? 1 - (f - 0.82) / 0.18 : 1

      for (let i = 0; i < sparkles.length; i += 1) {
        const sp = sparkles[i]!
        if (progress < sp.bornAt) continue
        const age = (progress - sp.bornAt) / 0.24
        if (age >= 1) continue
        const origin = flightPosAt(sp.bornAt)
        const sx = owlOriginX + owlW / 2 + origin.x + sp.ox + sp.vx * age
        const sy = owlOriginY + owlH / 2 + origin.y + sp.oy + sp.vy * age
        ctx.fillStyle = css(sp.color, (1 - age) * 0.85)
        ctx.fillText(sp.char, sx, sy)
      }

      drawOwlFrame(activeFrame, x, y, tilt, clamp01(fadeOut))
    }

    if (progress < 1) {
      frame = requestAnimationFrame(draw)
      return
    }
    ctx.clearRect(0, 0, viewW, viewH)
    onComplete()
  }

  document.body.appendChild(canvas)
  canvas.style.left = "0px"
  canvas.style.top = "0px"
  canvas.style.width = `${viewW}px`
  canvas.style.height = `${viewH}px`
  frame = requestAnimationFrame(draw)

  return () => cancelAnimationFrame(frame)
}

// ============================================================
// Mode B: Theme-harmonized 2px Pixel Sand + Compact Aperture
// ============================================================

interface SandField {
  count: number
  step: number
  ox: Float32Array
  oy: Float32Array
  nx: Float32Array
  start: Float32Array
  span: Float32Array
  jitter: Float32Array
  phase: Float32Array
  color: Uint32Array
  tailColor: Uint32Array
}

interface PixelSpark {
  angle: number
  radius: number
  speed: number
  useSecondary: boolean
}

function buildSandParticles(
  surface: HTMLCanvasElement,
  dpr: number,
  width: number,
  height: number,
  tuning: DissolveTuning,
  palette: ChartPaletteRgb,
): SandField | null {
  const source = surface.getContext("2d", { willReadFrequently: true })
  if (!source) return null
  let data: Uint8ClampedArray
  try {
    data = source.getImageData(0, 0, surface.width, surface.height).data
  } catch {
    return null
  }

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
    tailColor: new Uint32Array(maxCount),
  }

  let n = 0
  let rowIndex = 0
  for (let y = 0; y < height; y += step, rowIndex += 1) {
    const sy = Math.min(surface.height - 1, Math.round(y * dpr))
    const rowOffset = sy * surface.width
    let colIndex = 0
    for (let x = 0; x < width; x += step, colIndex += 1) {
      const sx = Math.min(surface.width - 1, Math.round(x * dpr))
      const index = (rowOffset + sx) * 4
      const alpha = data[index + 3] ?? 0
      if (alpha < 25) continue

      const raw: Rgb = {
        r: data[index] ?? 0,
        g: data[index + 1] ?? 0,
        b: data[index + 2] ?? 0,
      }
      const bayer = bayerAt(colIndex, rowIndex)
      const ditherShift = (bayer - 0.5) * 18
      const baseRgb: Rgb = {
        r: Math.max(0, Math.min(255, Math.round(raw.r + ditherShift))),
        g: Math.max(0, Math.min(255, Math.round(raw.g + ditherShift))),
        b: Math.max(0, Math.min(255, Math.round(raw.b + ditherShift))),
      }
      const tintTarget = bayer > 0.72 ? palette.c2 : palette.c1
      const tailRgb = mixRgb(baseRgb, tintTarget, bayer > 0.55 ? 0.58 : 0.28)

      const acrossX = (x - width / 2) / (width / 2)
      const down = y / height
      const fromBottom = 1 - down
      const centerLead = Math.pow(Math.abs(acrossX), 1.45) * 0.11

      field.ox[n] = x
      field.oy[n] = y
      field.nx[n] = acrossX
      field.start[n] = Math.max(
        0,
        fromBottom * tuning.release +
          centerLead +
          (bayer - 0.5) * 0.055 +
          (noise(x, y) - 0.5) * 0.015,
      )
      field.span[n] = 0.2 + fromBottom * 0.09 + bayer * 0.03
      field.jitter[n] = (noise(x * 1.7 + 3, y * 1.7 + 11) - 0.5) * 2
      field.phase[n] = bayer * Math.PI * 2
      field.color[n] = packColor(baseRgb.r, baseRgb.g, baseRgb.b, alpha)
      field.tailColor[n] = packColor(tailRgb.r, tailRgb.g, tailRgb.b, alpha)
      n += 1
    }
  }

  field.count = n
  return n === 0 ? null : field
}

function makePixelSparks(count: number): PixelSpark[] {
  return Array.from({ length: count }, (_, idx) => ({
    angle: (idx / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35,
    radius: 10 + Math.random() * 14,
    speed: 1.4 + Math.random() * 1.6,
    useSecondary: idx % 3 === 0,
  }))
}

function drawPixelAperture(
  ctx: CanvasRenderingContext2D,
  progress: number,
  cx: number,
  cy: number,
  halfWidth: number,
  palette: ChartPaletteRgb,
  sparks: PixelSpark[],
): void {
  let strength = 0
  if (progress < 0.1) strength = 1 - Math.pow(1 - progress / 0.1, 3)
  else if (progress < 0.86) strength = 1 + Math.sin(progress * 20) * 0.04
  else if (progress < 1) strength = Math.pow(1 - (progress - 0.86) / 0.14, 2.2)
  else return
  if (strength <= 0.01) return

  const { c1: accent, c2: secondary, ink } = palette
  const w = Math.max(2, Math.round(halfWidth * 2 * strength))
  const h = Math.max(2, Math.round(4 * strength))

  ctx.save()
  ctx.translate(Math.round(cx), Math.round(cy))

  const haloRadius = Math.min(24, halfWidth * 1.45) * strength
  const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, haloRadius)
  halo.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.26 * strength})`)
  halo.addColorStop(0.55, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.08 * strength})`)
  halo.addColorStop(1, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`)
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(0, 0, haloRadius, 0, Math.PI * 2)
  ctx.fill()

  for (let index = 0; index < sparks.length; index += 1) {
    const spark = sparks[index]!
    const cycle = (progress * spark.speed + index * 0.17) % 1
    const dist = spark.radius * (1 - cycle) * strength
    if (dist < 2) continue
    const angle = spark.angle + cycle * 1.8
    const rgb = spark.useSecondary ? secondary : accent
    const alpha = Math.sin(cycle * Math.PI) * 0.72 * strength
    ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha.toFixed(3)})`
    const px = Math.round((Math.cos(angle) * dist) / 2) * 2
    const py = Math.round((Math.sin(angle) * dist * 0.45) / 2) * 2
    ctx.fillRect(px - 1, py - 1, 2, 2)
  }

  const left = -Math.round(w / 2)
  const top = -Math.round(h / 2)
  ctx.fillStyle = `rgba(${ink.r}, ${ink.g}, ${ink.b}, ${(0.72 * strength).toFixed(3)})`
  ctx.fillRect(left, top, w, h)
  ctx.fillStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${(0.65 * strength).toFixed(3)})`
  ctx.fillRect(left, top - 1, w, 1)

  if (progress > 0.9 && progress < 0.99) {
    const flash = Math.sin(((progress - 0.9) / 0.09) * Math.PI)
    ctx.fillStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${(0.85 * flash).toFixed(3)})`
    ctx.fillRect(-2, -2, 4, 4)
  }

  ctx.restore()
}

function runPixelSandAnimation(
  panel: HTMLElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  scrim: HTMLElement | null,
  palette: ChartPaletteRgb,
  config: DissolveTuning,
  onComplete: () => void,
): (() => void) | null {
  const dpr = Math.min(window.devicePixelRatio || 1, SAND_DPR_CAP)
  const surface = captureSurface(panel, dpr)
  if (!surface) return null

  const bounds = surface.bounds
  const fieldWidth = Math.round(bounds.width)
  const fieldHeight = Math.round(bounds.height)
  const holeGap = Math.min(34, Math.max(14, Math.round(fieldHeight * config.holeGap)))
  const holeX = fieldWidth / 2
  const holeY = fieldHeight + holeGap
  const apertureHalfW = Math.min(18, Math.max(11, Math.round(fieldWidth * 0.028)))
  const canvasWidth = fieldWidth
  const canvasHeight = Math.ceil(holeY + 34)

  const step = config.grainStep
  const sandCanvas = document.createElement("canvas")
  sandCanvas.width = Math.ceil(canvasWidth / step) * step
  sandCanvas.height = Math.ceil(canvasHeight / step) * step
  const sandCtx = sandCanvas.getContext("2d")
  if (!sandCtx) return null
  const sandImage = sandCtx.createImageData(sandCanvas.width, sandCanvas.height)
  const sandBuffer = new Uint32Array(sandImage.data.buffer)
  const bufferWidth = sandCanvas.width

  const field = buildSandParticles(surface.canvas, dpr, fieldWidth, fieldHeight, config, palette)
  if (!field) return null
  const sparks = makePixelSparks(8)
  const grainStep = field.step

  canvas.width = Math.max(1, Math.round(canvasWidth * dpr))
  canvas.height = Math.max(1, Math.round(canvasHeight * dpr))
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.imageSmoothingEnabled = false

  const duration = Math.max(600, config.duration * 1000 * config.durationScale)
  const funnelPower = config.funnelPower
  const swirl = config.swirl
  const isHybrid = config.dispersion > 6

  let frame = 0
  let start = 0

  const renderGrains = (progress: number) => {
    sandBuffer.fill(0)
    const { count, ox, oy, nx, start: starts, span, jitter, phase, color, tailColor } = field
    const settleGlobal = Math.min(1, progress * 1.15)
    const snap = grainStep >= 2 ? 2 : 1

    for (let index = 0; index < count; index += 1) {
      const tStart = starts[index]!
      const acrossX = nx[index]!
      let x: number
      let y: number
      let useTail = false

      if (progress <= tStart) {
        const settling = tStart > 0.001 ? progress / tStart : 0
        const sag = (1 - Math.abs(acrossX) * 0.55) * settling * settling
        const pinch = 1 - sag * 0.08 * 0.4
        x = holeX + (ox[index]! - holeX) * pinch
        y = oy[index]! + sag * 16 * settleGlobal
      } else {
        const p = (progress - tStart) / span[index]!
        if (p >= 1) continue
        useTail = p > 0.6

        const restY = oy[index]! + (1 - Math.abs(acrossX) * 0.55) * 16 * settleGlobal
        const easedY = p * p * (1.32 - 0.32 * p)
        y = restY + (holeY - restY) * easedY

        const remaining = Math.max(0, 1 - p)
        const funnel = Math.pow(remaining, funnelPower)
        const spread = Math.sin(p * Math.PI)
        const strength = isHybrid
          ? p < config.hybridSplit
            ? 1.8
            : config.dispersion
          : config.dispersion + 2
        const scatter = jitter[index]! * spread * strength * (0.25 + 0.75 * remaining)
        const swirlEnv = Math.pow(p, 1.8) * remaining
        const twist =
          swirl > 0 ? Math.sin(p * 9 + phase[index]! + acrossX * 2) * 18 * swirl * swirlEnv : 0

        x = holeX + (ox[index]! - holeX) * funnel + scatter + twist
      }

      const ix = snap > 1 ? ((x / snap) | 0) * snap : x | 0
      const iy = snap > 1 ? ((y / snap) | 0) * snap : y | 0
      if (ix < 0 || iy < 0 || ix + grainStep > bufferWidth) continue
      if (iy + grainStep > sandCanvas.height) continue

      const packed = useTail ? tailColor[index]! : color[index]!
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

  const sealAperture = (progress: number) => {
    if (progress <= 0.05 || progress >= 0.94) return
    let strength = 1
    if (progress < 0.1) strength = progress / 0.1
    else if (progress > 0.86) strength = Math.max(0, 1 - (progress - 0.86) / 0.08)
    const w = Math.max(2, Math.round(apertureHalfW * 1.7 * strength))
    if (w < 2) return
    const { ink } = palette
    ctx.save()
    ctx.fillStyle = `rgba(${ink.r}, ${ink.g}, ${ink.b}, ${(0.82 * strength).toFixed(3)})`
    ctx.fillRect(Math.round(holeX - w / 2), Math.round(holeY - 1), w, 2)
    ctx.restore()
  }

  const draw = (now: number) => {
    if (start === 0) start = now
    const progress = Math.min(1.04, (now - start) / duration)
    ctx.clearRect(0, 0, canvasWidth, canvasHeight)

    if (scrim) {
      scrim.style.opacity = String(1 - easeInOutCubic(clamp01((progress - 0.02) / 0.55)))
    }

    drawPixelAperture(ctx, Math.min(1, progress), holeX, holeY, apertureHalfW, palette, sparks)
    renderGrains(Math.min(1, progress))
    sealAperture(progress)

    if (progress < 1) {
      frame = requestAnimationFrame(draw)
      return
    }
    ctx.clearRect(0, 0, canvasWidth, canvasHeight)
    onComplete()
  }

  document.body.appendChild(canvas)
  canvas.style.left = `${bounds.left}px`
  canvas.style.top = `${bounds.top}px`
  canvas.style.width = `${canvasWidth}px`
  canvas.style.height = `${canvasHeight}px`
  frame = requestAnimationFrame(draw)

  return () => cancelAnimationFrame(frame)
}

// ============================================================
// Public component
// ============================================================

export function ParticleDissolve({
  onDone,
  tuning,
  variant,
}: {
  onDone: () => void
  /** Optional overrides; the run is read once when the layer mounts. */
  tuning?: Partial<DissolveTuning>
  /** Optional explicit animation variant; defaults to `saveAnimationAtom`. */
  variant?: SaveAnimation
}) {
  const storedVariant = useAtomValue(saveAnimationAtom)
  const resolvedVariant = variant ?? storedVariant
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const tuningRef = useRef(tuning)
  tuningRef.current = tuning
  const variantRef = useRef(resolvedVariant)
  variantRef.current = resolvedVariant

  useEffect(() => {
    const mode = variantRef.current
    const panel = anchorRef.current?.parentElement
    if (!panel || mode === "none") {
      onDoneRef.current()
      return
    }

    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      onDoneRef.current()
      return
    }

    let fallbackCanvas: HTMLCanvasElement | null = null

    panel.classList.remove("bubo-dissolve")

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

    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      onDoneRef.current()
    }

    const palette = resolveChartPalette()
    const baseTuning = mode === "pixel-sand" ? DEFAULT_PIXEL_SAND_TUNING : DEFAULT_DISSOLVE_TUNING
    const config: DissolveTuning = { ...baseTuning, ...tuningRef.current }

    let cancelRun: (() => void) | null = null
    if (mode === "pixel-sand") {
      // Capture at 1x CSS resolution for fast readback; WebGL2 still renders at full retina DPR.
      const surface = captureSurface(panel, 1)
      if (surface) {
        const sCtx = surface.canvas.getContext("2d")
        if (sCtx) {
          const imageData = sCtx.getImageData(0, 0, surface.canvas.width, surface.canvas.height)
          cancelRun = startPromptMatterSandWebGL({
            imageData,
            rect: surface.bounds,
            palette: [palette.c1, palette.c2, palette.c3],
            isDark: palette.isDark,
            scrim,
            layerAttr: LAYER_ATTR,
            onDone: finish,
          })
        }
      }
      if (!cancelRun) {
        fallbackCanvas = document.createElement("canvas")
        fallbackCanvas.setAttribute("aria-hidden", "true")
        fallbackCanvas.className = "bubo-dissolve__canvas"
        fallbackCanvas.setAttribute(LAYER_ATTR, "")
        const ctx = fallbackCanvas.getContext("2d")
        if (ctx) {
          cancelRun = runPixelSandAnimation(
            panel,
            fallbackCanvas,
            ctx,
            scrim,
            palette,
            config,
            finish,
          )
        }
      }
    } else {
      fallbackCanvas = document.createElement("canvas")
      fallbackCanvas.setAttribute("aria-hidden", "true")
      fallbackCanvas.className = "bubo-dissolve__canvas"
      fallbackCanvas.setAttribute(LAYER_ATTR, "")
      const ctx = fallbackCanvas.getContext("2d")
      if (ctx) {
        cancelRun = runOwlAnimation(panel, fallbackCanvas, ctx, scrim, palette, config, finish)
      }
    }

    if (!cancelRun) {
      if (scrim) {
        scrim.style.opacity = ""
        scrim.style.pointerEvents = ""
      }
      finish()
      return
    }

    panel.classList.add("bubo-dissolve")

    return () => {
      cancelRun()
      panel.classList.remove("bubo-dissolve")
      if (scrim) {
        scrim.style.pointerEvents = ""
        scrimResets.set(
          scrim,
          window.setTimeout(() => {
            scrimResets.delete(scrim)
            scrim.style.opacity = ""
          }, 320),
        )
      }
      fallbackCanvas?.remove()
    }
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
