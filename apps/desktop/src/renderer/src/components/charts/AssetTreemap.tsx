/**
 * @purpose Render the asset allocation treemap using d3-hierarchy and Bklit chart palette tokens.
 * @role    Reusable renderer chart used by the Assets page for present-value distribution.
 * @deps    d3-hierarchy, Bklit ParentSize, chartTheme, and money formatters.
 * @gotcha  Charts must preserve the distinction between cashflow, snapshots, and forecasts.
 */

import { useMemo, useState } from "react"
import { hierarchy, treemap, treemapSquarify } from "d3-hierarchy"
import { useMoney } from "@/lib/useMoney"
import { chartSeriesColor, useChartTheme } from "@/lib/chartTheme"
import { ParentSize } from "./bklit/chart-parent-size"

interface Group {
  name: string
  sum: number
  color: string
}

interface Props {
  groups: Group[]
  total: number
  height?: number
  /** Currency symbol for the (already base-converted) values. */
  symbol?: string
}

interface TreeLeaf {
  name: string
  value: number
  color: string
  x0: number
  y0: number
  x1: number
  y1: number
}

function TreemapInner({
  width,
  height,
  groups,
  total,
  symbol,
}: {
  width: number
  height: number
  groups: Group[]
  total: number
  symbol: string
}) {
  const fmt = useMoney()
  const theme = useChartTheme()
  const [hovered, setHovered] = useState<TreeLeaf | null>(null)

  const leaves = useMemo<TreeLeaf[]>(() => {
    const valid = groups.filter((g) => g.sum > 0)
    if (valid.length === 0 || width <= 4 || height <= 4) return []
    const root = hierarchy<{
      name: string
      value?: number
      color?: string
      children?: Array<{ name: string; value: number; color: string }>
    }>({
      name: "root",
      children: valid.map((g, idx) => ({
        name: g.name,
        value: g.sum,
        color: theme.palette === "bubo" ? g.color : chartSeriesColor(idx),
      })),
    })
      .sum((d) => d.value ?? 0)
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))

    const layout = treemap<{ name: string; value?: number; color?: string }>()
      .tile(treemapSquarify)
      .size([width, height])
      .paddingInner(4)
      .round(true)

    const positioned = layout(root)
    return positioned.leaves().map((leaf) => ({
      name: leaf.data.name,
      value: leaf.value ?? 0,
      color: leaf.data.color ?? "var(--chart-1)",
      x0: leaf.x0,
      y0: leaf.y0,
      x1: leaf.x1,
      y1: leaf.y1,
    }))
  }, [groups, height, theme.palette, width])

  const radius = Math.max(4, theme.barRadius + 2)

  return (
    <div className="bklit-chart-surface relative h-full w-full select-none">
      <svg width={width} height={height} className="block overflow-visible">
        {leaves.map((leaf) => {
          const w = Math.max(0, leaf.x1 - leaf.x0)
          const h = Math.max(0, leaf.y1 - leaf.y0)
          const showName = w > 48 && h > 24
          const showValue = w > 68 && h > 46
          const active = hovered?.name === leaf.name
          const dimmed = hovered != null && !active
          return (
            <g
              key={leaf.name}
              onMouseEnter={() => setHovered(leaf)}
              onMouseLeave={() => setHovered(null)}
              style={{
                cursor: "default",
                opacity: dimmed ? 0.55 : 1,
                transition: "opacity 160ms ease",
              }}
            >
              <rect
                x={leaf.x0}
                y={leaf.y0}
                width={w}
                height={h}
                rx={radius}
                fill={leaf.color}
                fillOpacity={theme.style === "minimal" ? 0.78 : 0.9}
              />
              {showName && (
                <text
                  x={leaf.x0 + 10}
                  y={leaf.y0 + 18}
                  fill="rgba(255,255,255,0.95)"
                  fontSize={11}
                  fontWeight={600}
                  style={{ fontFamily: "var(--font-ui)" }}
                >
                  {leaf.name}
                </text>
              )}
              {showValue && (
                <>
                  <text
                    x={leaf.x0 + 10}
                    y={leaf.y0 + 35}
                    fill="rgba(255,255,255,0.88)"
                    fontSize={11}
                    fontWeight={500}
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {`${symbol}${fmt(leaf.value)}`}
                  </text>
                  <text
                    x={leaf.x0 + 10}
                    y={leaf.y0 + 50}
                    fill="rgba(255,255,255,0.68)"
                    fontSize={10}
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {total > 0 ? `${Math.round((leaf.value / total) * 100)}%` : "0%"}
                  </text>
                </>
              )}
            </g>
          )
        })}
      </svg>

      {hovered && (
        <div
          className="pointer-events-none absolute z-20 whitespace-nowrap rounded-lg border border-[var(--hair-2)] bg-[var(--chart-tooltip-background)] px-2.5 py-1.5 text-[12px] text-[var(--chart-tooltip-foreground)] shadow-[var(--popover-shadow)]"
          style={{
            left: Math.min(
              Math.max(8, (hovered.x0 + hovered.x1) / 2 - 54),
              Math.max(8, width - 130),
            ),
            top: Math.max(6, hovered.y0 + 8),
          }}
        >
          <div className="mb-0.5 font-semibold">{hovered.name}</div>
          <div className="font-['IBM_Plex_Mono'] text-[11.5px]">{`${symbol}${fmt(hovered.value)}`}</div>
          <div className="text-[10.5px] text-[var(--ink-4)]">
            {total > 0 ? `${((hovered.value / total) * 100).toFixed(1)}%` : "0%"}
          </div>
        </div>
      )}
    </div>
  )
}

export function AssetTreemap({ groups, total, height = 200, symbol = "¥" }: Props) {
  return (
    <div style={{ height, width: "100%" }}>
      <ParentSize debounceTime={16}>
        {({ width, height: measuredHeight }) => (
          <TreemapInner
            width={width}
            height={measuredHeight || height}
            groups={groups}
            total={total}
            symbol={symbol}
          />
        )}
      </ParentSize>
    </div>
  )
}
