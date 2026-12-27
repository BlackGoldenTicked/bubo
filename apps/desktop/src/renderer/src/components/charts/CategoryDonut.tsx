/**
 * @purpose Reusable Bklit donut/pie chart for category, asset, subscription, and investment shares.
 * @role    Interactive breakdown chart with hover center readout and optional click-to-filter.
 * @deps    Bklit PieChart, PieSlice, PieCenter, chartTheme, and money formatters.
 * @gotcha  Honors the active chart palette while allowing callers to keep domain category colors
 *          when the "bubo" palette is selected.
 */

import { useId, useMemo, useState } from "react"
import { useAtomValue } from "jotai"
import { chartTreatmentAtom } from "@/lib/state/uiAtoms"
import { chartSeriesColor, useChartTheme } from "@/lib/chartTheme"
import { PieChart } from "@/components/charts/bklit/pie-chart"
import { PieSlice } from "@/components/charts/bklit/pie-slice"
import { PieCenter } from "@/components/charts/bklit/pie-center"

import { PatternPreset } from "@/components/charts/bklit/pattern-preset"
import { DitherPattern } from "@/components/charts/bklit/dither"
import { PieTicks } from "@/components/charts/bklit/pie-ticks"

const HATCHES = ["diagonal-up", "horizontal", "vertical", "diagonal-down"] as const
const FOREGROUND_STEPS = [92, 68, 48, 32, 22]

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
  const style = useAtomValue(chartTreatmentAtom)
  const uid = useId().replace(/:/g, "")
  const patterned = style === "patterned"
  const ticks = style === "ticks"
  const comet = style === "comet"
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
      items.map((item, index) => ({
        label: item.label,
        value: item.value,
        color: ticks
          ? `color-mix(in oklch, var(--ink) ${FOREGROUND_STEPS[index % FOREGROUND_STEPS.length]}%, transparent)`
          : item.resolvedColor,
      })),
    [items, ticks],
  )

  if (items.length === 0 || total <= 0) return null

  const outerRadius = size / 2 - 6
  const innerRadius = ticks
    ? Math.min(72, Math.round(outerRadius * 0.78))
    : patterned
      ? Math.min(60, Math.round(outerRadius * 0.78))
      : Math.round((size / 2 - 12) * innerRadiusRatio)
  const safeHoveredIndex = hoveredIndex != null && hoveredIndex < items.length ? hoveredIndex : null
  const activeItem =
    safeHoveredIndex != null
      ? items[safeHoveredIndex]
      : selectedId
        ? items.find((item) => item.id === selectedId)
        : null

  return (
    <div
      className={`bklit-chart-surface relative inline-flex items-center justify-center ${onSelect ? "cursor-pointer" : ""}`}
      style={{ width: size, height: size }}
      onClick={() => {
        if (!onSelect) return
        const target =
          (safeHoveredIndex != null ? items[safeHoveredIndex] : undefined) ??
          (selectedId ? items.find((item) => item.id === selectedId) : undefined) ??
          (items.length === 1 ? items[0] : undefined)
        if (target) onSelect(target)
      }}
    >
      <PieChart
        key={style}
        data={pieData}
        size={size}
        innerRadius={innerRadius}
        padAngle={items.length > 1 && !ticks ? (patterned ? 0.03 : 0.025) : 0}
        cornerRadius={!patterned && theme.style === "minimal" ? 2 : 4}
        hoverOffset={6}
        hoveredIndex={safeHoveredIndex}
        onHoverChange={setHoveredIndex}
      >
        {patterned &&
          pieData.map((slice, index) => (
            <PatternPreset
              key={items[index]!.id}
              id={`${uid}-slice-${index}`}
              preset={HATCHES[index % HATCHES.length]!}
              strokeWidth={1.25}
              color={slice.color}
            />
          ))}
        {comet &&
          pieData.map((slice, index) => (
            <DitherPattern
              key={items[index]!.id}
              id={`${uid}-dither-${index}`}
              kind="radial"
              color={slice.color}
              from={0.2}
              to={1}
              cell={3}
            />
          ))}
        {ticks ? (
          <PieTicks hoverEffect="tick" />
        ) : (
          pieData.map((slice, index) => (
            <PieSlice
              key={items[index]!.id}
              index={index}
              color={slice.color}
              fill={
                patterned
                  ? `url(#${uid}-slice-${index})`
                  : comet
                    ? `url(#${uid}-dither-${index})`
                    : undefined
              }
              hoverEffect={theme.style === "minimal" ? "none" : "translate"}
              showGlow={theme.style === "rich" && !comet}
            />
          ))
        )}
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
