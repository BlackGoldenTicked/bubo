/**
 * @purpose Aggregate date-bounded cashflow and retain the underlying ledger records.
 * @role    Pure renderer model for one balanced income and expense graph per currency.
 * @deps    Cashflow event summaries returned by the existing cashflow list.
 * @gotcha  A period difference balances the visualization only. It is not a balance or transfer.
 */

import type { CashflowEventSummary } from "@bubo/api"

type CashflowInput = Pick<
  CashflowEventSummary,
  "amount" | "currency" | "flowKind" | "categoryId" | "categoryName"
>

export interface CashflowRecord<Event> {
  event: Event
  cents: number
}

export interface CashflowBranch<Event> {
  id: string
  label: string
  cents: number
  records: CashflowRecord<Event>[]
}

export interface CashflowSankey<Event> {
  currency: string
  income: number
  expense: number
  sources: CashflowBranch<Event>[]
  destinations: CashflowBranch<Event>[]
}

export function buildCashflowSankeys<Event extends CashflowInput>(
  events: readonly Event[],
): CashflowSankey<Event>[] {
  const buckets = new Map<
    string,
    Record<"income" | "expense", Map<string, CashflowBranch<Event>>>
  >()
  const sorted = (branches: Map<string, CashflowBranch<Event>>) =>
    [...branches.values()].sort(
      (a, b) => b.cents - a.cents || a.label.localeCompare(b.label, "zh-CN"),
    )

  for (const event of events) {
    const { flowKind } = event
    if (flowKind !== "income" && flowKind !== "expense") continue
    const numericAmount = Math.abs(Number(event.amount))
    const cents = Math.round((numericAmount + Number.EPSILON) * 100)
    if (!Number.isSafeInteger(cents) || cents <= 0) continue

    const currency = event.currency.trim().toUpperCase() || "CNY"
    let bucket = buckets.get(currency)
    if (!bucket) {
      bucket = { income: new Map(), expense: new Map() }
      buckets.set(currency, bucket)
    }

    const branches = bucket[flowKind]
    const id = event.categoryId == null ? "uncategorized" : `category:${event.categoryId}`
    let branch = branches.get(id)
    if (!branch) {
      branch = { id, label: event.categoryName?.trim() || "未分类", cents: 0, records: [] }
      branches.set(id, branch)
    }
    branch.cents += cents
    branch.records.push({ event, cents })
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => (a === "CNY" ? -1 : b === "CNY" ? 1 : a.localeCompare(b)))
    .map(([currency, bucket]) => {
      const sources = sorted(bucket.income)
      const destinations = sorted(bucket.expense)
      const income = sources.reduce((sum, branch) => sum + branch.cents, 0)
      const expense = destinations.reduce((sum, branch) => sum + branch.cents, 0)
      return { currency, income, expense, sources, destinations }
    })
}
