/**
 * @purpose Reusable Bklit Gauge wrapper for savings rate and budget utilization meters.
 * @role    Compact notched arc gauge synced with the active Bklit chart palette.
 * @deps    Bklit Gauge primitive.
 * @gotcha  Always pass explicit `width` and `height` to `Gauge` so it never falls back to its
 *          280px `minWidth` container and overflows adjacent controls.
 */

import { Gauge } from "./bklit/gauge"

interface Props {
  /** Percentage value (e.g. 0..100, or >100 for over-budget). */
  percent: number
  label: string
  tone?: "primary" | "positive" | "negative"
  size?: number
}

export function MetricGauge({ percent, label, tone = "primary", size = 112 }: Props) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0))
  const height = Math.round(size * 0.86)
  const activeFill =
    tone === "positive"
      ? "var(--chart-positive)"
      : tone === "negative"
        ? "var(--chart-negative)"
        : "var(--chart-1)"

  return (
    <div
      className="bklit-chart-surface relative inline-flex shrink-0 items-center justify-center overflow-hidden"
      style={{ width: size, height }}
    >
      <Gauge
        width={size}
        height={height}
        value={clamped}
        centerValue={Math.round(percent)}
        suffix="%"
        defaultLabel={label}
        totalNotches={size <= 104 ? 20 : 26}
        startAngle={135}
        endAngle={405}
        activeFill={activeFill}
        inactiveFill="var(--hair-2)"
      />
    </div>
  )
}
