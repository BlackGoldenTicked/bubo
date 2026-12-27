/**
 * @purpose Review a parsed voice batch as a tiled set of editable cards and save it in one action.
 * @role    Large review surface opened from the capture sheet when one input yields several records.
 * @deps    tRPC cashflow.create, the reference category list, DateInput, and the batch draft rules.
 * @gotcha  "保存全部" only persists cashflow cards; loans, subscriptions, assets, and trades keep
 *          their own page forms, so those cards stay in the queue and offer 填入表单 instead.
 *          Saved intents must leave the queue in the same step that drops their drafts, otherwise
 *          the badge would count records that already exist in the ledger.
 */

import { useMemo, useState } from "react"
import { Button, Checkbox } from "@heroui/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { CategorySummary } from "@bubo/api"
import type { VoiceIntent } from "@bubo/shared/contracts"
import { trpc } from "@/lib/trpc"
import { dropQueuedVoiceIntents } from "@/lib/voice/intentHandoff"
import { DateInput } from "../components/ui/DateInput"
import {
  buildBatchDrafts,
  countSavableDrafts,
  isDraftSavable,
  toCashflowCreateInput,
  type BatchDraft,
} from "./batchDrafts"

interface Props {
  intents: readonly VoiceIntent[]
  /** Fill one record into its own page form (used for non-cashflow cards). */
  onFill: (intent: VoiceIntent) => void
  /** Remove every remaining card from the queue. */
  onSkipAll: () => void
  /** Called after a save attempt so the sheet can log and decide whether to close. */
  onSaved: (saved: number, remaining: number) => void
}

const DOMAIN_LABEL: Record<string, string> = {
  cashflow: "流水",
  loan: "贷款",
  subscription: "订阅",
  asset: "资产",
  investment: "投资",
  unknown: "未识别",
}

const FIELD_CLASS =
  "h-[30px] min-w-0 rounded-[6px] border border-[var(--hair-2)] bg-[var(--surface-1)] px-2.5 " +
  "text-[12px] text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--ink-5)] " +
  "focus:border-[var(--accent)]"

function summarizeNonCashflow(intent: VoiceIntent): string {
  switch (intent.domain) {
    case "loan":
      return `${intent.name} · 月供 ${intent.paymentAmount || "待填"}`
    case "subscription":
      return `${intent.name} · ${intent.amount || "待填"} / ${intent.billingCycle}`
    case "asset":
      return `${intent.accountName} · ${intent.valueAmount || "待填"}`
    case "investment":
      return `${intent.side === "sell" ? "卖出" : "买入"} ${intent.symbol} × ${intent.quantity || "待填"}`
    default:
      return intent.domain === "unknown" ? "未识别" : ""
  }
}

function CategoryPicker({
  categories,
  value,
  onChange,
}: {
  categories: CategorySummary[]
  value: string | null
  onChange: (next: string | null) => void
}) {
  const selected = categories.find((category) => String(category.id) === String(value))
  return (
    <div className="flex flex-wrap gap-1">
      {categories.map((category) => {
        const active = String(category.id) === String(value)
        const color = category.color ?? "var(--ink-4)"
        return (
          <button
            key={String(category.id)}
            type="button"
            onClick={() => onChange(String(category.id))}
            className="h-[24px] cursor-pointer rounded-[5px] border px-2 text-[11.5px]"
            style={{
              borderColor: active ? color : "var(--hair-2)",
              background: active ? `${color}1f` : "var(--surface-1)",
              color: active ? color : "var(--ink-3)",
              fontWeight: active ? 650 : 500,
            }}
          >
            {category.name}
          </button>
        )
      })}
      {selected == null && value != null && (
        <span className="self-center text-[11px] text-[var(--red)]">分类不在账本中</span>
      )}
    </div>
  )
}

export function VoiceBatchReview({ intents, onFill, onSkipAll, onSaved }: Props) {
  const queryClient = useQueryClient()
  const categoriesQuery = useQuery(trpc.reference.categories.queryOptions())
  const createCashflow = useMutation(trpc.cashflow.create.mutationOptions())
  const [drafts, setDrafts] = useState<BatchDraft[]>(() => buildBatchDrafts(intents))
  const [expanded, setExpanded] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const categories = useMemo(
    () => (categoriesQuery.data ?? []).filter((category) => !category.archived),
    [categoriesQuery.data],
  )
  const savableCount = countSavableDrafts(drafts)
  const otherDrafts = drafts.filter((draft) => draft.intent.domain !== "cashflow")

  function patchDraft(key: string, patch: Partial<BatchDraft>) {
    setDrafts((list) => list.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)))
  }

  async function saveAll() {
    const targets = drafts.filter(isDraftSavable)
    if (targets.length === 0 || saving) return
    setSaving(true)
    setErrors({})
    const saved: BatchDraft[] = []
    const failed: Record<string, string> = {}
    for (const draft of targets) {
      const input = toCashflowCreateInput(draft)
      if (!input) continue
      try {
        await createCashflow.mutateAsync(input)
        saved.push(draft)
      } catch (error) {
        failed[draft.key] = error instanceof Error ? error.message : String(error)
      }
    }
    setSaving(false)
    setErrors(failed)
    if (saved.length === 0) return
    // Drop the drafts and their queued intents together: a saved record must stop counting as
    // pending, otherwise the badge keeps pointing at cards that are already in the ledger.
    setDrafts((list) => list.filter((draft) => !saved.some((item) => item.key === draft.key)))
    await queryClient.invalidateQueries()
    onSaved(saved.length, drafts.length - saved.length)
    dropQueuedVoiceIntents(saved.map((draft) => draft.intent))
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between text-[11.5px] text-[var(--ink-4)]">
        <span>
          共 {drafts.length} 笔待处理，其中 {savableCount} 笔流水可直接保存
        </span>
        <span>调整后点「保存全部」，非流水记录用「填入表单」逐条确认</span>
      </div>

      <div className="grid max-h-[62vh] grid-cols-2 gap-3 overflow-y-auto rounded-[10px] border border-[var(--hair-2)] bg-[var(--surface-2)]/65 p-3">
        {drafts.map((draft, index) => {
          const intent = draft.intent
          const flowKind = intent.domain === "cashflow" ? intent.flowKind : "expense"
          const isIncome = flowKind === "income"
          const accentColor = isIncome ? "var(--accent)" : "var(--red)"
          const error = errors[draft.key]
          return (
            <div
              key={draft.key}
              className="rounded-[10px] border bg-[var(--surface-1)] p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-opacity"
              style={{
                borderColor: error ? "var(--red)" : "var(--hair-2)",
                opacity: draft.include ? 1 : 0.52,
              }}
            >
              <div className="mb-2.5 flex items-center gap-2 border-b border-[var(--hair-3)] pb-2">
                <span className="font-['IBM_Plex_Mono'] text-[11px] font-medium text-[var(--ink-4)]">
                  #{index + 1}
                </span>
                <span className="text-[11.5px] font-medium text-[var(--ink-2)]">
                  {DOMAIN_LABEL[intent.domain] ?? intent.domain} · {isIncome ? "收入" : "支出"}
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  {intent.domain === "cashflow" ? (
                    <Checkbox
                      isSelected={draft.include}
                      onChange={(selected) => patchDraft(draft.key, { include: selected })}
                      aria-label="保存这一笔"
                    />
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-[24px] px-2 text-[11.5px]"
                      onPress={() => onFill(intent)}
                    >
                      填入表单
                    </Button>
                  )}
                </div>
              </div>

              {intent.domain === "cashflow" ? (
                <div className="flex flex-col gap-2">
                  <div className="grid grid-cols-[minmax(0,1fr)_108px] items-center gap-1.5">
                    <input
                      className={`${FIELD_CLASS} w-full`}
                      placeholder="项目"
                      value={draft.title}
                      onChange={(event) => patchDraft(draft.key, { title: event.target.value })}
                    />
                    <label className="flex h-[30px] w-full cursor-text items-center gap-1 rounded-[6px] border border-[var(--hair-2)] bg-[var(--surface-1)] px-2 transition-colors focus-within:border-[var(--accent)]">
                      <span
                        className="select-none font-['IBM_Plex_Mono'] text-[12px] font-semibold"
                        style={{ color: accentColor }}
                      >
                        {isIncome ? "+¥" : "-¥"}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="min-w-0 flex-1 border-none bg-transparent text-right font-['IBM_Plex_Mono'] text-[12.5px] font-semibold outline-none placeholder:text-[var(--ink-5)]"
                        style={{ color: accentColor }}
                        placeholder="0.00"
                        value={draft.amount}
                        onChange={(event) => {
                          const raw = event.target.value.replace(/[^\d.]/g, "")
                          const dot = raw.indexOf(".")
                          const cleaned =
                            dot === -1
                              ? raw
                              : `${raw.slice(0, dot + 1)}${raw
                                  .slice(dot + 1)
                                  .replace(/\./g, "")
                                  .slice(0, 2)}`
                          patchDraft(draft.key, { amount: cleaned })
                        }}
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_108px] items-center gap-1.5">
                    <div className="min-w-0">
                      <DateInput
                        value={draft.date}
                        onChange={(next) => patchDraft(draft.key, { date: next })}
                        size="sm"
                      />
                    </div>
                    <input
                      className={`${FIELD_CLASS} w-full`}
                      placeholder="来源"
                      value={draft.source}
                      onChange={(event) => patchDraft(draft.key, { source: event.target.value })}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 rounded-[6px] border border-[var(--hair-3)] bg-[var(--surface-2)]/50 px-2.5 py-1">
                    <span className="shrink-0 text-[11px] text-[var(--ink-4)]">分类</span>
                    <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-[var(--ink-2)]">
                      {categories.find(
                        (category) => String(category.id) === String(draft.categoryId),
                      )?.name ??
                        intent.categoryName ??
                        "未识别"}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-[22px] px-1.5 text-[11px]"
                      onPress={() =>
                        setExpanded((current) => (current === draft.key ? null : draft.key))
                      }
                    >
                      {expanded === draft.key ? "收起" : "改"}
                    </Button>
                  </div>
                  {expanded === draft.key && (
                    <div className="max-h-[110px] overflow-y-auto rounded-[6px] border border-[var(--hair-3)] p-1.5">
                      <CategoryPicker
                        categories={categories}
                        value={draft.categoryId}
                        onChange={(next) => {
                          patchDraft(draft.key, { categoryId: next })
                          setExpanded(null)
                        }}
                      />
                    </div>
                  )}
                  <input
                    className={`${FIELD_CLASS} w-full`}
                    placeholder="备注（可选）"
                    value={draft.note}
                    onChange={(event) => patchDraft(draft.key, { note: event.target.value })}
                  />
                </div>
              ) : (
                <div className="text-[12px] text-[var(--ink-2)]">
                  {summarizeNonCashflow(intent)}
                </div>
              )}

              {intent.warnings.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-0.5">
                  {intent.warnings.map((warning) => (
                    <li key={warning} className="text-[11px] text-[var(--ink-4)]">
                      {warning}
                    </li>
                  ))}
                </ul>
              )}
              {error && (
                <div className="mt-1.5 text-[11px] text-[var(--red)]">保存失败：{error}</div>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          className="rounded-[5px]"
          isDisabled={savableCount === 0 || saving}
          onPress={() => void saveAll()}
        >
          {saving ? "保存中…" : `保存全部（${savableCount} 笔流水）`}
        </Button>
        {otherDrafts.length > 0 && (
          <span className="text-[11px] text-[var(--ink-4)]">
            另有 {otherDrafts.length} 笔非流水记录需逐条填入表单
          </span>
        )}
        <Button variant="outline" className="ml-auto rounded-[5px]" onPress={onSkipAll}>
          全部跳过
        </Button>
      </div>
    </div>
  )
}
