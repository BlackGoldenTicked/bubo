/**
 * @purpose Render and manage the subscriptions overview page workflow.
 * @role    Renderer feature surface for recurring future obligations.
 * @deps    React, tRPC subscription plans, shared read-time projection rules, calendar/list UI, and forms.
 * @gotcha  Projected charges are ephemeral forecasts; actual deductions come only from linked cashflow.
 */

import { useEffect, useMemo, useState } from "react"
import { Button, Input, Label, Modal } from "@heroui/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Outlet, useRouterState } from "@tanstack/react-router"
import { Controller, useForm } from "react-hook-form"
import { ScrollArea } from "../components/ui/ScrollArea"
import { EmptyState } from "../components/ui/EmptyState"
import { QueryState } from "../components/ui/QueryState"
import { useConfirm } from "../components/ui/ConfirmModal"
import {
  BulkActionBar,
  BulkManageButton,
  RowDeleteButton,
  RowSelectCheckbox,
} from "../components/ui/BulkEdit"
import { useBulkSelection } from "@/lib/useBulkSelection"
import { trpc } from "@/lib/trpc"
import { usePagePerf } from "@/lib/debug/perf"
import { continueVoiceQueue } from "@/lib/voice/voiceQueueControl"
import { useVoiceIntent } from "@/lib/voice/useVoiceIntent"
import { localDateKey, monthCells } from "@/lib/dates"
import { SUBSCRIPTION_CATEGORY_COLORS } from "@/lib/domainDisplay"
import { useMoney } from "@/lib/useMoney"
import { SubscriptionDetailPanel } from "./SubscriptionDetailPanel"
import { CategoryDonut } from "../components/charts/CategoryDonut"
import { HorizontalRankBars } from "../components/charts/HorizontalRankBars"
import { FormField } from "../components/ui/FormField"
import { CurrencySelect } from "../components/ui/CurrencySelect"
import { DateInput } from "../components/ui/DateInput"
import { MoneyAmount } from "../components/ui/MoneyAmount"
import { useCurrentRates } from "@/lib/useCurrentRates"
import { currencySymbol } from "@bubo/shared"
import { nextSubscriptionChargeDate, projectSubscriptionPlans } from "@bubo/shared"

interface Sub {
  id: string
  name: string
  cat: "fun" | "sub" | "shop"
  cycle: "月" | "年"
  amt: number
  next: string
  cur: string
  auto: boolean
}

type SubForm = {
  name: string
  cycle: "月" | "年"
  amt: string
  next: string
  auto: boolean
  cur: string
}
const EMPTY: SubForm = {
  name: "",
  cycle: "月",
  amt: "",
  next: localDateKey(),
  auto: true,
  cur: "CNY",
}

function AddSubModal({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean
  /** Voice intents prefill the same fields the user would type. */
  initial?: SubForm
  onClose: () => void
  onSave: (form: SubForm) => void | Promise<void>
}) {
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
    watch,
    control,
  } = useForm<SubForm>({ defaultValues: initial ?? EMPTY })
  const form = watch()

  useEffect(() => {
    if (open) reset(initial ?? EMPTY)
  }, [initial, open, reset])

  function handleClose() {
    reset(EMPTY)
    onClose()
  }

  return (
    <Modal.Backdrop
      isOpen={open}
      onOpenChange={(v) => {
        if (!v) handleClose()
      }}
    >
      <Modal.Container>
        <Modal.Dialog style={{ maxWidth: 420 }}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>添加订阅</Modal.Heading>
            <p style={{ fontSize: 12, color: "var(--ink-4)", marginTop: 2 }}>周期性自动扣费</p>
          </Modal.Header>
          <Modal.Body>
            <form
              id="subscription-form"
              onSubmit={(event) => {
                event.preventDefault()
                void handleSubmit(async (values) => {
                  await onSave(values)
                  handleClose()
                })()
              }}
              style={{ display: "flex", flexDirection: "column", gap: 16 }}
            >
              <FormField label="名称" required error={errors.name?.message}>
                <Input
                  variant="secondary"
                  placeholder="例如：Netflix"
                  aria-invalid={Boolean(errors.name)}
                  {...register("name", {
                    validate: (value) => value.trim().length > 0 || "请输入订阅名称",
                  })}
                />
              </FormField>
              <FormField label="扣费金额" required error={errors.amt?.message}>
                <Input
                  variant="secondary"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  aria-invalid={Boolean(errors.amt)}
                  {...register("amt", {
                    validate: (value) =>
                      (value.trim().length > 0 && Number(value) > 0) || "请输入大于 0 的金额",
                  })}
                />
              </FormField>
              <FormField label="币种">
                <CurrencySelect value={form.cur} onChange={(c) => setValue("cur", c)} />
              </FormField>
              <div>
                <Label
                  style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 8, display: "block" }}
                >
                  扣费周期
                </Label>
                <div style={{ display: "flex", gap: 8 }}>
                  {(["月", "年"] as const).map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setValue("cycle", c)}
                      style={{
                        padding: "7px 20px",
                        borderRadius: 9,
                        fontSize: 13,
                        fontWeight: 500,
                        cursor: "pointer",
                        border:
                          form.cycle === c
                            ? "1px solid var(--accent-line)"
                            : "1px solid var(--hair)",
                        background: form.cycle === c ? "var(--accent-soft)" : "var(--surface)",
                        color: form.cycle === c ? "var(--accent)" : "var(--ink-2)",
                        transition: "all .12s",
                      }}
                    >
                      {c}付
                    </button>
                  ))}
                </div>
              </div>
              <FormField label="下次扣费日期" required error={errors.next?.message}>
                <Controller
                  control={control}
                  name="next"
                  rules={{ required: "请选择扣费日期" }}
                  render={({ field }) => (
                    <DateInput
                      value={field.value}
                      onChange={field.onChange}
                      isInvalid={Boolean(errors.next)}
                    />
                  )}
                />
              </FormField>
              <div
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}
              >
                <Label style={{ fontSize: 13, color: "var(--ink-2)" }}>自动续费</Label>
                <button
                  type="button"
                  onClick={() => setValue("auto", !form.auto)}
                  style={{
                    width: 40,
                    height: 22,
                    borderRadius: 11,
                    border: "none",
                    cursor: "pointer",
                    background: form.auto ? "var(--accent)" : "var(--hair-2)",
                    position: "relative",
                    transition: "background .15s",
                  }}
                >
                  <span
                    style={{
                      position: "absolute",
                      top: 2,
                      left: form.auto ? 20 : 2,
                      width: 18,
                      height: 18,
                      borderRadius: "50%",
                      background: "var(--accent-foreground)",
                      transition: "left .15s",
                      boxShadow: "0 1px 3px rgba(0,0,0,.2)",
                    }}
                  />
                </button>
              </div>
            </form>
          </Modal.Body>
          <Modal.Footer>
            <Button
              variant="primary"
              isDisabled={isSubmitting}
              onPress={() =>
                void handleSubmit(async (values) => {
                  await onSave(values)
                  handleClose()
                })()
              }
            >
              {isSubmitting ? "汇率加载中…" : "保存"}
            </Button>
            <Button variant="outline" slot="close">
              取消
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

export function SubscriptionsPage() {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const bulk = useBulkSelection()
  const [showAdd, setShowAdd] = useState(false)
  const [voiceSubForm, setVoiceSubForm] = useState<SubForm | undefined>(undefined)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useVoiceIntent("subscription", (intent) => {
    setVoiceSubForm({
      name: intent.name,
      cycle: intent.billingCycle === "yearly" ? "年" : "月",
      amt: intent.amount,
      next: intent.nextChargeDate,
      auto: intent.autoRenew,
      cur: intent.currency,
    })
    setShowAdd(true)
  })
  const now = new Date()
  const year = now.getFullYear()
  const mon = now.getMonth() + 1
  const today = now.getDate()
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`
  const monthEnd = `${year}-${String(mon).padStart(2, "0")}-${String(new Date(year, mon, 0).getDate()).padStart(2, "0")}`
  const localToday = localDateKey(now)
  const subscriptionsQuery = useQuery(trpc.subscriptions.list.queryOptions({ status: "active" }))
  usePagePerf("subscriptions", [{ name: "subscriptions.list", query: subscriptionsQuery }])
  const createSubscription = useMutation(
    trpc.subscriptions.create.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries(trpc.subscriptions.list.queryFilter())
        await queryClient.invalidateQueries(trpc.loans.futurePressure.queryFilter())
        // Awaited so a brand-new foreign currency's rate is fetched before the save
        // resolves — the total is correct the moment the modal closes.
        await queryClient.invalidateQueries(trpc.reference.currentRates.queryFilter())
      },
    }),
  )

  const archiveSubscription = useMutation(trpc.subscriptions.archive.mutationOptions())

  const fmt = useMoney()
  const { toDisplay, baseSymbol, base } = useCurrentRates()
  const subNameById = useMemo(
    () => new Map((subscriptionsQuery.data ?? []).map((sub) => [String(sub.id), sub])),
    [subscriptionsQuery.data],
  )
  const subs: Sub[] = useMemo(
    () =>
      (subscriptionsQuery.data ?? []).map((sub) => ({
        id: String(sub.id),
        name: sub.name,
        cat: sub.billingCycle === "yearly" ? "shop" : "sub",
        cycle: sub.billingCycle === "yearly" ? "年" : "月",
        amt: Math.abs(Number(sub.amount) || 0),
        next: (nextSubscriptionChargeDate(sub, localToday) ?? sub.nextChargeDate).slice(5),
        cur: sub.currency,
        auto: sub.autoRenew,
      })),
    [localToday, subscriptionsQuery.data],
  )
  const projectedOccurrences = useMemo(
    () => projectSubscriptionPlans(subscriptionsQuery.data ?? [], monthStart, monthEnd),
    [monthEnd, monthStart, subscriptionsQuery.data],
  )
  const byDay = useMemo(() => {
    const output: Record<number, Sub[]> = {}
    for (const occurrence of projectedOccurrences) {
      const sub = subNameById.get(String(occurrence.subscriptionId))
      const day = Number(occurrence.dueDate.slice(8, 10))
      const row: Sub = {
        id: String(occurrence.id),
        name: sub?.name ?? "订阅",
        cat: sub?.billingCycle === "yearly" ? "shop" : "sub",
        cycle: sub?.billingCycle === "yearly" ? "年" : "月",
        amt: Math.abs(Number(occurrence.amount) || 0),
        next: occurrence.dueDate.slice(5),
        cur: occurrence.currency,
        auto: sub?.autoRenew ?? true,
      }
      output[day] = [...(output[day] ?? []), row]
    }
    return output
  }, [projectedOccurrences, subNameById])
  const monthCharges = Object.values(byDay).flat()
  // Convert each charge to the base currency before summing; mixed-currency totals
  // are meaningless otherwise. Buckets without a rate contribute 0 (see useCurrentRates).
  const monthTotal = monthCharges.reduce((sum, sub) => sum + (toDisplay(sub.amt, sub.cur) ?? 0), 0)
  const subMonthly = subs.reduce((sum, sub) => {
    const m = toDisplay(sub.amt, sub.cur) ?? 0
    return sum + (sub.cycle === "年" ? m / 12 : m)
  }, 0)
  const subYearly = subs.reduce((sum, sub) => {
    const y = toDisplay(sub.amt, sub.cur) ?? 0
    return sum + (sub.cycle === "年" ? y : y * 12)
  }, 0)
  const cells = monthCells(year, mon)
  /** Only rows on screen count as selected; stale ids from a previous list never delete. */
  const selectedSubIds = subs.filter((sub) => bulk.isSelected(sub.id)).map((sub) => sub.id)

  async function handleSave(form: SubForm) {
    await createSubscription.mutateAsync({
      name: form.name.trim(),
      amount: Math.abs(Number(form.amt) || 0).toFixed(2),
      billingCycle: form.cycle === "年" ? "yearly" : "monthly",
      nextChargeDate: form.next,
      autoRenew: form.auto,
      currency: form.cur,
    })
  }

  async function refreshSubscriptionViews() {
    await queryClient.invalidateQueries(trpc.subscriptions.list.queryFilter())
    await queryClient.invalidateQueries(trpc.loans.futurePressure.queryFilter())
    await queryClient.invalidateQueries(trpc.reference.currentRates.queryFilter())
  }

  async function removeSubscription(id: string) {
    await archiveSubscription.mutateAsync({ id })
    await refreshSubscriptionViews()
    if (selectedId === id) setSelectedId(null)
  }

  function confirmRemoveSubscription(sub: Sub) {
    confirm({
      title: "取消订阅",
      description: `「${sub.name}」会从订阅列表移除，之后的扣费预测不再包含它。`,
      confirmText: "取消订阅",
      danger: true,
      onConfirm: () => removeSubscription(sub.id),
    })
  }

  function confirmRemoveSelected(ids: string[]) {
    if (ids.length === 0) return
    confirm({
      title: `取消 ${ids.length} 个订阅`,
      description: "这些订阅会从订阅列表移除，之后的扣费预测不再包含它们。",
      confirmText: "取消订阅",
      loadingText: "处理中…",
      danger: true,
      onConfirm: async () => {
        let failed = 0
        for (const id of ids) {
          try {
            await archiveSubscription.mutateAsync({ id })
          } catch {
            failed += 1
          }
        }
        bulk.exit()
        if (selectedId != null && ids.includes(selectedId)) setSelectedId(null)
        await refreshSubscriptionViews()
        if (failed > 0) throw new Error(`${failed} 个订阅取消失败`)
      },
    })
  }

  const pathname = useRouterState({ select: (s) => s.location.pathname })
  if (pathname !== "/subscriptions") return <Outlet />
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
        background: "var(--surface-1)",
      }}
    >
      {/* Fixed header */}
      <div
        style={{
          flexShrink: 0,
          padding: "28px 32px 16px",
          borderBottom: "1px solid var(--hair-2)",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: 40 }}>
          <div>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>每月订阅</div>
            <div
              style={{
                fontFamily: "var(--mono)",
                fontSize: 34,
                fontWeight: 600,
                letterSpacing: "-0.03em",
                color: "var(--ink)",
                marginTop: 3,
              }}
            >
              {baseSymbol}
              {fmt(subMonthly)}
            </div>
          </div>
          <div style={{ paddingTop: 6 }}>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>本月扣费</div>
            <div
              style={{
                fontFamily: "var(--mono)",
                fontSize: 16,
                fontWeight: 500,
                color: "var(--ink)",
                marginTop: 3,
                letterSpacing: "-0.01em",
              }}
            >
              {baseSymbol}
              {fmt(monthTotal)} · {monthCharges.length} 笔
            </div>
          </div>
          <div style={{ paddingTop: 6 }}>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>订阅数 / 自动续费</div>
            <div
              style={{
                fontFamily: "var(--mono)",
                fontSize: 16,
                fontWeight: 500,
                color: "var(--ink)",
                marginTop: 3,
                letterSpacing: "-0.01em",
              }}
            >
              {subs.length} / {subs.filter((s) => s.auto).length}
            </div>
          </div>
          <div style={{ marginLeft: "auto", paddingTop: 8 }}>
            <Button size="sm" variant="primary" onPress={() => setShowAdd(true)}>
              ＋ 添加订阅
            </Button>
          </div>
        </div>
      </div>

      {/* Two independent scroll columns */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Left: subscription list — fixed header, scrollable list, pinned totals */}
        <div
          style={{
            width: 390,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            borderRight: "1px solid var(--hair-2)",
          }}
        >
          <div
            style={{
              flexShrink: 0,
              padding: "20px 24px 8px",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink)" }}>全部订阅</span>
            <div style={{ marginLeft: "auto" }}>
              {!bulk.active && (
                <BulkManageButton onPress={bulk.enter} className="h-[26px] px-2 text-[11px]" />
              )}
            </div>
          </div>

          {bulk.active && (
            <BulkActionBar
              count={selectedSubIds.length}
              total={subs.length}
              allSelected={subs.length > 0 && selectedSubIds.length === subs.length}
              onSelectAll={(next) =>
                bulk.selectAll(
                  subs.map((sub) => sub.id),
                  next,
                )
              }
              onDelete={() => confirmRemoveSelected(selectedSubIds)}
              onExit={bulk.exit}
              deleteLabel="取消订阅"
              noun="个"
              style={{ flexShrink: 0, padding: "0 24px 8px", gap: 8 }}
            />
          )}

          {/* Scrollable list */}
          <ScrollArea className="h-full" style={{ flex: 1, minHeight: 0 }}>
            <div style={{ padding: "0 18px 16px" }}>
              <QueryState query={subscriptionsQuery} skeletonRows={5}>
                {subs.map((s, i) => {
                  const isSelected = bulk.active ? bulk.isSelected(s.id) : selectedId === s.id
                  return (
                    <div
                      key={s.id}
                      className="group"
                      style={{
                        borderTop: i === 0 ? "none" : "1px solid var(--hair-3)",
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      {bulk.active && (
                        <RowSelectCheckbox
                          checked={bulk.isSelected(s.id)}
                          onChange={() => bulk.toggle(s.id)}
                          label={`选择 ${s.name}`}
                        />
                      )}
                      <Button
                        variant="ghost"
                        aria-selected={isSelected}
                        onPress={() => {
                          if (bulk.active) bulk.toggle(s.id)
                          else setSelectedId(s.id)
                        }}
                        style={{
                          width: "auto",
                          flex: 1,
                          minWidth: 0,
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          height: "auto",
                          padding: "10px 6px",
                          border: "none",
                          borderRadius: 6,
                          outline: "none",
                          boxShadow: "none",
                          textAlign: "left",
                          justifyContent: "flex-start",
                          background: isSelected ? "var(--row-selected)" : "transparent",
                        }}
                      >
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            padding: "2px 8px",
                            borderRadius: 100,
                            fontSize: 9.5,
                            border: "1px solid var(--hair)",
                            background: "var(--surface-2)",
                            color: "var(--ink-3)",
                            whiteSpace: "nowrap",
                            flexShrink: 0,
                          }}
                        >
                          {s.cycle}付
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 13,
                              color: "var(--ink)",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {s.name}
                          </div>
                          <div style={{ fontSize: 10.5, color: "var(--ink-4)", marginTop: 1 }}>
                            下次 {s.next} · {s.auto ? "自动续费" : "手动"}
                          </div>
                        </div>
                        <span
                          style={{
                            display: "flex",
                            justifyContent: "flex-end",
                            fontFamily: "var(--mono)",
                            fontSize: 13,
                            fontWeight: 500,
                            letterSpacing: "-0.01em",
                            flexShrink: 0,
                          }}
                        >
                          <MoneyAmount amount={s.amt} currency={s.cur} base={base} />
                        </span>
                      </Button>
                      {!bulk.active && (
                        <RowDeleteButton
                          label="取消订阅"
                          onPress={() => confirmRemoveSubscription(s)}
                        />
                      )}
                    </div>
                  )
                })}
                {subs.length === 0 && (
                  <EmptyState
                    icon="subscriptions"
                    title="暂无订阅"
                    hint="添加订阅后，这里会显示每月固定支出与扣费日历"
                    action={{ label: "＋ 添加订阅", onClick: () => setShowAdd(true) }}
                  />
                )}
              </QueryState>
            </div>
          </ScrollArea>

          {/* Pinned totals footer */}
          <div
            style={{
              flexShrink: 0,
              padding: "12px 24px 20px",
              borderTop: "1px dashed var(--ink-4)",
              background: "var(--surface-1)",
            }}
          >
            <div style={{ display: "flex", alignItems: "baseline", marginBottom: 5 }}>
              <span style={{ fontSize: 11.5, color: "var(--ink-2)" }}>每月合计</span>
              <span
                style={{
                  fontFamily: "var(--mono)",
                  marginLeft: "auto",
                  fontSize: 19,
                  fontWeight: 700,
                  letterSpacing: "-0.02em",
                }}
              >
                {baseSymbol}
                {fmt(subMonthly)}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "baseline" }}>
              <span style={{ fontSize: 10.5, color: "var(--ink-4)" }}>每年合计</span>
              <span
                style={{
                  fontFamily: "var(--mono)",
                  marginLeft: "auto",
                  fontSize: 12,
                  color: "var(--ink-4)",
                }}
              >
                {baseSymbol}
                {fmt(subYearly)}
              </span>
            </div>
            <div
              style={{
                borderTop: "1px dashed var(--hair)",
                marginTop: 10,
                paddingTop: 8,
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <span style={{ fontSize: 9.5, color: "var(--ink-4)" }}>
                {subs.length} 项订阅 · 自动续费 {subs.filter((s) => s.auto).length}
              </span>
              <span style={{ fontSize: 9.5, color: "var(--ink-4)" }}>
                BUBO · {year}/{mon}
              </span>
            </div>
          </div>
        </div>

        {/* Right: subscription detail (in-place) or calendar */}
        <ScrollArea className="h-full" style={{ flex: 1 }}>
          {selectedId ? (
            <SubscriptionDetailPanel id={selectedId} onBack={() => setSelectedId(null)} />
          ) : (
            <div style={{ padding: "20px 32px 112px" }}>
              {subs.length > 0 && (
                <div className="mb-6 grid grid-cols-1 items-center gap-4 rounded-[12px] border border-[var(--hair-2)] bg-[var(--surface-2)] px-4 py-3.5 lg:grid-cols-[164px_1fr]">
                  <div className="flex flex-col items-center">
                    <CategoryDonut
                      segments={subs.map((sub) => {
                        const baseAmt = toDisplay(sub.amt, sub.cur) ?? 0
                        const monthly = sub.cycle === "年" ? baseAmt / 12 : baseAmt
                        return { id: sub.id, label: sub.name, value: monthly }
                      })}
                      size={144}
                      centerLabel="月均占比"
                      formatValue={(v) => `${baseSymbol}${fmt(v)}`}
                      onSelect={(seg) => setSelectedId(seg.id)}
                      usePaletteColors
                    />
                  </div>
                  <div className="min-w-0 lg:border-l lg:border-[var(--hair-2)] lg:pl-4">
                    <div className="mb-1 text-[11px] font-medium text-[var(--ink-3)]">
                      月均订阅费用对比
                    </div>
                    <HorizontalRankBars
                      items={[...subs]
                        .map((sub) => {
                          const baseAmt = toDisplay(sub.amt, sub.cur) ?? 0
                          const monthly = sub.cycle === "年" ? baseAmt / 12 : baseAmt
                          return {
                            id: sub.id,
                            label: sub.name,
                            value: monthly,
                            sublabel: `${sub.cycle}付 · ${currencySymbol(sub.cur)}${fmt(sub.amt)}`,
                          }
                        })
                        .sort((a, b) => b.value - a.value)}
                      height={136}
                      formatValue={(v) => `${baseSymbol}${fmt(v)}/月`}
                    />
                  </div>
                </div>
              )}
              <div style={{ display: "flex", alignItems: "baseline", marginBottom: 12 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink)" }}>
                  {year} 年 {mon} 月
                </span>
                <span
                  style={{
                    fontSize: 10.5,
                    color: "var(--ink-4)",
                    marginLeft: 10,
                    whiteSpace: "nowrap",
                  }}
                >
                  有底色的日期 = 当天有订阅扣费
                </span>
              </div>
              <div className="sub-cal">
                {["一", "二", "三", "四", "五", "六", "日"].map((w) => (
                  <div className="wd" key={w}>
                    {w}
                  </div>
                ))}
                {cells.map((d, i) => {
                  if (!d) return <div className="cell empty" key={i} />
                  const chgs = byDay[d]
                  const cls = "cell" + (d === today ? " today" : "") + (chgs ? " has" : "")
                  return (
                    <div className={cls} key={i}>
                      <span
                        className="dn"
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          fontWeight: 500,
                          color: "var(--ink-3)",
                        }}
                      >
                        {d}
                        {d === today && (
                          <span style={{ marginLeft: 4, fontSize: 8, fontWeight: 700 }}>今天</span>
                        )}
                      </span>
                      {chgs?.map((s, j) => (
                        <div
                          key={j}
                          style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 3 }}
                        >
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: 2,
                              flexShrink: 0,
                              background: SUBSCRIPTION_CATEGORY_COLORS[s.cat],
                            }}
                          />
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 10.5,
                              fontWeight: 600,
                              color: "var(--ink)",
                              letterSpacing: "-0.02em",
                            }}
                          >
                            <MoneyAmount amount={s.amt} currency={s.cur} base={base} decimals={0} />
                          </span>
                          <span
                            style={{
                              fontSize: 9,
                              color: "var(--ink-4)",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {s.name.split(" ")[0]}
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </ScrollArea>
      </div>

      <AddSubModal
        open={showAdd}
        initial={voiceSubForm}
        onClose={() => {
          const wasVoice = voiceSubForm != null
          setShowAdd(false)
          setVoiceSubForm(undefined)
          continueVoiceQueue("subscription", wasVoice)
        }}
        onSave={handleSave}
      />
    </div>
  )
}
