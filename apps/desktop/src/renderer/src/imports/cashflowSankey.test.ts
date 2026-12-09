/**
 * @purpose Verify aggregation and equal monetary scales across the cashflow journal stages.
 * @role    Renderer regression tests for Sankey records and geometry.
 * @deps    Vitest and the pure model and layout.
 * @gotcha  Category IDs and currencies must stay distinct even when labels match.
 */

import { describe, expect, it } from "vitest"
import type { CashflowEventSummary } from "@bubo/api"
import { buildCashflowSankeys } from "./cashflowSankey"
import {
  layoutAllCashflowTransactions,
  layoutCashflowSankey,
  layoutCashflowTransactions,
} from "./cashflowSankeyLayout"

const entry: CashflowEventSummary = {
  id: "pay-1",
  eventDate: "2026-12-03",
  date: "2026-12-03",
  createdAt: "2026-12-03",
  direction: "in",
  currency: "CNY",
  flowKind: "income",
  categoryId: "salary",
  categoryName: "工资",
  amount: "0.10",
  sourceKind: "manual",
  includeInAnalytics: true,
  status: "active",
  classificationSource: "manual",
  tags: [],
}

describe("cashflow journal", () => {
  it("expands all records across categories without overlapping either transaction column", () => {
    const events = Array.from({ length: 64 }, (_, index) => ({
      ...entry,
      id: `all-record-${index}`,
      flowKind: index < 32 ? "income" : "expense",
      categoryId: String(index % 14),
    }))
    const [model] = buildCashflowSankeys(events)
    const groups = layoutAllCashflowTransactions(layoutCashflowSankey(model!).nodes)

    expect(groups).toHaveLength(28)
    expect(groups.every((group) => group.compact)).toBe(true)
    for (const incoming of [true, false]) {
      const entries = groups
        .filter((group) => group.incoming === incoming)
        .flatMap((group) => group.transactions)
      expect(entries).toHaveLength(32)
      for (let index = 1; index < entries.length; index += 1) {
        const previous = entries[index - 1]!.node
        expect(entries[index]!.node.y).toBeGreaterThan(previous.y + previous.height)
      }
    }
  })

  it("balances decimal incomes and expenses without a phantom remainder", () => {
    const [graph] = buildCashflowSankeys([
      entry,
      { ...entry, id: "pay-2", amount: "0.20" },
      { ...entry, amount: "-0.30", flowKind: "expense", categoryId: null, categoryName: null },
    ])
    const layout = layoutCashflowSankey(graph!)

    expect(graph).toMatchObject({
      currency: "CNY",
      income: 30,
      expense: 30,
      sources: [
        {
          id: "category:salary",
          label: "工资",
          cents: 30,
          records: [{ event: entry, cents: 10 }, { cents: 20 }],
        },
      ],
      destinations: [{ id: "uncategorized", label: "未分类", cents: 30 }],
    })
    expect(layout.nodes.map((node) => node.id)).not.toContain("surplus")
    expect(new Set(layout.links.map((edge) => edge.height)).size).toBe(1)
  })

  it("keeps currencies separate and balances both one-sided periods", () => {
    const [cny, usd] = buildCashflowSankeys([
      entry,
      { ...entry, currency: "USD", flowKind: "expense", amount: "2.00" },
      { ...entry, flowKind: "transfer", amount: "500" },
    ])

    expect(layoutCashflowSankey(cny!).nodes).toContainEqual(
      expect.objectContaining({ id: "surplus", cents: 10, records: [] }),
    )
    expect(layoutCashflowSankey(usd!).nodes).toContainEqual(
      expect.objectContaining({ id: "in:shortfall", cents: 200, records: [] }),
    )
  })

  it("keeps every category and its records available in the overview", () => {
    const events = Array.from({ length: 14 }, (_, index) => ({
      ...entry,
      id: `record-${index}`,
      categoryId: String(index),
    }))
    const [graph] = buildCashflowSankeys(events)
    expect(graph?.income).toBe(140)
    expect(
      graph!.sources.flatMap((branch) => branch.records.map((record) => record.event)),
    ).toEqual(events)
    expect(layoutCashflowSankey(graph!).nodes.filter((node) => node.stage === 0)).toHaveLength(14)
  })

  it("omits zero and invalid amounts", () => {
    expect(
      buildCashflowSankeys([
        { ...entry, amount: "0" },
        { ...entry, amount: "NaN" },
      ]),
    ).toEqual([])
  })

  it.each(["income", "expense"])(
    "preserves the selected %s branch's scale and dates",
    (flowKind) => {
      const [model] = buildCashflowSankeys([
        { ...entry, flowKind, amount: "0.30" },
        { ...entry, flowKind, id: "earlier", date: "2026-12-02", amount: "0.25" },
        { ...entry, flowKind, id: "earliest", date: "2026-12-01", amount: "0.45" },
      ])
      const category = layoutCashflowSankey(model!).nodes.find(
        (node) => node.recordKind === flowKind,
      )!
      const detail = layoutCashflowTransactions(category)

      expect(detail.transactions.map(({ node }) => node.cents)).toEqual([45, 25, 30])
      expect(detail.transactions.map(({ date }) => date)).toEqual([
        "2026-12-01",
        "2026-12-02",
        "2026-12-03",
      ])
      expect(detail.transactions.reduce((sum, { link }) => sum + link.height, 0)).toBeCloseTo(
        category.height,
      )
      expect(detail.transactions.every(({ link }) => link.from.x < link.to.x)).toBe(true)
      expect(detail.incoming).toBe(flowKind === "income")
      expect(new Set(detail.transactions.map(({ node }) => node.color)).size).toBe(3)
    },
  )
})
