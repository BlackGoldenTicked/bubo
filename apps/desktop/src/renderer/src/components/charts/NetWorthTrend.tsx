/**
 * @purpose Render the net worth trend finance chart component using Bklit UI.
 * @role    Reusable renderer chart used by dashboard overview and summary cards.
 * @deps    Bklit AreaChart, Area, Grid, ChartTooltip, chartTheme, and money formatters.
 * @gotcha  Charts must preserve the distinction between cashflow, snapshots, and forecasts.
 */

import { useMemo } from "react"
import { useCurrencyMoney } from "@/lib/useMoney"
import { useChartTheme } from "@/lib/chartTheme"
import { AreaChart } from "./bklit/area-chart"
import { Area } from "./bklit/area"
import { Grid } from "./bklit/grid"
import { ChartTooltip } from "./bklit/tooltip/chart-tooltip"

interface Props {
  data: number[]
  height?: number
}

export function NetWorthTrend({ data, height = 84 }: Props) {
  const fmtc = useCurrencyMoney()
  const theme = useChartTheme()

  const chartData = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const count = data.length
    return data.map((value, index) => {
      const date = new Date(today)
      date.setDate(today.getDate() - (count - 1 - index))
      const label =
        index === count - 1 ? "今天" : `${date.getMonth() + 1}/${date.getDate()}`
      return { date, value, label }
    })
  }, [data])

  if (chartData.length === 0) {
    return <div style={{ height }} />
  }

  return (
    <div className="bklit-chart-surface relative w-full" style={{ height }}>
      <AreaChart
        data={chartData}
        xDataKey="date"
        aspectRatio=""
        margin={{ top: 6, right: 2, bottom: 2, left: 2 }}
        animationDuration={theme.animationDuration}
        className="h-full w-full"
      >
        {theme.showGrid && <Grid horizontal vertical={false} numTicksRows={2} />}
        <Area
          dataKey="value"
          fill="var(--chart-1)"
          stroke="var(--chart-1)"
          strokeWidth={theme.strokeWidth}
          fillOpacity={theme.areaFillOpacity}
          fadeEdges={theme.style === "rich"}
        />
        <ChartTooltip
          showDatePill={false}
          content={({ point }) => (
            <div className="whitespace-nowrap px-2.5 py-1.5">
              <div className="text-[10px] text-[var(--ink-4)]">{String(point.label ?? "")}</div>
              <div className="font-['IBM_Plex_Mono'] text-[12px] font-semibold text-[var(--ink)]">
                {fmtc(Number(point.value ?? 0))}
              </div>
            </div>
          )}
        />
      </AreaChart>
    </div>
  )
}
