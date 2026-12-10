/**
 * @purpose Prepare local evidence for financial interpretations.
 * @role    Read-only snapshot projection with explicit dates and currency units.
 * @deps    Bubo queries, Drizzle schema, and existing finance rules.
 * @gotcha  The snapshot is both the preview and the exact JSON payload sent to the model.
 */

import type { InsightSection, InsightSnapshot } from "@bubo/db/schema"
import type {
  InsightsRepository,
  SpendingRow,
} from "../../infrastructure/db/repositories/insights.repository"
import { localDateKey } from "../../domain/voice/voice-entry-rules"

export interface ConsumptionSelection {
  theme: "consumption"
  months: 1 | 3 | 6
  categoryId: string | null
}

export interface InvestmentSelection {
  theme: "investment"
  months: 1 | 3 | 6
  market: "all" | "spot" | "contracts"
}

export interface AssetSelection {
  theme: "assets"
  accountIds: string[]
}

export type InsightSelection = ConsumptionSelection | InvestmentSelection | AssetSelection

export function parseInsightSelection(input: unknown): InsightSelection {
  if (!input || typeof input !== "object" || !("theme" in input))
    throw new Error("请选择有效的解读主题")
  if (
    input.theme === "assets" &&
    "accountIds" in input &&
    Array.isArray(input.accountIds) &&
    input.accountIds.every((id: unknown): id is string => typeof id === "string" && id.length > 0)
  ) {
    return { theme: "assets", accountIds: [...new Set(input.accountIds)].sort() }
  }
  if ("months" in input && (input.months === 1 || input.months === 3 || input.months === 6)) {
    if (
      input.theme === "consumption" &&
      "categoryId" in input &&
      (input.categoryId === null || typeof input.categoryId === "string")
    ) {
      return { theme: "consumption", months: input.months, categoryId: input.categoryId }
    }
    if (
      input.theme === "investment" &&
      "market" in input &&
      (input.market === "all" || input.market === "spot" || input.market === "contracts")
    ) {
      return { theme: "investment", months: input.months, market: input.market }
    }
  }
  throw new Error("请选择有效的解读主题和数据范围")
}

export interface DateRange {
  from: string
  to: string
}

function dateKey(date: Date, days: number): string {
  return localDateKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days))
}

function monthsAgo(date: Date, months: number): Date {
  const monthEnd = new Date(date.getFullYear(), date.getMonth() - months + 1, 0)
  return new Date(
    monthEnd.getFullYear(),
    monthEnd.getMonth(),
    Math.min(date.getDate(), monthEnd.getDate()),
  )
}

export function insightRanges(today: Date, months: number) {
  const edge = monthsAgo(today, months)
  return {
    current: { from: dateKey(edge, 1), to: localDateKey(today) },
    previous: { from: dateKey(monthsAgo(today, months * 2), 1), to: localDateKey(edge) },
  }
}

export type EvidenceSection = Omit<InsightSection, "facts"> & {
  facts: Array<Omit<InsightSection["facts"][number], "id">>
}

export function numberEvidence(sections: EvidenceSection[]): InsightSection[] {
  return sections
    .filter((section) => section.facts.length > 0)
    .map((section, sectionIndex) => ({
      ...section,
      facts: section.facts.map((fact, factIndex) => ({
        ...fact,
        value: Number(fact.value.toFixed(2)),
        id: `E${sectionIndex + 1}.${factIndex + 1}`,
      })),
    }))
}

export function grouped<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const group = result.get(key)
    if (group) group.push(row)
    else result.set(key, [row])
  }
  return result
}

function total(rows: SpendingRow[]): number {
  return rows.reduce((sum, row) => sum + Number(row.amount), 0)
}

function spendingEvidence(
  current: SpendingRow[],
  previous: SpendingRow[],
  range: DateRange,
): EvidenceSection[] {
  const comparison = grouped(previous, (row) => row.currency)
  const sections: EvidenceSection[] = []
  for (const [currency, rows] of grouped(current, (row) => row.currency)) {
    const prior = comparison.get(currency) ?? []
    const spend = total(rows)
    const priorSpend = total(prior)
    const largest = rows.reduce((maximum, row) => Math.max(maximum, Number(row.amount)), 0)
    sections.push(
      {
        title: "消费概览",
        unit: currency,
        facts: [
          { label: "本期支出", value: spend },
          {
            label: "上期支出",
            value: priorSpend,
            context: `${range.from} 至 ${range.to} · ${prior.length} 笔`,
          },
          { label: "最大单笔支出", value: largest },
        ],
      },
      {
        title: "消费频次",
        unit: "笔",
        facts: [
          { label: "本期笔数", value: rows.length, context: `按 ${currency} 统计` },
          { label: "上期笔数", value: prior.length, context: `按 ${currency} 统计` },
        ],
      },
      {
        title: "按月支出",
        unit: currency,
        chart: "trend",
        facts: Array.from(
          grouped(rows, (row) => row.date.slice(0, 7)),
          ([label, month]) => ({
            label,
            value: total(month),
            context: `${month.length} 笔；首尾月可能为部分月份`,
          }),
        ),
      },
      {
        title: "消费分类",
        unit: currency,
        chart: "breakdown",
        facts: spendingByCategory(rows, prior),
      },
    )
  }
  return sections
}

function spendingByCategory(rows: SpendingRow[], prior: SpendingRow[]) {
  const priorGroups = grouped(prior, (row) => row.category ?? "未分类")
  return Array.from(
    grouped(rows, (row) => row.category ?? "未分类"),
    ([label, items]) => {
      const previous = priorGroups.get(label) ?? []
      return {
        label,
        value: total(items),
        context: `本期 ${items.length} 笔；上期 ${total(previous).toFixed(2)}、${previous.length} 笔`,
      }
    },
  ).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
}

export function consumptionSnapshot(
  repository: InsightsRepository,
  input: ConsumptionSelection,
  today: Date,
): InsightSnapshot {
  const { current, previous } = insightRanges(today, input.months)
  const rows = repository.spendingRows(current, input.categoryId)
  const prior = repository.spendingRows(previous, input.categoryId)
  const category = input.categoryId === null ? null : repository.expenseCategory(input.categoryId)
  return {
    theme: input.theme,
    scope: category?.name ?? "全部消费分类",
    dateFrom: current.from,
    dateTo: current.to,
    recordCount: rows.length,
    limitations: [
      "只统计已纳入分析的日常支出，按原币种分列。转账、退款和还款另外记账。",
      "上期为紧邻本期的前一个同月数区间。没有记录的日期或币种无法判断是否有实际消费。",
    ],
    sections: numberEvidence(spendingEvidence(rows, prior, previous)),
  }
}
