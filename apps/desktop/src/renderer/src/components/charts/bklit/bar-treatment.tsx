/**
 * @purpose Apply the same optional SVG fills to categorical and composed bars.
 * @role    App integration for Bklit's hatch, tick, and Bayer dither primitives.
 * @deps    Chart appearance preferences and installed Bklit patterns.
 * @gotcha  Geometry, value labels, and tooltip colors stay with the source series.
 */

import { Fragment } from "react"
import type { CartesianTreatment } from "@/lib/state/uiAtoms"
import { barDitherPath, type BarRect } from "./dither/dither-core"
import { renderPatternPreset } from "./pattern-preset"

const HATCHES = ["diagonal-up", "horizontal", "vertical", "diagonal-down"] as const

export function chartHatch(seriesIndex: number) {
  return HATCHES[seriesIndex % HATCHES.length]
}

export function renderBarTreatment({
  treatment,
  id,
  color,
  geometry,
  seriesIndex,
}: {
  treatment: CartesianTreatment
  id: string
  color: string
  geometry: BarRect
  seriesIndex: number
}) {
  if (treatment === "comet") {
    return (
      <pattern
        key={id}
        id={id}
        data-slot="bar-treatment-comet"
        width={1}
        height={1}
        patternUnits="objectBoundingBox"
        viewBox={`0 0 ${geometry.width} ${geometry.height}`}
        preserveAspectRatio="none"
      >
        <rect width={geometry.width} height={geometry.height} fill={color} opacity={0.16} />
        <path
          d={barDitherPath(geometry, { cell: 3, from: 1, to: 0 })}
          fill={color}
          shapeRendering="crispEdges"
        />
      </pattern>
    )
  }
  const horizontalBar = geometry.dense === "left" || geometry.dense === "right"
  const ticks = treatment === "ticks"
  return (
    <Fragment key={id}>
      {renderPatternPreset(
        ticks ? (horizontalBar ? "vertical" : "horizontal") : chartHatch(seriesIndex),
        id,
        {
          color,
          strokeWidth: ticks ? 2.5 : 1.25,
          tileBackground: `color-mix(in oklab, ${color} 16%, transparent)`,
        },
      )}
    </Fragment>
  )
}
