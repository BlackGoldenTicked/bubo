/**
 * @purpose Render AI interpretations as a review with verifiable financial evidence.
 * @role    Shared report and exact-input views for new and historical results.
 * @deps    Typed tRPC results and renderer appearance preferences.
 * @gotcha  Every plotted value comes from the saved local snapshot.
 */

import { useAtomValue } from "jotai"
import { amountsHiddenAtom } from "@/lib/state/uiAtoms"
import type { RouterOutputs } from "@/lib/trpc"

export type InsightRun = NonNullable<RouterOutputs["insights"]["get"]>
export type InsightSnapshot = InsightRun["snapshot"]
type Section = InsightSnapshot["sections"][number]

export const THEME_LABEL = {
  consumption: "消费习惯",
  investment: "投资习惯",
  assets: "家庭资产配置",
} satisfies Record<InsightSnapshot["theme"], string>

export function insightDates(snapshot: Pick<InsightSnapshot, "dateFrom" | "dateTo">): string {
  return snapshot.dateFrom ? `${snapshot.dateFrom} — ${snapshot.dateTo}` : `截至 ${snapshot.dateTo}`
}

function valueLabel(value: number, unit: string): string {
  return `${value.toLocaleString("zh-CN", { maximumFractionDigits: 2 })} ${unit}`
}

export function InsightInput({
  snapshot,
  historical = false,
}: {
  snapshot: InsightSnapshot
  historical?: boolean
}) {
  const hidden = useAtomValue(amountsHiddenAtom)
  return (
    <details className="insight-disclosure">
      <summary>{historical ? "查看当时发送的数据" : "查看将发送的数据"}</summary>
      {hidden ? (
        <p>金额已隐藏。显示金额后可查看完整数据。</p>
      ) : (
        <>
          <dl className="insight-input-meta">
            <div>
              <dt>主题</dt>
              <dd>{THEME_LABEL[snapshot.theme]}</dd>
            </div>
            <div>
              <dt>范围</dt>
              <dd>
                {snapshot.scope} · {insightDates(snapshot)}
              </dd>
            </div>
            <div>
              <dt>记录数</dt>
              <dd>{snapshot.recordCount.toLocaleString("zh-CN")}</dd>
            </div>
          </dl>
          {snapshot.limitations.map((limitation) => (
            <p key={limitation}>{limitation}</p>
          ))}
          {snapshot.sections.map((section) => (
            <section key={section.facts[0]?.id} className="insight-input-section">
              <h3>
                {section.title} · {section.unit}
              </h3>
              <dl>
                {section.facts.map((fact) => (
                  <div key={fact.id}>
                    <dt>
                      {fact.label}
                      {fact.context && <small>{fact.context}</small>}
                    </dt>
                    <dd className="bubo-num">{valueLabel(fact.value, section.unit)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </>
      )}
    </details>
  )
}

function EvidenceChart({ section }: { section: Section }) {
  const visible = section.facts.slice(0, 10)
  const maximum = Math.max(1, ...visible.map((fact) => Math.abs(fact.value)))
  return (
    <figure className="insight-chart">
      <figcaption>
        {section.title}
        <span>
          {section.unit}
          {visible.length < section.facts.length && ` · 前 ${visible.length} 项`}
        </span>
      </figcaption>
      <ul>
        {visible.map((fact) => (
          <li key={fact.id}>
            <div>
              <span>{fact.label}</span>
              <strong className="bubo-num">{valueLabel(fact.value, section.unit)}</strong>
            </div>
            <span className="insight-chart-track" aria-hidden="true">
              <span
                data-negative={fact.value < 0}
                style={{ width: `${(Math.abs(fact.value) / maximum) * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

export function ReportReview({ run }: { run: InsightRun }) {
  const hidden = useAtomValue(amountsHiddenAtom)
  const { snapshot, report } = run
  if (!report) return <InsightInput snapshot={snapshot} historical />

  const facts = new Map(
    snapshot.sections.flatMap((section) =>
      section.facts.map((fact) => [fact.id, { ...fact, unit: section.unit }]),
    ),
  )
  const highlights = snapshot.sections[0]?.facts.slice(0, 3) ?? []
  const chartGroups = snapshot.sections.filter((section) => section.chart)

  return (
    <article className="insight-report">
      <header className="insight-cover">
        <div className="insight-cover-meta">
          <span>{THEME_LABEL[snapshot.theme]}</span>
          <span>{insightDates(snapshot)}</span>
        </div>
        <h2>{hidden ? "解读报告" : report.summary}</h2>
        {!hidden && highlights.length > 0 && (
          <dl className="insight-highlights">
            {highlights.map((fact) => (
              <div key={fact.id}>
                <dt>{fact.label}</dt>
                <dd className="bubo-num">{valueLabel(fact.value, snapshot.sections[0].unit)}</dd>
              </div>
            ))}
          </dl>
        )}
      </header>
      {hidden ? (
        <p className="insight-muted">金额已隐藏。显示金额后可查看图表、解读和建议。</p>
      ) : (
        <>
          {chartGroups.length > 0 && (
            <section className="insight-chart-grid" aria-label="报告图表">
              {chartGroups.map((section) => (
                <EvidenceChart key={section.facts[0]?.id} section={section} />
              ))}
            </section>
          )}
          <section className="insight-report-section">
            <h2>主要发现</h2>
            {report.findings.map((finding, index) => (
              <article key={index} className="insight-finding">
                <h3>{finding.title}</h3>
                <p>{finding.observation}</p>
                <p>{finding.interpretation}</p>
                <p className="insight-muted">{finding.limitation}</p>
                <details className="insight-disclosure">
                  <summary>查看依据</summary>
                  <ul>
                    {finding.evidence.map((id) => {
                      const fact = facts.get(id)
                      return (
                        fact && (
                          <li key={id}>
                            {fact.label} · {valueLabel(fact.value, fact.unit)}
                            {fact.context && ` · ${fact.context}`}
                          </li>
                        )
                      )
                    })}
                  </ul>
                </details>
              </article>
            ))}
          </section>
          <section className="insight-report-section">
            <h2>可以怎么做</h2>
            <ol className="insight-actions-list">
              {report.suggestions.map((suggestion, index) => (
                <li key={index}>
                  <p>{suggestion.action}</p>
                  <small>依据 · {report.findings[suggestion.finding]?.title}</small>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
      <InsightInput snapshot={snapshot} historical />
    </article>
  )
}
