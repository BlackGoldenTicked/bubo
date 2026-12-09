/**
 * @purpose Lay out the cashflow overview and the optional individual transaction branches.
 * @role    Pure chart geometry shared by the SVG and layout tests.
 * @deps    The cashflow Sankey model and existing cashflow event summaries.
 * @gotcha  Use one scale through every stage. Column spacing changes only the node positions.
 */

import type { CashflowEventSummary } from "@bubo/api"
import type { CashflowBranch, CashflowSankey } from "./cashflowSankey"

export type LedgerSankey = CashflowSankey<CashflowEventSummary>
type Branch = CashflowBranch<CashflowEventSummary>

export const FLOW_WIDTH = 1080
export const FLOW_COLUMNS = [171, 399, 627, 886] as const
export const FLOW_NODE_WIDTH = 9
const TOP = 65
const GAP = 29
const MIN_FLOW_HEIGHT = 260
const INCOME = ["#379f9d", "#598adb", "#718fd0", "#7b9db2", "#6fa68a"]
const SPENDING = ["#cf8456", "#8478d2", "#538cc7", "#c36e9f", "#519f9c", "#bf7779", "#a49459"]
const POOL = "var(--accent)"
const EXPENSE = "#bd815d"
const SURPLUS = "var(--green)"
const SHORTFALL = "var(--red)"

export interface FlowNode extends Branch {
  stage: number
  x: number
  y: number
  height: number
  color: string
  recordKind?: "income" | "expense"
  showLabel: boolean
}

export interface FlowLink {
  from: FlowNode
  to: FlowNode
  fromY: number
  toY: number
  height: number
  inspect: FlowNode
}

export function layoutCashflowSankey(model: LedgerSankey) {
  const net = model.income - model.expense
  const income = model.sources
  const expense = model.destinations
  const rows = Math.max(
    income.length + Number(net < 0),
    expense.length + Number(net > 0 && expense.length > 0),
    1,
  )
  const flowHeight = Math.max(MIN_FLOW_HEIGHT, Math.min(320, 220 + rows * 8))
  const body = flowHeight + (rows - 1) * GAP
  const total = Math.max(model.income, model.expense)
  const scale = flowHeight / total
  const node = (
    branch: Branch,
    stage: number,
    y: number,
    color: string,
    recordKind?: FlowNode["recordKind"],
    showLabel = true,
  ): FlowNode => ({
    ...branch,
    stage,
    x: FLOW_COLUMNS[stage]!,
    y,
    height: branch.cents * scale,
    color,
    recordKind,
    showLabel,
  })
  const link = (
    from: FlowNode,
    to: FlowNode,
    fromY: number,
    toY: number,
    inspect: FlowNode,
  ): FlowLink => ({ from, to, fromY, toY, height: inspect.height, inspect })

  const nodes: FlowNode[] = []
  const links: FlowLink[] = []
  const top = TOP
  const pool = node(
    { id: "period", label: "期间收支", cents: total, records: [] },
    1,
    top,
    POOL,
    undefined,
    false,
  )
  nodes.push(pool)
  const sources =
    net < 0 ? [...income, { id: "shortfall", label: "期间缺口", cents: -net, records: [] }] : income
  let outerY = top
  let poolY = top
  sources.forEach((branch, index) => {
    const source = node(
      { ...branch, id: `in:${branch.id}` },
      0,
      outerY,
      branch.id === "shortfall" ? SHORTFALL : INCOME[index % INCOME.length]!,
      branch.id === "shortfall" ? undefined : "income",
    )
    nodes.push(source)
    links.push(link(source, pool, outerY, poolY, source))
    outerY += source.height + GAP
    poolY += source.height
  })

  if (net > 0) {
    const surplus = node(
      { id: "surplus", label: "期间结余", cents: net, records: [] },
      2,
      top,
      SURPLUS,
    )
    nodes.push(surplus)
    links.push(link(pool, surplus, top, top, surplus))
  }
  if (model.expense > 0) {
    const spendingY = top + Math.max(0, net) * scale
    const spending = node(
      { id: "spending", label: "实际支出", cents: model.expense, records: [] },
      2,
      spendingY + (net > 0 ? GAP : 0),
      EXPENSE,
    )
    nodes.push(spending)
    links.push(link(pool, spending, spendingY, spending.y, spending))
    let fromY = spending.y
    let toY = Math.min(
      spending.y,
      TOP + 54,
      TOP + body - spending.height - (expense.length - 1) * GAP,
    )
    expense.forEach((branch, index) => {
      const target = node(
        { ...branch, id: `out:${branch.id}` },
        3,
        toY,
        SPENDING[index % SPENDING.length]!,
        "expense",
      )
      nodes.push(target)
      links.push(link(spending, target, fromY, toY, target))
      fromY += target.height
      toY += target.height + GAP
    })
  }
  const height = nodes.reduce((bottom, item) => Math.max(bottom, item.y + item.height), TOP) + 30
  return { nodes, links, height, total }
}

export const TRANSACTION_COLUMN_WIDTH = 244
const TRANSACTION_GAP = 33
const PIXEL_COLORS = [
  "#1eabdd",
  "#937aff",
  "#eb759e",
  "#e69a4f",
  "#50b995",
  "#5e97ec",
  "#c56de1",
  "#b5a844",
]

export function layoutCashflowTransactions(
  category: FlowNode,
  placement?: { nextY: number; gap: number },
) {
  const incoming = category.recordKind === "income"
  const sorted = [...category.records].sort(
    (a, b) =>
      a.event.date.localeCompare(b.event.date) ||
      (a.event.occurredAt ?? a.event.createdAt).localeCompare(
        b.event.occurredAt ?? b.event.createdAt,
      ) ||
      String(a.event.id).localeCompare(String(b.event.id)),
  )
  const entries = sorted.map(({ event, cents }) => ({
    id: `transaction:${event.id}`,
    label: event.title || event.counterparty || "未命名流水",
    date: event.date,
    cents,
  }))

  const scale = category.height / category.cents
  const compact = category.records.length > 28
  const gap = placement?.gap ?? transactionGap(category.records.length)
  const stackHeight = category.height + Math.max(0, entries.length - 1) * gap
  let outerY = placement?.nextY ?? Math.max(TOP, category.y + (category.height - stackHeight) / 2)
  let innerY = category.y
  const x = incoming ? -64 : FLOW_WIDTH + 25
  const transactions = entries.map(({ id, label, date, cents }, index) => {
    const node: FlowNode = {
      id,
      label,
      cents,
      x,
      y: outerY,
      stage: 4,
      height: cents * scale,
      records: [],
      showLabel: true,
      color: `color-mix(in srgb, ${PIXEL_COLORS[index % PIXEL_COLORS.length]} 78%, ${category.color})`,
    }
    const link: FlowLink = {
      from: incoming ? node : category,
      to: incoming ? category : node,
      fromY: incoming ? outerY : innerY,
      toY: incoming ? innerY : outerY,
      height: node.height,
      inspect: node,
    }
    outerY += node.height + gap
    innerY += node.height
    return { node, link, date }
  })
  return { transactions, categoryId: category.id, compact, x, incoming, bottom: outerY - gap + 30 }
}

function transactionGap(count: number): number {
  return count > 28 ? Math.max(3, 220 / count) : TRANSACTION_GAP
}

export function layoutAllCashflowTransactions(nodes: FlowNode[]) {
  return (["income", "expense"] as const)
    .map((kind) => {
      const categories = nodes.filter((node) => node.recordKind === kind)
      const count = categories.reduce((sum, category) => sum + category.records.length, 0)
      const compact = count > 28
      const gap = transactionGap(count)
      let nextY = TOP
      return categories.map((category) => {
        const group = layoutCashflowTransactions(category, { nextY, gap })
        nextY = group.bottom - 30 + Math.max(16, gap)
        return { ...group, compact }
      })
    })
    .flat()
}

export function cashflowRibbonPath({ from, to, fromY, toY, height }: FlowLink): string {
  const x1 = from.x + FLOW_NODE_WIDTH
  const x2 = to.x
  const bend = (x2 - x1) * 0.48
  return `M ${x1} ${fromY} C ${x1 + bend} ${fromY} ${x2 - bend} ${toY} ${x2} ${toY}
    v ${height} C ${x2 - bend} ${toY + height} ${x1 + bend} ${fromY + height} ${x1} ${fromY + height} Z`
}
