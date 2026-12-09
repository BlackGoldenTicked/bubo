/**
 * @purpose Render a daily spending calendar heatmap using Bklit UI HeatmapChart.
 * @role    Visualizes spending intensity across weeks and weekdays on the Cashflow page.
 * @deps    Bklit HeatmapChart, HeatmapCells, HeatmapXAxis, HeatmapYAxis, HeatmapTooltip, HeatmapLegend.
 * @gotcha  Quantizes daily spend into 0..4 levels for Bklit's sequential `--chart-scale-*` palette
 *          while displaying the exact formatted currency amount in the tooltip.
 */

import { useMemo } from "react"
import { useCurrencyMoney } from "@/lib/useMoney"
import { HeatmapChart } from "./bklit/heatmap/heatmap-chart"
import { HeatmapCells } from "./bklit/heatmap/heatmap-cells"
import { HeatmapXAxis } from "./bklit/heatmap/heatmap-x-axis"
import { HeatmapYAxis } from "./bklit/heatmap/heatmap-y-axis"
import { HeatmapTooltip } from "./bklit/heatmap/heatmap-tooltip"
import { HeatmapLegend } from "./bklit/heatmap/heatmap-legend"
import type { HeatmapColumn } from "./bklit/heatmap/heatmap-context"

export interface DailySpendPoint {
  date: string
  amount: number
}

interface Props {
  points: DailySpendPoint[]
  weeks?: number
}

function dateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

export function SpendingHeatmap({ points, weeks = 16 }: Props) {
  const fmtc = useCurrencyMoney()

  const { columns, amountByDate } = useMemo(() => {
    const byDate = new Map<string, number>()
    for (const p of points) {
      if (p.amount <= 0) continue
      byDate.set(p.date, (byDate.get(p.date) ?? 0) + p.amount)
    }

    const values = [...byDate.values()].filter((v) => v > 0).sort((a, b) => a - b)
    const q1 = values[Math.floor(values.length * 0.25)] ?? 0
    const q2 = values[Math.floor(values.length * 0.5)] ?? 0
    const q3 = values[Math.floor(values.length * 0.75)] ?? 0

    const end = new Date()
    end.setHours(0, 0, 0, 0)
    // Align start to Sunday `weeks` weeks ago.
    const start = new Date(end)
    start.setDate(end.getDate() - (weeks * 7 - 1))
    start.setDate(start.getDate() - start.getDay())

    const cols: HeatmapColumn[] = []
    const cursor = new Date(start)
    let colIdx = 0
    while (cursor <= end) {
      const bins = []
      for (let day = 0; day < 7; day += 1) {
        const d = new Date(cursor)
        const key = dateKey(d)
        const amt = byDate.get(key) ?? 0
        let count = 0
        if (amt > 0) {
          if (amt <= q1) count = 2
          else if (amt <= q2) count = 5
          else if (amt <= q3) count = 10
          else count = 15
        }
        bins.push({ bin: day, count, date: d })
        cursor.setDate(cursor.getDate() + 1)
      }
      cols.push({ bin: colIdx, bins })
      colIdx += 1
    }
    return { columns: cols, amountByDate: byDate }
  }, [points, weeks])

  return (
    <div className="bklit-chart-surface w-full">
      <HeatmapChart
        data={columns}
        layout="fluid"
        gap={3}
        margin={{ top: 20, right: 4, bottom: 4, left: 28 }}
        className="w-full"
      >
        <HeatmapXAxis />
        <HeatmapYAxis labelFormat="initial" />
        <HeatmapCells cornerRadius={3} />
        <HeatmapTooltip
          formatLabel={(_count, date) => {
            const amt = amountByDate.get(dateKey(date)) ?? 0
            return amt > 0 ? `支出 ${fmtc(amt)}` : "无支出"
          }}
        />
      </HeatmapChart>
      <div className="mt-1.5 flex justify-end">
        <HeatmapLegend lessLabel="少" moreLabel="多" />
      </div>
    </div>
  )
}
