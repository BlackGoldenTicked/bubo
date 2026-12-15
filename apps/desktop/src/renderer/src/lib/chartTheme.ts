/**
 * @purpose Define Bklit chart palettes, visual styles, and the reactive hook used by all charts.
 * @role    Shared chart theming bridge between Settings UI, DOM attributes, and Bklit chart wrappers.
 * @deps    Jotai atoms from uiAtoms.
 * @gotcha  Palette colors live in CSS custom properties (`bklit-charts.css`) keyed by
 *          `data-chart-palette` and `data-theme`, so switching themes repaints without remounting.
 */

import { useAtomValue } from "jotai"
import {
  chartPaletteAtom,
  chartStyleAtom,
  type ChartPalette,
  type ChartStyle,
} from "./state/uiAtoms"

export interface ChartPaletteMeta {
  id: ChartPalette
  label: string
  hint: string
  /** Preview swatches shown in Settings (5 series colors). */
  swatches: readonly [string, string, string, string, string]
}

export interface ChartStyleMeta {
  id: ChartStyle
  label: string
  hint: string
}

export const CHART_PALETTES: readonly ChartPaletteMeta[] = [
  {
    id: "primary",
    label: "靛蓝经典",
    hint: "Bklit 默认 · 靛蓝 / 琥珀 / 紫罗兰",
    swatches: ["#5b5ef4", "#eab308", "#7c3aed", "#64748b", "#18181b"],
  },
  {
    id: "bubo",
    label: "跟随界面",
    hint: "与当前 bubo / Lumno 皮肤主色同步",
    swatches: ["var(--accent)", "var(--green)", "var(--red)", "#3b82f6", "#a855f7"],
  },
  {
    id: "ocean",
    label: "深海蓝青",
    hint: "蓝 / 青 / 碧绿 / 靛蓝 / 天蓝",
    swatches: ["#2563eb", "#06b6d4", "#14b8a6", "#6366f1", "#38bdf8"],
  },
  {
    id: "sunset",
    label: "暖阳日落",
    hint: "橘红 / 玫瑰 / 琥珀 / 暮紫 / 绯粉",
    swatches: ["#f97316", "#f43f5e", "#f59e0b", "#9333ea", "#ec4899"],
  },
  {
    id: "grove",
    label: "森境翠绿",
    hint: "翡翠 / 青柠 / 松绿 / 暖琥珀 / 石灰",
    swatches: ["#10b981", "#84cc16", "#0d9488", "#d97706", "#78716c"],
  },
  {
    id: "vivid",
    label: "霓虹多彩",
    hint: "紫罗兰 / 玫红 / 荧光青 / 柠绿 / 橙红",
    swatches: ["#8b5cf6", "#ec4899", "#06b6d4", "#84cc16", "#f97316"],
  },
  {
    id: "monochrome",
    label: "极简灰度",
    hint: "克制的石板灰阶，聚焦数字本身",
    swatches: ["#18181b", "#52525b", "#71717a", "#a1a1aa", "#d4d4d8"],
  },
] as const

export const CHART_STYLES: readonly ChartStyleMeta[] = [
  { id: "rich", label: "渐变质感", hint: "柔和渐变填充、细网格与圆角柱体" },
  { id: "classic", label: "经典线条", hint: "轻盈填色、清晰网格与均衡笔触" },
  { id: "minimal", label: "极简无网", hint: "隐藏网格线，突出走势与数据点" },
] as const

export const CHART_PALETTE_IDS: readonly ChartPalette[] = CHART_PALETTES.map((p) => p.id)
export const CHART_STYLE_IDS: readonly ChartStyle[] = CHART_STYLES.map((s) => s.id)

export function resolveChartPalette(stored: unknown): ChartPalette {
  return CHART_PALETTE_IDS.includes(stored as ChartPalette) ? (stored as ChartPalette) : "primary"
}

export function resolveChartStyle(stored: unknown): ChartStyle {
  return CHART_STYLE_IDS.includes(stored as ChartStyle) ? (stored as ChartStyle) : "rich"
}

/** Ordered CSS variables for multi-series charts. */
export const CHART_SERIES_VARS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const

export function chartSeriesColor(index: number): string {
  return CHART_SERIES_VARS[
    ((index % CHART_SERIES_VARS.length) + CHART_SERIES_VARS.length) % CHART_SERIES_VARS.length
  ]!
}

export interface ResolvedChartTheme {
  palette: ChartPalette
  style: ChartStyle
  showGrid: boolean
  areaFillOpacity: number
  strokeWidth: number
  barRadius: number
  animationDuration: number
  seriesColor: (index: number) => string
}

export function useChartTheme(): ResolvedChartTheme {
  const palette = resolveChartPalette(useAtomValue(chartPaletteAtom))
  const style = resolveChartStyle(useAtomValue(chartStyleAtom))

  if (style === "minimal") {
    return {
      palette,
      style,
      showGrid: false,
      areaFillOpacity: 0.08,
      strokeWidth: 1.75,
      barRadius: 2,
      animationDuration: 500,
      seriesColor: chartSeriesColor,
    }
  }
  if (style === "classic") {
    return {
      palette,
      style,
      showGrid: true,
      areaFillOpacity: 0.16,
      strokeWidth: 2,
      barRadius: 3,
      animationDuration: 650,
      seriesColor: chartSeriesColor,
    }
  }
  // "rich"
  return {
    palette,
    style,
    showGrid: true,
    areaFillOpacity: 0.32,
    strokeWidth: 2.25,
    barRadius: 5,
    animationDuration: 850,
    seriesColor: chartSeriesColor,
  }
}
