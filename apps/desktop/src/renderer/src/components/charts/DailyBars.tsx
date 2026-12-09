/**
 * @purpose Render the daily bars finance chart component using Bklit UI.
 * @role    Reusable renderer chart used by dashboard overview and cashflow imports pages.
 * @deps    Bklit BarChart, Bar, ChartTooltip, useChart, chartTheme, and money formatters.
 * @gotcha  Charts must preserve the distinction between cashflow, snapshots, and forecasts.
 */

import { useMemo, useRef } from "react"
import { useCurrencyMoney } from "@/lib/useMoney"
import { useChartTheme } from "@/lib/chartTheme"
import { BarChart } from "./bklit/bar-chart"
import { Bar } from "./bklit/bar"
import { useChart } from "./bklit/chart-context"
import { ChartTooltip } from "./bklit/tooltip/chart-tooltip"

interface Props {
  data: number[]
  color?: string
  todayIndex?: number
  height?: number
  labels?: string[]
  selectedIndex?: number | null
  onBarClick?: (index: number) => void
}

function HoverIndexSync({ hoveredRef }: { hoveredRef: React.MutableRefObject<number | null> }) {
  const { hoveredBarIndex } = useChart()
  hoveredRef.current = hoveredBarIndex ?? null
  return null
}

export function DailyBars({
  data,
  color = "var(--chart-1)",
  todayIndex,
  height = 60,
  labels,
  selectedIndex,
  onBarClick,
}: Props) {
  const fmtc = useCurrencyMoney()
  const theme = useChartTheme()
  const hoveredRef = useRef<number | null>(null)
  const lastIdx = todayIndex ?? data.length - 1

  const chartData = useMemo(
    () =>
      data.map((value, index) => {
        const isSelected = index === selectedIndex
        const isToday = index === lastIdx
        const pct = Math.round((0.38 + (index / Math.max(1, data.length)) * 0.52) * 100)
        const barColor = isSelected
          ? "var(--chart-2)"
          : isToday
            ? color
            : `color-mix(in oklab, ${color} ${pct}%, transparent)`
        return {
          key: String(index),
          index,
          value,
          label: labels?.[index] ?? (isToday ? "今天" : `${lastIdx - index} 天前`),
          barColor,
        }
      }),
    [color, data, labels, lastIdx, selectedIndex],
  )

  if (chartData.length === 0) {
    return <div style={{ height }} />
  }

  return (
    <div
      className={`bklit-chart-surface relative w-full ${onBarClick ? "cursor-pointer" : ""}`}
      style={{ height }}
      onClick={() => {
        if (!onBarClick) return
        const idx = hoveredRef.current
        if (idx != null && idx >= 0 && idx < chartData.length) {
          onBarClick(idx)
        }
      }}
    >
      <BarChart
        data={chartData}
        xDataKey="key"
        aspectRatio=""
        barGap={0.18}
        margin={{ top: 4, right: 0, bottom: 2, left: 0 }}
        animationDuration={theme.animationDuration}
        className="h-full w-full"
      >
        <HoverIndexSync hoveredRef={hoveredRef} />
        <Bar
          dataKey="value"
          fill={color}
          colorKey="barColor"
          lineCap={Math.min(theme.barRadius, 3)}
          fadedOpacity={0.35}
        />
        <ChartTooltip
          showDatePill={false}
          content={({ point }) => (
            <div className="whitespace-nowrap px-2.5 py-1.5">
              <div className="mb-0.5 text-[10.5px] text-[var(--ink-4)]">
                {String(point.label ?? "")}
              </div>
              <div className="font-['IBM_Plex_Mono'] text-[12px] font-semibold text-[var(--ink)]">
                {fmtc(Number(point.value ?? 0))}
              </div>
            </div>
          )}
        />
      </BarChart>
      <div
        className="pointer-events-none absolute right-0 bottom-0 left-0 h-px bg-[var(--hair)]"
        aria-hidden
      />
    </div>
  )
}
