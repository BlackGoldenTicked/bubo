/**
 * @purpose Catch stale or duplicate transaction marks when switching Sankey views.
 * @role    DOM regression test for the category and all-details rendering lifecycle.
 * @deps    React DOM, Vitest, and the cashflow chart and layout.
 * @gotcha  The animated fan and light sweep remount in the same commit with different keys.
 */

import type { CashflowEventSummary } from "@bubo/api"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { CashflowSankeyChart } from "./CashflowSankeyChart"
import { buildCashflowSankeys } from "./cashflowSankey"
import { layoutCashflowSankey } from "./cashflowSankeyLayout"

it("replaces the previous fan, then draws each record once in all-details mode", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const host = document.createElement("div")
  const root = createRoot(host)
  const event: CashflowEventSummary = {
    id: "one",
    date: "2026-12-03",
    eventDate: "2026-12-03",
    createdAt: "2026-12-03",
    amount: "25.00",
    categoryId: "trip",
    categoryName: "旅行",
    title: "车票",
    currency: "CNY",
    direction: "out",
    flowKind: "expense",
    sourceKind: "manual",
    includeInAnalytics: true,
    status: "active",
    classificationSource: "manual",
    tags: [],
  }
  const [model] = buildCashflowSankeys([
    event,
    { ...event, id: "two", categoryId: "food", categoryName: "餐饮", title: "午餐" },
  ])
  const layout = layoutCashflowSankey(model!)
  const show = (selectedId?: string, allTransactions = false) =>
    act(() => {
      root.render(
        <CashflowSankeyChart
          model={model!}
          layout={layout}
          selectedId={selectedId}
          allTransactions={allTransactions}
          maskAmounts={false}
          money={(cents) => String(cents / 100)}
          onSelect={() => {}}
        />,
      )
    })
  const transactionLabels = () =>
    [...host.querySelectorAll(".cashflow-sankey-transaction-fan [role='img']")].map((node) =>
      node.getAttribute("aria-label"),
    )

  try {
    await show("out:category:trip")
    expect(transactionLabels()).toEqual(["2026-12-03，车票，25"])
    await show("out:category:food")
    expect(transactionLabels()).toEqual(["2026-12-03，午餐，25"])
    await show(undefined, true)
    expect(transactionLabels().sort()).toEqual(["2026-12-03，午餐，25", "2026-12-03，车票，25"])
    await show()
    expect(transactionLabels()).toEqual([])
  } finally {
    await act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
