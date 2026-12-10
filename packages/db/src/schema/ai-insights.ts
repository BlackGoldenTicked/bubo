/**
 * @purpose Store the exact input and validated output of financial interpretations.
 * @role    Ledger-local Drizzle schema for AI report history.
 * @deps    Drizzle SQLite schema builders.
 * @gotcha  Snapshots never refer back to mutable source rows or include credentials.
 */

import { index, sqliteTable, text } from "drizzle-orm/sqlite-core"

export type InsightTheme = "consumption" | "investment" | "assets"

export interface InsightFact {
  id: string
  label: string
  value: number
  context?: string
}

export interface InsightSection {
  title: string
  unit: string
  facts: InsightFact[]
  chart?: "trend" | "breakdown"
}

export interface InsightSnapshot {
  theme: InsightTheme
  scope: string
  dateFrom: string | null
  dateTo: string
  recordCount: number
  limitations: string[]
  sections: InsightSection[]
}

export interface InsightFinding {
  title: string
  observation: string
  interpretation: string
  limitation: string
  evidence: string[]
}

export interface InsightReport {
  summary: string
  findings: InsightFinding[]
  suggestions: Array<{ action: string; finding: number }>
}

export const insightRuns = sqliteTable(
  "insight_runs",
  {
    id: text("id").primaryKey(),
    createdAt: text("created_at").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    status: text("status", { enum: ["running", "completed", "failed"] }).notNull(),
    snapshot: text("snapshot", { mode: "json" }).$type<InsightSnapshot>().notNull(),
    report: text("report", { mode: "json" }).$type<InsightReport>(),
    error: text("error"),
  },
  (table) => ({ createdAtIdx: index("idx_insight_runs_created_at").on(table.createdAt) }),
)
