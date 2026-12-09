/**
 * @purpose Unit tests for Bklit chart palette and style resolution helpers.
 * @role    Regression sensor for chartTheme defaults, validation, and cyclic palette indexing.
 * @deps    Vitest and chartTheme helpers.
 * @gotcha  Invalid persisted values must fall back cleanly instead of writing invalid DOM attributes.
 */

import { describe, expect, it } from "vitest"
import {
  CHART_PALETTES,
  CHART_STYLES,
  chartSeriesColor,
  resolveChartPalette,
  resolveChartStyle,
} from "../lib/chartTheme"

describe("chartTheme", () => {
  it("resolves valid palettes and falls back to primary on unknown values", () => {
    for (const palette of CHART_PALETTES) {
      expect(resolveChartPalette(palette.id)).toBe(palette.id)
    }
    expect(resolveChartPalette("unknown")).toBe("primary")
    expect(resolveChartPalette(null)).toBe("primary")
  })

  it("resolves valid styles and falls back to rich on unknown values", () => {
    for (const style of CHART_STYLES) {
      expect(resolveChartStyle(style.id)).toBe(style.id)
    }
    expect(resolveChartStyle("invalid")).toBe("rich")
    expect(resolveChartStyle(undefined)).toBe("rich")
  })

  it("cycles chart series CSS tokens safely for any index", () => {
    expect(chartSeriesColor(0)).toBe("var(--chart-1)")
    expect(chartSeriesColor(4)).toBe("var(--chart-5)")
    expect(chartSeriesColor(5)).toBe("var(--chart-1)")
    expect(chartSeriesColor(-1)).toBe("var(--chart-5)")
  })
})
