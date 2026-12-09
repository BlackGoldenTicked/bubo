/**
 * @purpose Configure Bklit chart style and color palette with a live interactive preview.
 * @role    Settings section rendered below AppearanceSection in SettingsPage.
 * @deps    Jotai chart atoms, chartTheme metadata, Bklit AreaChart/BarChart/Gauge, and settings rows.
 * @gotcha  Palette changes write `data-chart-palette` on `<html>`, so the preview updates in place
 *          without remounting charts or touching persisted financial data.
 */

import { useAtom } from "jotai"
import { chartPaletteAtom, chartStyleAtom, type ChartStyle } from "@/lib/state/uiAtoms"
import { CHART_PALETTES, CHART_STYLES, useChartTheme } from "@/lib/chartTheme"
import { AreaChart } from "../components/charts/bklit/area-chart"
import { Area } from "../components/charts/bklit/area"
import { Grid } from "../components/charts/bklit/grid"
import { BarChart } from "../components/charts/bklit/bar-chart"
import { Bar } from "../components/charts/bklit/bar"
import { Gauge } from "../components/charts/bklit/gauge"
import { Row, SegTabs, SettingsGroup } from "./components"

const STYLE_LABELS: Record<ChartStyle, string> = {
  rich: "渐变质感",
  classic: "经典线条",
  minimal: "极简无网",
}

const STYLE_VALUES: Record<string, ChartStyle> = {
  渐变质感: "rich",
  经典线条: "classic",
  极简无网: "minimal",
}

const PREVIEW_AREA_DATA = [
  { date: new Date(2026, 0, 1), a: 42, b: 28 },
  { date: new Date(2026, 1, 1), a: 54, b: 33 },
  { date: new Date(2026, 2, 1), a: 49, b: 39 },
  { date: new Date(2026, 3, 1), a: 68, b: 44 },
  { date: new Date(2026, 4, 1), a: 74, b: 51 },
  { date: new Date(2026, 5, 1), a: 86, b: 58 },
]

const PREVIEW_BAR_DATA = [
  { label: "1月", income: 62, expense: 38 },
  { label: "2月", income: 71, expense: 45 },
  { label: "3月", income: 66, expense: 52 },
  { label: "4月", income: 82, expense: 41 },
]

export function ChartAppearanceSection() {
  const [palette, setPalette] = useAtom(chartPaletteAtom)
  const [style, setStyle] = useAtom(chartStyleAtom)
  const theme = useChartTheme()
  const activeStyleMeta = CHART_STYLES.find((item) => item.id === style) ?? CHART_STYLES[0]!

  return (
    <SettingsGroup title="图表风格" icon="investments">
      <Row first label="绘制风格" sub={activeStyleMeta.hint}>
        <SegTabs
          opts={["渐变质感", "经典线条", "极简无网"]}
          val={STYLE_LABELS[style]}
          onChange={(value) => setStyle(STYLE_VALUES[value] ?? "rich")}
        />
      </Row>

      <div className="border-t border-[var(--hair-2)] py-3.5">
        <div className="mb-2.5 flex items-baseline justify-between">
          <div className="text-[13px] font-medium text-[var(--ink)]">色彩主题</div>
          <div className="text-[11px] text-[var(--ink-4)]">
            {CHART_PALETTES.find((p) => p.id === palette)?.hint}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {CHART_PALETTES.map((item) => {
            const active = item.id === palette
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setPalette(item.id)}
                className="flex cursor-pointer flex-col gap-1.5 rounded-[8px] border px-2.5 py-2 text-left transition-colors"
                style={{
                  borderColor: active ? "var(--accent)" : "var(--hair-2)",
                  background: active
                    ? "color-mix(in oklab, var(--accent) 8%, var(--surface-1))"
                    : "var(--surface-1)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--ink)]">{item.label}</span>
                  {active && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden />
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {item.swatches.map((color, idx) => (
                    <span
                      key={idx}
                      className="h-2.5 flex-1 rounded-[3px]"
                      style={{ background: color }}
                    />
                  ))}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Live interactive preview powered by real Bklit charts */}
      <div className="border-t border-[var(--hair-2)] pt-3.5 pb-1">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-[11.5px] font-medium text-[var(--ink-3)]">实时预览</span>
          <span className="text-[10.5px] text-[var(--ink-4)]">由 Bklit UI 驱动</span>
        </div>
        <div className="grid grid-cols-[1.2fr_1fr_88px] items-center gap-3 rounded-[10px] border border-[var(--hair-2)] bg-[var(--surface-2)] p-3">
          <div className="bklit-chart-surface h-[68px] min-w-0">
            <AreaChart
              data={PREVIEW_AREA_DATA}
              xDataKey="date"
              aspectRatio="3 / 1"
              margin={{ top: 6, right: 4, bottom: 4, left: 4 }}
              className="h-[68px] w-full"
            >
              {theme.showGrid && <Grid horizontal vertical={false} numTicksRows={2} />}
              <Area
                dataKey="a"
                fill="var(--chart-1)"
                stroke="var(--chart-1)"
                strokeWidth={theme.strokeWidth}
                fillOpacity={theme.areaFillOpacity}
                fadeEdges={theme.style === "rich"}
              />
              <Area
                dataKey="b"
                fill="var(--chart-2)"
                stroke="var(--chart-2)"
                strokeWidth={Math.max(1.4, theme.strokeWidth - 0.4)}
                fillOpacity={theme.areaFillOpacity * 0.6}
                fadeEdges={theme.style === "rich"}
              />
            </AreaChart>
          </div>
          <div className="bklit-chart-surface h-[68px] min-w-0">
            <BarChart
              data={PREVIEW_BAR_DATA}
              xDataKey="label"
              margin={{ top: 6, right: 4, bottom: 4, left: 4 }}
              className="h-[68px] w-full"
            >
              <Bar dataKey="income" fill="var(--chart-1)" lineCap={theme.barRadius} />
              <Bar dataKey="expense" fill="var(--chart-3)" lineCap={theme.barRadius} />
            </BarChart>
          </div>
          <div className="flex items-center justify-center overflow-hidden">
            <Gauge
              width={84}
              height={72}
              value={72}
              centerValue={72}
              suffix="%"
              defaultLabel="结余率"
              totalNotches={20}
              startAngle={135}
              endAngle={405}
              activeFill="var(--chart-1)"
              inactiveFill="var(--hair-2)"
            />
          </div>
        </div>
      </div>
    </SettingsGroup>
  )
}
