/**
 * @purpose Reusable Bklit BarChart wrapper for ranked comparisons and signed P&L bars.
 * @role    Compact comparison chart used by subscriptions, loans, and investments pages.
 * @deps    Bklit BarChart, Bar, BarXAxis, Grid, ChartTooltip, and chartTheme.
 * @gotcha  Uses `colorKey` so positive/negative P&L or multi-hue items style per bar cleanly.
 */

import { useMemo } from "react"
import { chartSeriesColor, useChartTheme } from "@/lib/chartTheme"
import { BarChart } from "./bklit/bar-chart"
import { Bar } from "./bklit/bar"
import { BarXAxis } from "./bklit/bar-x-axis"
import { Grid } from "./bklit/grid"
import { ChartTooltip } from "./bklit/tooltip/chart-tooltip"

export interface RankBarItem {
  id: string
  label: string
  value: number
  sublabel?: string
}

interface Props {
  items: RankBarItem[]
  height?: number
  /** When true, color positive bars `--chart-positive` and negative bars `--chart-negative`. */
  signed?: boolean
  formatValue: (value: number) => string
}

export function HorizontalRankBars({ items, height = 164, signed = false, formatValue }: Props) {
  const theme = useChartTheme()

  const rows = useMemo(
    () =>
      items.slice(0, 8).map((item, idx) => ({
        label: item.label.length > 7 ? `${item.label.slice(0, 6)}…` : item.label,
        fullLabel: item.label,
        sublabel: item.sublabel ?? "",
        value: item.value,
        barColor: signed
          ? item.value >= 0
            ? "var(--chart-positive)"
            : "var(--chart-negative)"
          : chartSeriesColor(idx),
      })),
    [items, signed],
  )

  if (rows.length === 0) return null

  return (
    <div className="bklit-chart-surface relative w-full" style={{ height }}>
      <BarChart
        data={rows}
        xDataKey="label"
        aspectRatio=""
        barGap={0.3}
        margin={{ top: 8, right: 6, bottom: 26, left: 6 }}
        animationDuration={theme.animationDuration}
        className="h-full w-full"
      >
        {theme.showGrid && <Grid horizontal vertical={false} numTicksRows={3} />}
        <Bar
          dataKey="value"
          fill="var(--chart-1)"
          colorKey="barColor"
          lineCap={theme.barRadius}
          fadedOpacity={0.32}
        />
        <BarXAxis showAllLabels />
        <ChartTooltip
          showDatePill={false}
          content={({ point }) => (
            <div className="whitespace-nowrap px-2.5 py-1.5">
              <div className="text-[11px] font-medium text-[var(--ink)]">
                {String(point.fullLabel ?? "")}
              </div>
              {Boolean(point.sublabel) && (
                <div className="text-[10px] text-[var(--ink-4)]">
                  {String(point.sublabel)}
                </div>
              )}
              <div className="mt-0.5 font-['IBM_Plex_Mono'] text-[12px] font-semibold text-[var(--ink)]">
                {formatValue(Number(point.value ?? 0))}
              </div>
            </div>
          )}
        />
      </BarChart>
    </div>
  )
}
