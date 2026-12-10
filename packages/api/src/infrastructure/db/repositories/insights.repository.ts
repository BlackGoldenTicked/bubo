/**
 * @purpose Read the evidence and persist interpretation attempts in a single ledger.
 * @role    Drizzle repository for AI history and minimal finance evidence queries.
 * @deps    The ledger schema and authoritative asset snapshot selection.
 * @gotcha  The persisted snapshot can outlive its source finance records.
 */

import type { Database } from "@bubo/db"
import { cashflowEvents, categories, insightRuns, type InsightReport } from "@bubo/db/schema"
import { and, desc, eq, gte, lte } from "drizzle-orm"
import { createAssetsRepository } from "./assets.repository"

export type InsightStoredRun = typeof insightRuns.$inferSelect
export type InsightOutcome =
  | { status: "completed"; report: InsightReport }
  | { status: "failed"; error: string }

function spendingRows(
  db: Database,
  range: { from: string; to: string },
  categoryId: string | null,
) {
  return db
    .select({
      date: cashflowEvents.eventDate,
      currency: cashflowEvents.currency,
      amount: cashflowEvents.amount,
      category: categories.name,
    })
    .from(cashflowEvents)
    .leftJoin(categories, eq(cashflowEvents.categoryId, categories.id))
    .where(
      and(
        gte(cashflowEvents.eventDate, range.from),
        lte(cashflowEvents.eventDate, range.to),
        eq(cashflowEvents.status, "active"),
        eq(cashflowEvents.includeInAnalytics, true),
        eq(cashflowEvents.flowKind, "expense"),
        eq(cashflowEvents.direction, "out"),
        categoryId === null ? undefined : eq(cashflowEvents.categoryId, categoryId),
      ),
    )
    .orderBy(cashflowEvents.currency, cashflowEvents.eventDate, cashflowEvents.id)
    .all()
}

export type SpendingRow = ReturnType<typeof spendingRows>[number]

export function createInsightsRepository(db: Database) {
  const assets = createAssetsRepository(db)
  return {
    spendingRows: (range: { from: string; to: string }, categoryId: string | null) =>
      spendingRows(db, range, categoryId),

    expenseCategory: (id: string) =>
      db
        .select({ name: categories.name })
        .from(categories)
        .where(and(eq(categories.id, id), eq(categories.categoryKind, "expense")))
        .get(),

    assetItems: () => assets.listItems(),
    assetSnapshots: (dateTo: string) => assets.listLatestSnapshots({}, dateTo),

    list: () =>
      db
        .select({
          id: insightRuns.id,
          createdAt: insightRuns.createdAt,
          status: insightRuns.status,
          snapshot: insightRuns.snapshot,
        })
        .from(insightRuns)
        .orderBy(desc(insightRuns.createdAt), desc(insightRuns.id))
        .all(),

    get: (id: string) => db.select().from(insightRuns).where(eq(insightRuns.id, id)).get(),

    remove: (id: string) => db.delete(insightRuns).where(eq(insightRuns.id, id)).run(),

    insert: (run: typeof insightRuns.$inferInsert) =>
      db.insert(insightRuns).values(run).onConflictDoNothing().run().changes > 0,
  }
}

export type InsightsRepository = ReturnType<typeof createInsightsRepository>

export function saveInsightOutcome(db: Database, id: string, result: InsightOutcome) {
  db.update(insightRuns)
    .set(result)
    .where(and(eq(insightRuns.id, id), eq(insightRuns.status, "running")))
    .run()
}
