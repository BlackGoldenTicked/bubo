/**
 * @purpose Render monthly cashflow trend charts for overview and analysis using Bklit UI.
 * @role    Reusable renderer chart components for income, expense, and net cashflow.
 * @deps    Bklit BarChart, ComposedChart, SeriesBar, Line, Grid, XAxis, BarXAxis, ChartTooltip.
 * @gotcha  Charts summarize past cashflow only; they must not imply asset reconciliation.
 */

import { useMemo, useRef } from "react"
import { useCurrencyMoney } from "@/lib/useMoney"
import { useChartTheme } from "@/lib/chartTheme"
import { BarChart } from "./bklit/bar-chart"
import { Bar } from "./bklit/bar"
import { BarXAxis } from "./bklit/bar-x-axis"
import { ComposedChart } from "./bklit/composed-chart"
import { SeriesBar } from "./bklit/series-bar"
import { Line } from "./bklit/line"
import { Grid } from "./bklit/grid"
import { XAxis } from "./bklit/x-axis"
import { useChart } from "./bklit/chart-context"
import { ChartTooltip } from "./bklit/tooltip/chart-tooltip"

export interface MonthlyCashflowTrendPoint {
  month: string
  income: string
  expense: string
  net: string
  currency: string
}

interface ChartRow extends Record<string, unknown> {
  month: string
  date: Date
  label: string
  income: number
  expense: number
  net: number
  netColor: string
}

function monthToDate(month: string): Date {
  const [y, m] = month.split("-").map(Number)
  return new Date(y || 2026, (m || 1) - 1, 1)
}

function rowsFromTrend(data: MonthlyCashflowTrendPoint[]): ChartRow[] {
  return data.map((row) => {
    const net = Number(row.net || 0)
    return {
      month: row.month,
      date: monthToDate(row.month),
      label: `${Number(row.month.slice(5, 7))}月`,
      income: Number(row.income || 0),
      expense: Number(row.expense || 0),
      net,
      netColor: net >= 0 ? "var(--chart-positive)" : "var(--chart-negative)",
    }
  })
}

function TrendTooltipContent({ point }: { point: Record<string, unknown> }) {
  const fmtc = useCurrencyMoney()
  const income = Number(point.income ?? 0)
  const expense = Number(point.expense ?? 0)
  const net = Number(point.net ?? 0)
  const label = String(point.label ?? "")
  const month = String(point.month ?? "")
  const values = [
    { key: "income", label: "收入", value: income, color: "var(--chart-positive)" },
    { key: "expense", label: "支出", value: expense, color: "var(--chart-negative)" },
    {
      key: "net",
      label: "结余",
      value: net,
      color: net >= 0 ? "var(--chart-positive)" : "var(--chart-negative)",
    },
  ]

  return (
    <div className="whitespace-nowrap px-2.5 py-2 text-[var(--ink)]">
      <div className="mb-1.5 text-[10.5px] text-[var(--ink-4)]">
        {label} · {month}
      </div>
      <div className="grid gap-1">
        {values.map((item) => (
          <div
            key={item.key}
            className="grid grid-cols-[34px_1fr] items-baseline gap-2.5 text-[11.5px]"
          >
            <span className="text-[var(--ink-4)]">{item.label}</span>
            <span
              className="text-right font-['IBM_Plex_Mono'] font-semibold"
              style={{ color: item.color }}
            >
              {item.key === "net" && item.value >= 0 ? "+" : item.value < 0 ? "−" : ""}
              {fmtc(Math.abs(item.value))}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function HoveredMonthSync({ hoveredRef }: { hoveredRef: React.MutableRefObject<number | null> }) {
  const { hoveredBarIndex, tooltipData } = useChart()
  hoveredRef.current = hoveredBarIndex ?? tooltipData?.index ?? null
  return null
}

export function MonthlyNetBars({
  data,
  height = 86,
  showAxis = false,
  onMonthClick,
}: {
  data: MonthlyCashflowTrendPoint[]
  height?: number
  showAxis?: boolean
  onMonthClick?: (month: string) => void
}) {
  const theme = useChartTheme()
  const rows = useMemo(() => rowsFromTrend(data), [data])
  const hoveredRef = useRef<number | null>(null)

  if (rows.length === 0) return <div style={{ height }} />

  return (
    <div
      className={`bklit-chart-surface relative w-full ${onMonthClick ? "cursor-pointer" : ""}`}
      style={{ height }}
      onClick={() => {
        if (!onMonthClick) return
        const idx = hoveredRef.current
        const row = idx != null ? rows[idx] : undefined
        if (row) onMonthClick(row.month)
      }}
    >
      <BarChart
        data={rows}
        xDataKey="label"
        aspectRatio=""
        barGap={0.28}
        margin={{ top: 8, right: 4, bottom: showAxis ? 26 : 4, left: 4 }}
        animationDuration={theme.animationDuration}
        className="h-full w-full"
      >
        <HoveredMonthSync hoveredRef={hoveredRef} />
        {theme.showGrid && <Grid horizontal vertical={false} numTicksRows={3} />}
        <Bar
          dataKey="net"
          fill="var(--chart-positive)"
          colorKey="netColor"
          lineCap={theme.barRadius}
          fadedOpacity={0.3}
        />
        {showAxis && <BarXAxis showAllLabels={rows.length <= 12} />}
        <ChartTooltip
          showDatePill={false}
          content={({ point }) => <TrendTooltipContent point={point} />}
        />
      </BarChart>
    </div>
  )
}

export function MonthlyCashflowCombo({
  data,
  height = 230,
  onMonthClick,
}: {
  data: MonthlyCashflowTrendPoint[]
  height?: number
  onMonthClick?: (month: string) => void
}) {
  const theme = useChartTheme()
  const rows = useMemo(() => rowsFromTrend(data), [data])
  const labels = useMemo(() => rows.map((r) => r.label), [rows])
  const hoveredRef = useRef<number | null>(null)

  if (rows.length === 0) return <div style={{ height }} />

  return (
    <div
      className={`bklit-chart-surface relative w-full ${onMonthClick ? "cursor-pointer" : ""}`}
      style={{ height }}
      onClick={() => {
        if (!onMonthClick) return
        const idx = hoveredRef.current
        const row = idx != null ? rows[idx] : undefined
        if (row) onMonthClick(row.month)
      }}
    >
      <ComposedChart
        data={rows}
        xDataKey="date"
        aspectRatio=""
        barGap={4}
        maxBarSize={18}
        margin={{ top: 12, right: 10, bottom: 28, left: 10 }}
        animationDuration={theme.animationDuration}
        className="h-full w-full"
      >
        <HoveredMonthSync hoveredRef={hoveredRef} />
        {theme.showGrid && <Grid horizontal vertical={false} numTicksRows={4} />}
        <SeriesBar
          dataKey="income"
          fill="var(--chart-positive)"
          radius={theme.barRadius}
          fadedOpacity={0.32}
        />
        <SeriesBar
          dataKey="expense"
          fill="var(--chart-negative)"
          radius={theme.barRadius}
          fadedOpacity={0.32}
        />
        <Line
          dataKey="net"
          stroke="var(--chart-1)"
          strokeWidth={theme.strokeWidth}
          fadeEdges={false}
        />
        <XAxis labels={labels} numTicks={Math.min(rows.length, 12)} />
        <ChartTooltip
          showDatePill={false}
          content={({ point }) => <TrendTooltipContent point={point} />}
        />
      </ComposedChart>
    </div>
  )
}
