/**
 * @purpose Reusable Bklit donut/pie chart for category, asset, subscription, and investment shares.
 * @role    Interactive breakdown chart with hover center readout and optional click-to-filter.
 * @deps    Bklit PieChart, PieSlice, PieCenter, chartTheme, and money formatters.
 * @gotcha  Honors the active chart palette while allowing callers to keep domain category colors
 *          when the "bubo" palette is selected.
 */

import { useMemo, useState } from "react"
import { chartSeriesColor, useChartTheme } from "@/lib/chartTheme"
import { PieChart } from "./bklit/pie-chart"
import { PieSlice } from "./bklit/pie-slice"
import { PieCenter } from "./bklit/pie-center"

export interface DonutSegment {
  id: string
  label: string
  value: number
  color?: string
}

interface Props {
  segments: DonutSegment[]
  size?: number
  innerRadiusRatio?: number
  centerLabel?: string
  formatValue: (value: number) => string
  selectedId?: string | null
  onSelect?: (segment: DonutSegment) => void
  /** When true, always use the active Bklit palette instead of segment.color. */
  usePaletteColors?: boolean
}

export function CategoryDonut({
  segments,
  size = 152,
  innerRadiusRatio = 0.62,
  centerLabel = "合计",
  formatValue,
  selectedId,
  onSelect,
  usePaletteColors = false,
}: Props) {
  const theme = useChartTheme()
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)

  const items = useMemo(
    () =>
      segments
        .filter((seg) => seg.value > 0)
        .map((seg, idx) => ({
          ...seg,
          resolvedColor:
            usePaletteColors || theme.palette !== "bubo" || !seg.color
              ? chartSeriesColor(idx)
              : seg.color,
        })),
    [segments, theme.palette, usePaletteColors],
  )

  const total = useMemo(() => items.reduce((sum, item) => sum + item.value, 0), [items])

  const pieData = useMemo(
    () =>
      items.map((item) => ({
        label: item.label,
        value: item.value,
        color: item.resolvedColor,
      })),
    [items],
  )

  if (items.length === 0 || total <= 0) return null

  const innerRadius = Math.round((size / 2 - 12) * innerRadiusRatio)
  const activeItem =
    hoveredIndex != null
      ? items[hoveredIndex]
      : selectedId
        ? items.find((item) => item.id === selectedId)
        : null

  return (
    <div
      className={`bklit-chart-surface relative inline-flex items-center justify-center ${onSelect ? "cursor-pointer" : ""}`}
      style={{ width: size, height: size }}
      onClick={() => {
        if (!onSelect || hoveredIndex == null) return
        const target = items[hoveredIndex]
        if (target) onSelect(target)
      }}
    >
      <PieChart
        data={pieData}
        size={size}
        innerRadius={innerRadius}
        padAngle={items.length > 1 ? 0.025 : 0}
        cornerRadius={theme.style === "minimal" ? 2 : 4}
        hoverOffset={6}
        hoveredIndex={hoveredIndex}
        onHoverChange={setHoveredIndex}
      >
        {pieData.map((slice, index) => (
          <PieSlice
            key={items[index]!.id}
            index={index}
            color={slice.color}
            hoverEffect={theme.style === "minimal" ? "none" : "translate"}
            showGlow={theme.style === "rich"}
          />
        ))}
        <PieCenter>
          {() => {
            const label = activeItem ? activeItem.label : centerLabel
            const valueText = activeItem
              ? `${Math.round((activeItem.value / total) * 100)}%`
              : formatValue(total)
            return (
              <div className="pointer-events-none flex w-full flex-col items-center justify-center gap-0.5 px-2 text-center">
                <div className="max-w-full truncate text-[10px] leading-tight text-[var(--ink-4)]">
                  {label}
                </div>
                <div className="font-['IBM_Plex_Mono'] text-[13px] font-semibold leading-tight text-[var(--ink)]">
                  {valueText}
                </div>
                {activeItem && (
                  <div className="font-['IBM_Plex_Mono'] text-[10px] leading-tight text-[var(--ink-4)]">
                    {formatValue(activeItem.value)}
                  </div>
                )}
              </div>
            )
          }}
        </PieCenter>
      </PieChart>
    </div>
  )
}
