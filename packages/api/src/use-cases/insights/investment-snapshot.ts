/**
 * @purpose Build investment timing, period results, and separate current exposure evidence.
 * @role    Read-only projection for AI investment reviews.
 * @deps    Existing investment position queries and replay/P&L rules.
 * @gotcha  Positions are anonymized; current quotes and interval exits have different date scopes.
 */

import type { InsightSnapshot } from "@bubo/db/schema"
import type { ContractPositionSummary, InvestmentPositionDetail } from "@bubo/shared/contracts"
import type { Result } from "@bubo/shared"
import type { BuboApi } from "../../index"
import { computeContractPnl } from "../../domain/investments/contract-rules"
import { applyTrade, createEmptyPositionState } from "../../domain/investments/investment-rules"
import {
  grouped,
  insightRanges,
  numberEvidence,
  type DateRange,
  type EvidenceSection,
  type InvestmentSelection,
} from "./insight-snapshot"

function data<T>(result: Result<T>): T {
  if (!result.success) throw new Error(result.error)
  return result.data
}

function inRange(date: string | null, range: DateRange): boolean {
  const day = date?.slice(0, 10)
  return day != null && day >= range.from && day <= range.to
}

interface InvestmentEvidence {
  label: string
  currency: string
  trades: Array<{ month: string; action: string }>
  realized: number | null
  exposure: { value: number; context: string } | null
  floating: { value: number; context: string } | null
}

const KIND = {
  stock: "股票",
  fund: "基金",
  crypto: "加密资产",
  etf: "ETF",
  bond: "债券",
  other: "其他",
}

function spotEvidence(
  detail: InvestmentPositionDetail,
  range: DateRange,
  index: number,
): InvestmentEvidence {
  const { position, transactions } = detail
  let state = createEmptyPositionState()
  let realized = 0
  const trades: InvestmentEvidence["trades"] = []
  let sales = 0
  for (const trade of transactions) {
    if (trade.executedAt.slice(0, 10) > range.to) continue
    const next = applyTrade(state, trade)
    if (inRange(trade.executedAt, range)) {
      trades.push({
        month: trade.executedAt.slice(0, 7),
        action: trade.side === "buy" ? "买入" : "卖出",
      })
      if (trade.side === "sell") {
        sales += 1
        realized += next.realizedPnlAmount - state.realizedPnlAmount
      }
    }
    state = next
  }
  const quoteDay = position.lastPriceQuotedAt?.slice(0, 10)
  const quote = quoteDay && quoteDay <= range.to ? Number(position.lastPrice) : null
  const hasQuote = quote != null && quote > 0
  const exposureContext = hasQuote ? `手工报价 ${quoteDay}` : "缺少可用报价，按持仓成本估算"
  return {
    label: `${KIND[position.instrumentKind]} ${index + 1}`,
    currency: position.currency,
    trades,
    realized: sales ? realized : null,
    exposure:
      state.quantity > 0
        ? {
            value: hasQuote ? state.quantity * quote : state.costBasisAmount,
            context: exposureContext,
          }
        : null,
    floating:
      state.quantity > 0 && hasQuote
        ? { value: state.quantity * quote - state.costBasisAmount, context: exposureContext }
        : null,
  }
}

function contractEvidence(
  position: ContractPositionSummary,
  range: DateRange,
  index: number,
): InvestmentEvidence {
  const pnl = computeContractPnl(position)
  const closed = inRange(position.closedAt, range)
  const open = position.status === "open" && position.openedAt.slice(0, 10) <= range.to
  const trades: InvestmentEvidence["trades"] = []
  if (inRange(position.openedAt, range))
    trades.push({ month: position.openedAt.slice(0, 7), action: "开仓" })
  if (closed && position.closedAt)
    trades.push({
      month: position.closedAt.slice(0, 7),
      action: position.status === "liquidated" ? "爆仓" : "平仓",
    })
  const context = `${position.side === "long" ? "做多" : "做空"} · ${position.leverageBps / 10000} 倍杠杆`
  return {
    label: `合约 ${index + 1}`,
    currency: position.currency,
    trades,
    realized: closed ? pnl.realizedPnl : null,
    exposure: open
      ? {
          value: pnl.effectiveMargin,
          context: `${context} · ${position.marginAmount ? "记录保证金" : "估算保证金"}`,
        }
      : null,
    floating:
      open && Number(position.markPrice) > 0 && pnl.unrealizedPnl != null
        ? { value: pnl.unrealizedPnl, context: `${context} · 手工标记价（无独立报价日期）` }
        : null,
  }
}

function positionSections(rows: InvestmentEvidence[], market: "现货" | "合约"): EvidenceSection[] {
  const sections: EvidenceSection[] = []
  for (const [currency, positions] of grouped(rows, (row) => row.currency)) {
    const trades = positions
      .flatMap((position) => position.trades)
      .sort((a, b) => a.month.localeCompare(b.month))
    const exits = positions.flatMap((position) =>
      position.realized === null ? [] : [{ label: position.label, value: position.realized }],
    )
    const current = positions
      .flatMap((position) =>
        position.exposure ? [{ label: position.label, ...position.exposure }] : [],
      )
      .sort((a, b) => b.value - a.value)
    const floating = positions.flatMap((position) =>
      position.floating ? [{ label: position.label, ...position.floating }] : [],
    )
    const exposureTotal = current.reduce((sum, row) => sum + row.value, 0)
    sections.push(
      {
        title: `${market}区间概览`,
        unit: currency,
        facts: exits.length
          ? [{ label: "区间已实现盈亏", value: exits.reduce((sum, row) => sum + row.value, 0) }]
          : [],
      },
      {
        title: `${market}交易节奏（${currency}）`,
        unit: "笔",
        chart: "trend",
        facts: Array.from(
          grouped(trades, (trade) => trade.month),
          ([label, month]) => ({
            label,
            value: month.length,
            context: Array.from(
              grouped(month, (trade) => trade.action),
              ([action, items]) => `${action} ${items.length} 笔`,
            ).join(" · "),
          }),
        ),
      },
      {
        title: `${market}区间盈亏分布`,
        unit: currency,
        chart: "breakdown",
        facts: exits.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)),
      },
      {
        title: market === "现货" ? "当前现货估值" : "当前合约保证金",
        unit: currency,
        chart: "breakdown",
        facts: current.map((row) => ({
          ...row,
          context: `${row.context}${exposureTotal > 0 ? ` · 占同币种 ${((row.value / exposureTotal) * 100).toFixed(1)}%` : ""}`,
        })),
      },
      { title: `${market}当前浮动盈亏`, unit: currency, facts: floating },
    )
  }
  return sections
}

export async function investmentSnapshot(
  api: BuboApi,
  input: InvestmentSelection,
  today: Date,
): Promise<InsightSnapshot> {
  const { current: range } = insightRanges(today, input.months)
  const spot: InvestmentEvidence[] = []
  if (input.market !== "contracts") {
    const positions = data(await api.listInvestmentPositions()).sort((a, b) =>
      String(a.id).localeCompare(String(b.id)),
    )
    for (const [index, position] of positions.entries()) {
      const detail = data(await api.getInvestmentPosition({ id: position.id }))
      if (!detail) continue
      const evidence = spotEvidence(detail, range, index)
      if (evidence.trades.length || evidence.exposure) spot.push(evidence)
    }
  }
  const contracts =
    input.market === "spot"
      ? []
      : data(await api.listContractPositions())
          .sort((a, b) => String(a.id).localeCompare(String(b.id)))
          .map((row, index) => contractEvidence(row, range, index))
          .filter((row) => row.trades.length || row.exposure)
  const included = [...spot, ...contracts]
  return {
    theme: "investment",
    scope: input.market === "spot" ? "现货" : input.market === "contracts" ? "合约" : "现货与合约",
    dateFrom: range.from,
    dateTo: range.to,
    recordCount: included.reduce(
      (sum, row) => sum + row.trades.length + Number(row.exposure != null),
      0,
    ),
    limitations: [
      "记录数包括选定区间的交易事件和当前持仓。区间结果与当前估值分开列出，币种之间不相加。",
      "现货卖出成本按交易历史重放。现货和合约采用账本手工价格，未报价的仓位不提供浮动盈亏。",
      "合约盈亏沿用账本计算口径，未记录的费用或资金费率不在其中。保证金与现货市值分别展示。",
      "持仓使用类型和编号代替标的名称，同一份报告内沿用相同编号。",
    ],
    sections: numberEvidence([
      ...positionSections(spot, "现货"),
      ...positionSections(contracts, "合约"),
    ]),
  }
}
