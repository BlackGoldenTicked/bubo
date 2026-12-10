/**
 * @purpose Preview, generate, and retrieve ledger-local AI interpretations.
 * @role    Application service for the insight snapshot and history lifecycle.
 * @deps    The insight repository, the insight projections, and a fixed DeepSeek client.
 * @gotcha  In-flight jobs are process-local; an unfinished row from an earlier launch is reported as interrupted.
 */

import type { BuboApi } from "../../index"
import { householdSnapshot } from "./asset-snapshot"
import { investmentSnapshot } from "./investment-snapshot"
import { createHash } from "node:crypto"
import type { InsightSnapshot } from "@bubo/db/schema"
import type {
  InsightOutcome,
  InsightsRepository,
  InsightStoredRun,
} from "../../infrastructure/db/repositories/insights.repository"
import { INSIGHT_MODEL, INSIGHT_PROMPT_VERSION, requestInsight } from "./insight-model"
import {
  consumptionSnapshot,
  parseInsightSelection,
  type InsightSelection,
} from "./insight-snapshot"

import type { LlmTextDelta } from "../../infrastructure/ai/llm-entry-client"

export type InsightProgress = Record<LlmTextDelta["kind"], string>

export { parseInsightSelection }
export type { InsightSelection }

function parseId(value: unknown): string {
  if (typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) {
    return value
  }
  throw new Error("无效的解读记录")
}

export function parseInsightId(input: unknown): string {
  return parseId(input)
}

export type GenerateInsightInput =
  | { id: string; selection: InsightSelection; fingerprint: string }
  | { id: string; retryOf: string }

export function parseGenerateInsight(input: unknown): GenerateInsightInput {
  if (input && typeof input === "object" && "id" in input) {
    const id = parseId(input.id)
    if ("retryOf" in input) return { id, retryOf: parseId(input.retryOf) }
    if (
      "selection" in input &&
      "fingerprint" in input &&
      typeof input.fingerprint === "string" &&
      /^[\da-f]{64}$/.test(input.fingerprint)
    ) {
      return {
        id,
        selection: parseInsightSelection(input.selection),
        fingerprint: input.fingerprint,
      }
    }
  }
  throw new Error("请先预览本次解读的数据")
}

export class InsightsApi {
  constructor(
    private readonly repository: InsightsRepository,
    private readonly ledgerId: string,
    private readonly api: BuboApi,
    private readonly readProgress: (id: string) => InsightProgress | undefined = () => undefined,
  ) {}

  async preview(selection: InsightSelection, today = new Date()) {
    const snapshot =
      selection.theme === "consumption"
        ? consumptionSnapshot(this.repository, selection, today)
        : selection.theme === "assets"
          ? householdSnapshot(this.repository, selection, today)
          : await investmentSnapshot(this.api, selection, today)
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([this.ledgerId, INSIGHT_MODEL, INSIGHT_PROMPT_VERSION, snapshot]))
      .digest("hex")
    return { snapshot, fingerprint }
  }

  private displayStatus(
    id: string,
    status: InsightStoredRun["status"],
  ): InsightStoredRun["status"] | "interrupted" {
    return status === "running" && !this.readProgress(id) ? "interrupted" : status
  }

  list() {
    return this.repository.list().map(({ snapshot, ...row }) => ({
      ...row,
      status: this.displayStatus(row.id, row.status),
      theme: snapshot.theme,
      scope: snapshot.scope,
      dateFrom: snapshot.dateFrom,
      dateTo: snapshot.dateTo,
    }))
  }

  get(id: string) {
    const row = this.repository.get(id)
    if (!row) return null
    const status = this.displayStatus(id, row.status)
    const progress = status === "running" ? this.readProgress(id) : undefined
    return { ...row, status, progress: progress ? { ...progress } : undefined }
  }

  remove(id: string) {
    this.repository.remove(id)
  }

  private async resolveSnapshot(input: GenerateInsightInput): Promise<InsightSnapshot> {
    if ("retryOf" in input) {
      const previous = this.get(input.retryOf)
      if (!previous || (previous.status !== "failed" && previous.status !== "interrupted"))
        throw new Error("这条记录无法重试")
      return previous.snapshot
    }
    const preview = await this.preview(input.selection)
    if (input.fingerprint !== preview.fingerprint) {
      throw new Error("数据范围或内容已更新，请重新预览后生成")
    }
    return preview.snapshot
  }

  async start(input: GenerateInsightInput, apiKey: string) {
    if (this.get(input.id)) return null
    const snapshot = await this.resolveSnapshot(input)
    if (!snapshot.recordCount) throw new Error("所选范围内没有可解读的数据")
    if (!apiKey) throw new Error("请先在设置的 AI 语音区填写 DeepSeek API Key")
    const inserted = this.repository.insert({
      id: input.id,
      createdAt: new Date().toISOString(),
      model: INSIGHT_MODEL,
      promptVersion: INSIGHT_PROMPT_VERSION,
      status: "running",
      snapshot,
    })
    return inserted ? snapshot : null
  }
}

export async function resolveInsight(
  apiKey: string,
  snapshot: InsightSnapshot,
  request = requestInsight,
  onDelta?: (delta: LlmTextDelta) => void,
): Promise<InsightOutcome> {
  try {
    return { status: "completed", report: await request(apiKey, snapshot, onDelta) }
  } catch (error) {
    return { status: "failed", error: insightError(error) }
  }
}

function insightError(error: unknown): string {
  if (error instanceof Error && "status" in error) {
    if (error.status === 401 || error.status === 403) return "DeepSeek 拒绝了请求，请检查 API Key"
    if (error.status === 402) return "DeepSeek 账户余额不足"
    if (error.status === 429) return "DeepSeek 请求过于频繁，请稍后重试"
  }
  if (error instanceof Error && error.message.startsWith("模型"))
    return error.message.replace("记账结果", "解读结果")
  return "未能从 DeepSeek 获取报告，请检查网络后重试"
}
