/**
 * @purpose Verify interpretation privacy, preview consistency, and durable history against SQLite.
 * @role    Integration coverage for the fixed-model feature's local workflow.
 * @deps    The regular SQLite migrations, Bubo facade, and a controlled DeepSeek response.
 * @gotcha  No personal data or network credentials are used by these tests.
 */

import { randomUUID } from "node:crypto"
import { resolve } from "node:path"
import BetterSqlite3 from "better-sqlite3"
import { drizzle } from "drizzle-orm/better-sqlite3"
import { migrate } from "drizzle-orm/better-sqlite3/migrator"
import { schema } from "@bubo/db"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createBuboApi,
  type InsightsApi,
  createInsightsApi,
  resolveInsight,
  saveInsightOutcome,
  type GenerateInsightInput,
  type BuboApi,
} from "../src"
import { parseInsightReport } from "../src/use-cases/insights/insight-model"
import { insightRanges } from "../src/use-cases/insights/insight-snapshot"

let client: BetterSqlite3.Database
let db: ReturnType<typeof drizzle<typeof schema>>
let insights: InsightsApi
let api: BuboApi

beforeEach(() => {
  client = new BetterSqlite3(":memory:")
  db = drizzle(client, { schema })
  migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../db/migrations") })
  api = createBuboApi(db)
  insights = createInsightsApi(db, "test-ledger", api)
})

afterEach(() => client.close())

const selection = { theme: "consumption", months: 1, categoryId: null } satisfies Parameters<
  InsightsApi["preview"]
>[0]
const request = () =>
  vi.fn(async (_key: string, snapshot: Awaited<ReturnType<InsightsApi["preview"]>>["snapshot"]) =>
    parseInsightReport(
      {
        summary: "本期消费记录有限",
        findings: [
          {
            title: "本期支出",
            observation: "有一笔日常支出",
            interpretation: "可继续观察",
            limitation: "当前只有一笔",
            evidence: [snapshot.sections[0].facts[0].id],
          },
        ],
        suggestions: [{ action: "下期按同一范围复查", finding: 0 }],
      },
      snapshot,
    ),
  )

async function generateRun(
  input: GenerateInsightInput,
  apiKey: string,
  model: Parameters<typeof resolveInsight>[2],
) {
  const snapshot = await insights.start(input, apiKey)
  if (snapshot) saveInsightOutcome(db, input.id, await resolveInsight(apiKey, snapshot, model))
  const run = insights.get(input.id)
  if (!run) throw new Error("missing report")
  return run
}

function value<T>(result: { success: true; data: T } | { success: false; error: string }): T {
  if (!result.success) throw new Error(result.error)
  return result.data
}

async function spend(amount: string, includeInAnalytics = true, currency = "CNY") {
  const { current } = insightRanges(new Date(), 1)
  const event = value(
    await api.createCashflowEvent({
      eventDate: current.to,
      amount,
      currency,
      direction: "out",
      flowKind: "expense",
      title: "PRIVATE MERCHANT",
      userNote: "PRIVATE NOTE",
    }),
  )
  if (!includeInAnalytics)
    await api.setCashflowEventAnalyticsIncluded({ id: event.id, includeInAnalytics })
  return event
}

describe("consumption interpretation", () => {
  it("keeps ranges contiguous at month end", () => {
    expect(insightRanges(new Date(2026, 2, 31), 1)).toEqual({
      current: { from: "2026-03-01", to: "2026-03-31" },
      previous: { from: "2026-02-01", to: "2026-02-28" },
    })
  })

  it("previews only selected analytics records and separates currencies", async () => {
    await spend("12")
    await spend("9000", false)
    await spend("5", true, "USD")
    const { snapshot } = await insights.preview(selection)
    expect(snapshot.recordCount).toBe(2)
    expect(
      snapshot.sections
        .filter((section) => section.title === "消费概览")
        .map((section) => [section.unit, section.facts[0].value]),
    ).toEqual([
      ["CNY", 12],
      ["USD", 5],
    ])
    expect(JSON.stringify(snapshot)).not.toContain("PRIVATE")
  })

  it("uses reviewed data once, preserves history, and rejects a stale preview", async () => {
    const event = await spend("12")
    const preview = await insights.preview(selection)
    const id = randomUUID()
    const generate = { id, selection, fingerprint: preview.fingerprint }
    const model = request()
    const report = await generateRun(generate, "test-key", model)
    expect(report.status).toBe("completed")
    expect(model).toHaveBeenCalledWith("test-key", preview.snapshot, undefined)
    await generateRun(generate, "test-key", model)
    expect(model).toHaveBeenCalledTimes(1)
    value(await api.updateCashflowEvent({ id: event.id, amount: "500" }))
    expect(insights.get(id)?.snapshot).toEqual(preview.snapshot)
    await expect(generateRun({ ...generate, id: randomUUID() }, "test-key", model)).rejects.toThrow(
      "重新预览",
    )
    expect(insights.list()).toHaveLength(1)
    value(await api.resetAllData())
    expect(insights.list()).toHaveLength(0)
  })

  it("retains failed attempts and sends the original input on retry", async () => {
    await spend("12")
    const preview = await insights.preview(selection)
    const failed = await generateRun(
      { id: randomUUID(), selection, fingerprint: preview.fingerprint },
      "test-key",
      async () => {
        throw new Error("connection details")
      },
    )
    expect(failed.status).toBe("failed")
    expect(failed.error).not.toContain("connection details")
    await spend("52")
    const model = request()
    const retry = await generateRun({ id: randomUUID(), retryOf: failed.id }, "test-key", model)
    expect(retry.status).toBe("completed")
    expect(model).toHaveBeenCalledWith("test-key", preview.snapshot, undefined)
    insights.remove(failed.id)
    expect(insights.get(failed.id)).toBeNull()
    expect(insights.list().map((run) => run.id)).toEqual([retry.id])
  })
})

it("separates period investment gains from current holdings and quotes", async () => {
  const today = new Date(2026, 11, 10)
  const spot = value(
    await api.createInvestmentPosition({
      symbol: "PRIVATE-SYMBOL",
      instrumentKind: "stock",
      currency: "USD",
      initialQuantity: "10",
      initialPrice: "100",
      initialExecutedAt: "2026-09-01T08:00:00",
    }),
  )
  value(
    await api.addInvestmentTransaction({
      positionId: spot.id,
      side: "sell",
      quantity: "2",
      price: "130",
      feeAmount: "5",
      executedAt: "2026-11-20T08:00:00",
    }),
  )
  value(
    await api.recordPriceQuote({
      symbol: "PRIVATE-SYMBOL",
      price: "125",
      currency: "USD",
      quotedAt: "2026-12-01T08:00:00",
    }),
  )
  const contract = value(
    await api.createContractPosition({
      symbol: "OTHER-PRIVATE-SYMBOL",
      side: "short",
      marginMode: "isolated",
      leverageBps: 50000,
      quantity: "2",
      entryPrice: "100",
      marginAmount: "40",
      currency: "USD",
      openedAt: "2026-11-12T08:00:00",
    }),
  )
  value(
    await api.closeContractPosition({
      id: contract.id,
      exitPrice: "90",
      closedAt: "2026-11-20T09:00:00",
    }),
  )
  const { snapshot } = await insights.preview(
    { theme: "investment", months: 1, market: "all" },
    today,
  )
  const evidence = new Map(snapshot.sections.map((section) => [section.title, section.facts[0]]))
  expect(evidence.get("现货区间概览")?.value).toBe(55)
  expect(evidence.get("现货当前浮动盈亏")?.value).toBe(200)
  expect(evidence.get("当前现货估值")).toMatchObject({
    value: 1000,
    context: expect.stringContaining("2026-12-01"),
  })
  expect(evidence.get("合约区间概览")?.value).toBe(20)
  expect(JSON.stringify(snapshot)).not.toContain("PRIVATE-SYMBOL")
  const spotOnly = await insights.preview({ theme: "investment", months: 1, market: "spot" }, today)
  expect(spotOnly.snapshot.sections.some((section) => section.title.startsWith("合约"))).toBe(false)
})

it("reviews the selected asset snapshots as of today without adding projected obligations", async () => {
  const bank = value(await api.createAssetItem({ name: "PRIVATE ACCOUNT", assetType: "bank" }))
  const liability = value(
    await api.createAssetItem({ name: "PRIVATE LIABILITY", assetType: "liability" }),
  )
  value(
    await api.addAssetSnapshot({
      assetItemId: bank.id,
      valueAmount: "15000",
      snapshotAt: "2026-12-01T09:00:00",
    }),
  )
  value(
    await api.addAssetSnapshot({
      assetItemId: bank.id,
      valueAmount: "80000",
      snapshotAt: "2027-01-01T09:00:00",
    }),
  )
  value(
    await api.addAssetSnapshot({
      assetItemId: liability.id,
      valueAmount: "3000",
      snapshotAt: "2026-12-02T09:00:00",
    }),
  )
  const date = new Date(2026, 11, 10)
  const { snapshot } = await insights.preview({ theme: "assets", accountIds: [] }, date)
  expect(snapshot.recordCount).toBe(2)
  expect(snapshot.sections[0].facts.map(({ value }) => value)).toEqual([15000, 3000, 12000, 15000])
  expect(JSON.stringify(snapshot)).not.toContain("PRIVATE")
  const selected = await insights.preview(
    { theme: "assets", accountIds: [String(liability.id)] },
    date,
  )
  expect(selected.snapshot.sections[0].facts.map(({ value }) => value)).toEqual([0, 3000, -3000, 0])
})
