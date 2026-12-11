/**
 * @purpose Reusable Bklit concentric RingChart for budget consumption and loan repayment progress.
 * @role    Multi-ring progress visualization with interactive center readout.
 * @deps    Bklit RingChart, Ring, and chartTheme.
 * @gotcha  Displays ratios (0..100%) without mutating underlying forecast or cashflow records.
 *          Renders its own center readout so resting state shows average % instead of RingCenter's
 *          raw-sum "Total" default.
 */

import { useId, useMemo, useState } from "react"
import { useAtomValue } from "jotai"
import { chartTreatmentAtom } from "@/lib/state/uiAtoms"
import { chartSeriesColor, useChartTheme } from "@/lib/chartTheme"
import { RingChart } from "@/components/charts/bklit/ring-chart"
import { Ring } from "@/components/charts/bklit/ring"

import { DitherPattern } from "@/components/charts/bklit/dither"
import { PatternPreset } from "@/components/charts/bklit/pattern-preset"

const RING_HATCHES = ["diagonal-up", "horizontal", "vertical", "diagonal-down"] as const

export interface ProgressRingItem {
  id: string
  label: string
  /** Current completed or spent amount. */
  value: number
  /** Target limit or total amount. */
  maxValue: number
  color?: string
}

interface Props {
  items: ProgressRingItem[]
  size?: number
  defaultLabel?: string
  formatSummary?: (item: ProgressRingItem) => string
}

export function ProgressRings({
  items,
  size = 140,
  defaultLabel = "平均进度",
  formatSummary,
}: Props) {
  const theme = useChartTheme()
  const style = useAtomValue(chartTreatmentAtom)
  const patterned = style === "patterned"
  const ticks = style === "ticks"
  const comet = style === "comet"
  const uid = useId().replace(/:/g, "")
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)

  const capped = useMemo(
    () =>
      items.slice(0, 5).map((item, idx) => ({
        ...item,
        safeMax: Math.max(item.maxValue, 0.01),
        pct: item.maxValue > 0 ? Math.round((item.value / item.maxValue) * 100) : 0,
        resolvedColor: theme.palette === "bubo" && item.color ? item.color : chartSeriesColor(idx),
      })),
    [items, theme.palette],
  )

  if (capped.length === 0) return null

  const ringData = capped.map((item) => ({
    label: item.label,
    value: Math.max(0, Math.min(item.value, item.safeMax)),
    maxValue: item.safeMax,
    color: item.resolvedColor,
  }))

  const avgPct = Math.round(capped.reduce((s, item) => s + item.pct, 0) / capped.length)
  const active = hoveredIndex != null ? capped[hoveredIndex] : null
  const strokeWidth = capped.length >= 4 ? 8 : 10
  const ringGap = capped.length >= 4 ? 3.5 : 4.5
  const baseInnerRadius = Math.max(28, Math.round(size * 0.24))

  return (
    <div className="bklit-chart-surface flex items-center gap-4">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <RingChart
          key={style}
          data={ringData}
          size={size}
          strokeWidth={strokeWidth}
          ringGap={ringGap}
          baseInnerRadius={baseInnerRadius}
          hoveredIndex={hoveredIndex}
          onHoverChange={setHoveredIndex}
          animationDuration={theme.animationDuration}
        >
          {comet &&
            ringData.map((ring, idx) => (
              <DitherPattern
                key={capped[idx]!.id}
                id={`${uid}-ring-${idx}`}
                kind="angular"
                color={ring.color}
                span={(Math.PI * 2 * ring.value) / ring.maxValue}
              />
            ))}
          {(patterned || ticks) &&
            ringData.map((ring, idx) => (
              <PatternPreset
                key={capped[idx]!.id}
                id={`${uid}-ring-${idx}`}
                preset={ticks ? "vertical" : RING_HATCHES[idx % RING_HATCHES.length]!}
                strokeWidth={ticks ? 2.2 : 1.25}
                color={ring.color}
                tileBackground={`color-mix(in oklab, ${ring.color} 18%, transparent)`}
              />
            ))}
          {ringData.map((ring, idx) => (
            <Ring
              key={capped[idx]!.id}
              index={idx}
              color={ring.color}
              fill={style !== "solid" ? `url(#${uid}-ring-${idx})` : undefined}
              showGlow={style === "solid"}
              lineCap={theme.style === "minimal" ? "butt" : "round"}
            />
          ))}
        </RingChart>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="max-w-[56px] truncate text-[9.5px] leading-tight text-[var(--ink-4)]">
            {active ? active.label : defaultLabel}
          </div>
          <div className="font-['IBM_Plex_Mono'] text-[13px] font-bold leading-tight text-[var(--ink)]">
            {active ? `${active.pct}%` : `${avgPct}%`}
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {capped.map((item, idx) => {
          const isHovered = hoveredIndex === idx
          return (
            <div
              key={item.id}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              className="flex items-center gap-2 rounded-[6px] px-1.5 py-0.5 text-[11.5px] transition-colors"
              style={{
                background: isHovered ? "var(--surface-2)" : "transparent",
              }}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: item.resolvedColor }}
              />
              <span className="min-w-0 flex-1 truncate text-[var(--ink-2)]">{item.label}</span>
              <span className="shrink-0 font-['IBM_Plex_Mono'] text-[11px] font-semibold text-[var(--ink)]">
                {formatSummary ? formatSummary(item) : `${item.pct}%`}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
