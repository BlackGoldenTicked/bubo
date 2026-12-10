/**
 * @purpose Show temporary DeepSeek reasoning and readable report text while generation runs.
 * @role    Renderer-only live view that gives way to the validated final report.
 * @deps    Ledger-scoped progress, amount visibility, and the partial JSON projection.
 * @gotcha  Keep the live text as plain text, and follow new lines only when the reader is at the end.
 */

import { useLayoutEffect, useRef, type ReactNode } from "react"
import { useAtomValue } from "jotai"
import { amountsHiddenAtom } from "@/lib/state/uiAtoms"
import type { InsightRun } from "./InsightReport"
import { insightDraftLines } from "./insight-draft"

function StreamText({
  children,
  label,
  revision,
}: {
  children: ReactNode
  label: string
  revision: number
}) {
  const panel = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useLayoutEffect(() => {
    const node = panel.current
    if (node && follow.current) node.scrollTop = node.scrollHeight
  }, [revision])

  return (
    <div
      className="insight-stream-text"
      ref={panel}
      role="region"
      aria-label={label}
      tabIndex={0}
      onScroll={(event) => {
        const node = event.currentTarget
        follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24
      }}
    >
      {children}
    </div>
  )
}

export function InsightLive({ progress }: { progress: InsightRun["progress"] }) {
  const hidden = useAtomValue(amountsHiddenAtom)
  const reasoning = progress?.reasoning ?? ""
  const content = progress?.content ?? ""
  const lines = hidden ? [] : insightDraftLines(content)
  const stage = content.trim() ? "正在撰写报告" : reasoning ? "正在分析数据" : "正在连接 DeepSeek"

  return (
    <section className="insight-panel insight-live">
      <header>
        <h2>正在生成解读</h2>
        <p className="insight-live-status" role="status">
          {stage}
        </p>
      </header>
      {hidden ? (
        <p className="insight-muted">金额已隐藏。显示金额后可查看实时解读内容。</p>
      ) : (
        <>
          <details className="insight-disclosure" open>
            <summary>DeepSeek 思考过程</summary>
            {reasoning ? (
              <StreamText label="DeepSeek 思考过程" revision={reasoning.length}>
                {reasoning}
              </StreamText>
            ) : (
              <p>{content.trim() ? "本次响应未提供思考内容。" : "等待模型返回思考内容…"}</p>
            )}
          </details>
          <section className="insight-stream-draft" aria-label="报告草稿">
            <h3>报告草稿</h3>
            {lines.length ? (
              <StreamText label="实时报告草稿" revision={content.length}>
                {lines.map((line, index) => (
                  <p key={index}>{line}</p>
                ))}
              </StreamText>
            ) : (
              <p className="insight-muted">模型开始撰写后，正文会逐步显示在这里。</p>
            )}
          </section>
        </>
      )}
    </section>
  )
}
