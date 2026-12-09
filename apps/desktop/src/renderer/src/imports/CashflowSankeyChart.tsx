/**
 * @purpose Render pixel-textured ribbons and expand one or all categories into dated flows.
 * @role    SVG presentation for the cashflow journal.
 * @deps    React, the pure chart layout, and bubo theme tokens.
 * @gotcha  Smaller flows keep their true widths. Node labels provide separate, larger hit targets.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react"
import {
  cashflowRibbonPath,
  FLOW_COLUMNS,
  FLOW_NODE_WIDTH,
  FLOW_WIDTH,
  layoutCashflowTransactions,
  layoutAllCashflowTransactions,
  TRANSACTION_COLUMN_WIDTH,
  type layoutCashflowSankey,
  type FlowNode,
  type LedgerSankey,
} from "./cashflowSankeyLayout"
import "./cashflowSankey.css"

const STAGES = ["收入来源", "期间收支", "结余与支出", "支出分类"] as const

function shortenLabel(label: string) {
  const characters = Array.from(label)
  return characters.length > 10 ? `${characters.slice(0, 10).join("")}…` : label
}

export function CashflowSankeyChart({
  model,
  layout,
  selectedId,
  allTransactions,
  maskAmounts,
  money,
  onSelect,
}: {
  model: LedgerSankey
  layout: ReturnType<typeof layoutCashflowSankey>
  selectedId?: string
  allTransactions: boolean
  maskAmounts: boolean
  money: (cents: number) => string
  onSelect: (node: FlowNode, restoreFocus: () => void) => void
}) {
  const gradientId = useId()
  const scroller = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState<string>()
  const [focused, setFocused] = useState<string>()
  const { nodes, links, height, total } = layout
  const category = nodes.find((node) => node.id === selectedId && node.recordKind)
  const groups = useMemo(() => {
    if (allTransactions) return layoutAllCashflowTransactions(nodes)
    return category ? [layoutCashflowTransactions(category)] : []
  }, [allTransactions, category, nodes])
  const incomeDetail = groups.find((group) => group.incoming)
  const expenseDetail = groups.find((group) => !group.incoming)
  const start = incomeDetail ? -TRANSACTION_COLUMN_WIDTH : 0
  const width = FLOW_WIDTH - start + (expenseDetail ? TRANSACTION_COLUMN_WIDTH : 0)
  const chartHeight = groups.reduce((bottom, group) => Math.max(bottom, group.bottom), height)
  const accentedLinks = groups.flatMap((group) =>
    group.compact ? [] : group.transactions.map(({ link }) => link),
  )
  const allLinks = [...links, ...accentedLinks]
  const lightLinks =
    allTransactions || !groups.length
      ? allLinks
      : [...links.filter((link) => link.inspect.id === selectedId), ...accentedLinks]
  const pixelPattern = `${gradientId}-pixels`
  const pixelBeam = `${gradientId}-beam`
  const detailClip = `${gradientId}-detail-clip`
  const revealKey = allTransactions ? "all" : (selectedId ?? "overview")
  const active = nodes.find((node) => node.id === (focused ?? selectedId ?? hovered))
  const nodeElementId = (id: string) => `${gradientId}-node-${id}`
  const gradient = (id: string) => `${gradientId}-ribbon-${id}`
  const percent = (node: FlowNode) => {
    if (maskAmounts) return "⋯⋯"
    const basis =
      node.recordKind === "income"
        ? model.income
        : node.recordKind === "expense"
          ? model.expense
          : total
    const share = (100 * node.cents) / basis
    return share < 0.1 ? "<0.1%" : `${share.toFixed(1)}%`
  }
  const inspect = (node: FlowNode) => {
    if (!node.recordKind) return
    onSelect(node, () => document.getElementById(nodeElementId(node.id))?.focus())
  }

  const revealRightEdge = !!expenseDetail && !allTransactions
  useEffect(() => {
    const element = scroller.current
    if (element)
      element.scrollLeft = revealRightEdge ? element.scrollWidth - element.clientWidth : 0
  }, [revealRightEdge])

  return (
    <div ref={scroller} className="cashflow-sankey-scroll bubo-scroller">
      <svg
        viewBox={`${start} 0 ${width} ${chartHeight}`}
        className={`cashflow-sankey-chart${groups.length ? " has-transactions" : ""}`}
        role="group"
        aria-label={`${model.currency} 资金流向图`}
      >
        <defs>
          {allLinks.map(({ from, to, inspect: node }) => (
            <linearGradient key={node.id} id={gradient(node.id)} x1="0%" x2="100%" y1="0%" y2="0%">
              <stop offset="0%" stopColor={from.color} />
              <stop offset="100%" stopColor={to.color} />
            </linearGradient>
          ))}
          <pattern id={pixelPattern} width="24" height="19" patternUnits="userSpaceOnUse">
            <path d="M2 2h2v2H2z M14 6h3v2h-3z M7 13h2v2H7z M21 16h1v1h-1z" fill="var(--ink)" />
          </pattern>
          <clipPath id={detailClip}>
            {lightLinks.map((link) => (
              <path key={link.inspect.id} d={cashflowRibbonPath(link)} />
            ))}
          </clipPath>
          <linearGradient id={pixelBeam}>
            <stop offset="0%" stopColor="white" stopOpacity="0" />
            <stop offset="52%" stopColor="white" stopOpacity=".65" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d={`M ${start + 24} 43 H ${start + width - 24}`}
          stroke="var(--hair-3)"
          aria-hidden="true"
        />
        {STAGES.map((label, stage) => (
          <text
            key={label}
            className="cashflow-sankey-column"
            x={FLOW_COLUMNS[stage] + (stage === 0 ? -13 : stage === 3 ? 22 : 4)}
            y="26"
            textAnchor={stage === 0 ? "end" : stage === 3 ? "start" : "middle"}
          >
            {label}
          </text>
        ))}
        {incomeDetail && (
          <text className="cashflow-sankey-column" x={incomeDetail.x - 14} y="26" textAnchor="end">
            逐笔收入
          </text>
        )}
        {expenseDetail && (
          <text className="cashflow-sankey-column" x={expenseDetail.x + 22} y="26">
            逐笔支出
          </text>
        )}
        {[0, 1, 2].map((stage) => (
          <g key={stage} className={`cashflow-sankey-ribbons cashflow-sankey-stage-${stage}`}>
            {links
              .filter(({ from }) => from.stage === stage)
              .map((link) => {
                const node = link.inspect
                const selected = active?.id === node.id
                const connected =
                  selected ||
                  (active?.stage === 3 && node.id === "spending") ||
                  (active?.id === "spending" && node.stage === 3)
                const path = cashflowRibbonPath(link)
                return (
                  <g key={node.id}>
                    <path
                      d={path}
                      className={`cashflow-sankey-ribbon${connected ? " is-highlighted" : active ? " is-muted" : ""}`}
                      style={node.recordKind ? { cursor: "pointer" } : undefined}
                      fill={`url(#${gradient(node.id)})`}
                      aria-hidden="true"
                      onPointerEnter={() => setHovered(node.id)}
                      onPointerLeave={() => setHovered(undefined)}
                      onClick={() => inspect(node)}
                    />
                    <path
                      d={path}
                      className={`cashflow-sankey-pixels${active && !connected ? " is-muted" : ""}`}
                      fill={`url(#${pixelPattern})`}
                      aria-hidden="true"
                    />
                  </g>
                )
              })}
          </g>
        ))}
        {groups.length > 0 && (
          <g key={`fan:${revealKey}`} className="cashflow-sankey-transaction-fan">
            {groups.map((group) => (
              <g key={group.categoryId}>
                {group.transactions.map(({ node, date, link }) => {
                  const labelX = node.x + (group.incoming ? -10 : FLOW_NODE_WIDTH + 10)
                  const y = node.y + node.height / 2
                  const amount = money(node.cents)
                  const path = cashflowRibbonPath(link)
                  return (
                    <g key={node.id} role="img" aria-label={`${date}，${node.label}，${amount}`}>
                      <path
                        d={path}
                        className="cashflow-sankey-transaction-ribbon"
                        fill={group.compact ? node.color : `url(#${gradient(node.id)})`}
                      />
                      {!group.compact && (
                        <path
                          d={path}
                          className="cashflow-sankey-pixels"
                          fill={`url(#${pixelPattern})`}
                          aria-hidden="true"
                        />
                      )}
                      <rect
                        x={node.x}
                        y={node.y}
                        width={FLOW_NODE_WIDTH}
                        height={Math.max(1, node.height)}
                        fill={node.color}
                      />
                      {group.compact ? (
                        <rect
                          x={node.x - 3}
                          y={y - 1.5}
                          width={FLOW_NODE_WIDTH + 6}
                          height="3"
                          fill="transparent"
                        />
                      ) : (
                        <g textAnchor={group.incoming ? "end" : "start"} aria-hidden="true">
                          <text x={labelX} y={y - 2} className="cashflow-sankey-label">
                            {shortenLabel(node.label)}
                          </text>
                          <text x={labelX} y={y + 13} className="cashflow-sankey-value">
                            {date.slice(5).replace("-", "/")} ·{amount}
                          </text>
                        </g>
                      )}
                      <title>
                        {date} ·{node.label} · {amount}
                      </title>
                    </g>
                  )
                })}
              </g>
            ))}
          </g>
        )}
        <g
          key={`beam:${revealKey}`}
          clipPath={`url(#${detailClip})`}
          aria-hidden="true"
          className="cashflow-sankey-light"
        >
          <rect
            x={start - 176}
            y="44"
            width="176"
            height={chartHeight}
            fill={`url(#${pixelBeam})`}
          />
          <rect
            x={start - 166}
            y="44"
            width="138"
            height={chartHeight}
            fill={`url(#${pixelPattern})`}
          />
        </g>
        {nodes.map((node) => {
          const { x, y, id, color } = node
          const end = node.stage === 0
          const middle = node.stage === 2
          const labelX = end ? x - 14 : x + 24
          const labelY = y + node.height / 2
          const isActive = active?.id === id
          const dominant = node.cents >= total * 0.17
          return (
            <g
              key={id}
              id={nodeElementId(id)}
              className={`cashflow-sankey-node cashflow-sankey-stage-${node.stage}`}
              role={node.recordKind ? "button" : "img"}
              tabIndex={node.recordKind ? 0 : undefined}
              aria-label={
                node.recordKind
                  ? `查看${node.label}流水，${money(node.cents)}，${node.records.length} 笔`
                  : `${node.label}，${node.showLabel ? money(node.cents) : model.currency}`
              }
              aria-expanded={node.recordKind ? selectedId === id : undefined}
              onFocus={() => {
                setHovered(undefined)
                setFocused(id)
              }}
              onBlur={() => setFocused(undefined)}
              onPointerEnter={() => setHovered(id)}
              onPointerLeave={() => setHovered(undefined)}
              onClick={() => inspect(node)}
              onKeyDown={(event) => {
                if (node.recordKind && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault()
                  inspect(node)
                }
              }}
            >
              <rect
                x={x}
                y={y}
                width={FLOW_NODE_WIDTH}
                height={Math.max(1, node.height)}
                rx="2"
                fill={color}
              />
              {node.showLabel && (
                <g transform={`translate(${labelX} ${labelY})`} aria-hidden="true">
                  <rect
                    className="cashflow-sankey-label-hit"
                    x={end ? -144 : -6}
                    y="-16"
                    width={middle ? 92 : 151}
                    height="33"
                    rx="4"
                  />
                  <text
                    className={`cashflow-sankey-label${dominant ? " is-dominant" : ""}`}
                    textAnchor={end ? "end" : "start"}
                    y="-2"
                  >
                    {shortenLabel(node.label)}
                  </text>
                  <text className="cashflow-sankey-value" textAnchor={end ? "end" : "start"} y="13">
                    {isActive || middle ? money(node.cents) : percent(node)}
                  </text>
                </g>
              )}
              <title>{node.showLabel ? `${node.label} · ${money(node.cents)}` : node.label}</title>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
