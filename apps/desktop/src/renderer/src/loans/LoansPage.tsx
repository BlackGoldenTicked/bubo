/**
 * @purpose Render and calculate the loans overview page workflow.
 * @role    Renderer feature surface for future loan obligations.
 * @deps    React, tRPC loan queries, schedule helpers, and UI primitives.
 * @gotcha  Loan progress is date-derived and must not create cashflow or asset changes.
 */

import { useEffect, useMemo, useState } from "react"
import { Button, Input, Modal } from "@heroui/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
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
import { addDays, localDateKey } from "@/lib/dates"
import { useMoney } from "@/lib/useMoney"
import { LoanScheduleBar } from "./LoanScheduleBar"
import { buildLoanSchedule } from "./loanSchedule"
import { ProgressRings } from "../components/charts/ProgressRings"
import { HorizontalRankBars } from "../components/charts/HorizontalRankBars"
import { FormField } from "../components/ui/FormField"
import { DateInput } from "../components/ui/DateInput"
import { CurrencySelect } from "../components/ui/CurrencySelect"
import { useCurrentRates } from "@/lib/useCurrentRates"
import { currencySymbol } from "@bubo/shared"

type LoanForm = {
  name: string
  bank: string
  principal: string
  monthly: string
  rate: string
  termTotal: string
  startDate: string
  cur: string
}
const EMPTY_FORM: LoanForm = {
  name: "",
  bank: "",
  principal: "",
  monthly: "",
  rate: "4.5",
  termTotal: "120",
  startDate: localDateKey(),
  cur: "CNY",
}

function AddLoanModal({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean
  /** Voice intents prefill the same fields the user would type. */
  initial?: LoanForm
  onClose: () => void
  onSave: (form: LoanForm) => void
}) {
  const {
    control,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
  } = useForm<LoanForm>({ defaultValues: initial ?? EMPTY_FORM })

  useEffect(() => {
    if (open) reset(initial ?? EMPTY_FORM)
  }, [initial, open, reset])

  function handleClose() {
    reset(EMPTY_FORM)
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
        <Modal.Dialog style={{ maxWidth: 440 }}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>添加贷款</Modal.Heading>
            <p style={{ fontSize: 12, color: "var(--ink-4)", marginTop: 2 }}>
              房贷、车贷或其他分期
            </p>
          </Modal.Header>
          <Modal.Body>
            <form
              id="loan-form"
              onSubmit={(event) => {
                event.preventDefault()
                void handleSubmit((values) => {
                  onSave(values)
                  handleClose()
                })()
              }}
              style={{ display: "flex", flexDirection: "column", gap: 16 }}
            >
              <FormField label="贷款名称" required error={errors.name?.message}>
                <Input
                  variant="secondary"
                  placeholder="例如：建行房贷"
                  {...register("name", {
                    validate: (value) => value.trim().length > 0 || "请输入贷款名称",
                  })}
                />
              </FormField>
              <FormField label="贷款机构">
                <Input variant="secondary" placeholder="例如：中国建设银行" {...register("bank")} />
              </FormField>
              <FormField label="贷款本金" error={errors.principal?.message}>
                <Input
                  variant="secondary"
                  type="number"
                  min="0"
                  step="1000"
                  placeholder="0"
                  {...register("principal", {
                    validate: (value) => value === "" || Number(value) >= 0 || "本金不能为负数",
                  })}
                />
              </FormField>
              <FormField label="币种">
                <Controller
                  control={control}
                  name="cur"
                  render={({ field }) => (
                    <CurrencySelect value={field.value} onChange={field.onChange} />
                  )}
                />
              </FormField>
              <FormField label="月供金额" required error={errors.monthly?.message}>
                <Input
                  variant="secondary"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  {...register("monthly", {
                    validate: (value) =>
                      (value.trim().length > 0 && Number(value) > 0) || "请输入大于 0 的月供",
                  })}
                />
              </FormField>
              <FormField label="年利率 (%)" error={errors.rate?.message}>
                <Input
                  variant="secondary"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="4.5"
                  {...register("rate", {
                    validate: (value) => value === "" || Number(value) >= 0 || "利率不能为负数",
                  })}
                />
              </FormField>
              <FormField label="总期数 (月)" error={errors.termTotal?.message}>
                <Input
                  variant="secondary"
                  type="number"
                  min="1"
                  step="1"
                  placeholder="120"
                  {...register("termTotal", {
                    validate: (value) => Number(value) >= 1 || "总期数至少为 1",
                  })}
                />
              </FormField>
              <FormField label="起始日期" required error={errors.startDate?.message}>
                <Controller
                  control={control}
                  name="startDate"
                  rules={{ required: "请选择起始日期" }}
                  render={({ field }) => (
                    <DateInput value={field.value} onChange={field.onChange} />
                  )}
                />
              </FormField>
            </form>
          </Modal.Body>
          <Modal.Footer>
            <Button
              variant="primary"
              isDisabled={isSubmitting}
              onPress={() =>
                void handleSubmit((values) => {
                  onSave(values)
                  handleClose()
                })()
              }
            >
              {isSubmitting ? "保存中…" : "保存"}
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

export function LoansPage() {
  const fmt = useMoney()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const bulk = useBulkSelection()
  const navigate = useNavigate()
  const [showAdd, setShowAdd] = useState(false)
  const [voiceLoanForm, setVoiceLoanForm] = useState<LoanForm | undefined>(undefined)

  useVoiceIntent("loan", (intent) => {
    setVoiceLoanForm({
      name: intent.name,
      bank: intent.lender ?? "",
      principal: intent.principalAmount,
      monthly: intent.paymentAmount,
      rate: intent.annualRatePercent,
      termTotal: intent.termMonths != null ? String(intent.termMonths) : "",
      startDate: intent.startDate,
      cur: intent.currency,
    })
    setShowAdd(true)
  })
  const today = localDateKey()
  const futureThrough = localDateKey(addDays(new Date(), 60))
  const loansQuery = useQuery(trpc.loans.list.queryOptions({ status: "active" }))
  // Fetch the full occurrence history + forecast so the schedule bar can render every period.
  const loanOccurrencesQuery = useQuery(
    trpc.loans.occurrences.queryOptions({ dateFrom: "1900-01-01", dateTo: "2999-12-31" }),
  )
  const assetSnapshotsQuery = useQuery(trpc.assets.snapshots.queryOptions({ latestOnly: true }))
  const futurePressureQuery = useQuery(
    trpc.loans.futurePressure.queryOptions({ dateFrom: today, dateTo: futureThrough }),
  )
  usePagePerf("loans", [
    { name: "loans.list", query: loansQuery },
    { name: "loans.occurrences", query: loanOccurrencesQuery },
    { name: "assets.snapshots.latest", query: assetSnapshotsQuery },
    { name: "loans.futurePressure", query: futurePressureQuery },
  ])
  const generateOccurrences = useMutation(trpc.loans.generateOccurrences.mutationOptions())
  const archiveLoan = useMutation(trpc.loans.archive.mutationOptions())
  const createLoan = useMutation(
    trpc.loans.create.mutationOptions({
      onSuccess: async (loan) => {
        await generateOccurrences.mutateAsync({ id: loan.id, throughDate: futureThrough })
        await queryClient.invalidateQueries(trpc.loans.list.queryFilter())
        await queryClient.invalidateQueries(trpc.loans.occurrences.queryFilter())
        await queryClient.invalidateQueries(trpc.loans.futurePressure.queryFilter())
        await queryClient.invalidateQueries(trpc.reference.currentRates.queryFilter())
      },
    }),
  )

  const { toDisplay, baseSymbol } = useCurrentRates()
  const occurrencesByLoan = useMemo(() => {
    const map = new Map<string, NonNullable<typeof loanOccurrencesQuery.data>>()
    for (const occurrence of loanOccurrencesQuery.data ?? []) {
      const key = String(occurrence.loanId)
      map.set(key, [...(map.get(key) ?? []), occurrence])
    }
    return map
  }, [loanOccurrencesQuery.data])
  const loans = useMemo(
    () =>
      (loansQuery.data ?? []).map((loan) => {
        const occurrences = occurrencesByLoan.get(String(loan.id)) ?? []
        const schedule = buildLoanSchedule(loan, occurrences)
        return {
          id: String(loan.id),
          name: loan.name,
          bank: loan.lender ?? "贷款机构",
          cur: loan.currency,
          remain: schedule.remain,
          total: schedule.total,
          monthly: schedule.monthly,
          rate: schedule.rate,
          termLeft: Math.max(schedule.termTotal - schedule.paid, 0),
          termTotal: schedule.termTotal,
          paid: schedule.paid,
          sched: schedule.sched,
        }
      }),
    [loansQuery.data, occurrencesByLoan],
  )
  const card = useMemo(() => {
    const snapshot = (assetSnapshotsQuery.data ?? []).find(
      (asset) => asset.assetType === "liability" && /信用卡|card/i.test(asset.accountName),
    )
    if (!snapshot) return null
    return {
      name: snapshot.accountName,
      bank: snapshot.note ?? "资产快照",
      label: "最新快照",
      cur: snapshot.valueCurrency,
      remain: Math.abs(Number(snapshot.valueNumber || 0)),
    }
  }, [assetSnapshotsQuery.data])
  // Loans and the card liability may sit in different currencies; convert each to the
  // base currency before summing. Buckets without a rate contribute 0 (see useCurrentRates).
  const totalLiab =
    loans.reduce((sum, loan) => sum + (toDisplay(loan.remain, loan.cur) ?? 0), 0) +
    (card ? (toDisplay(card.remain, card.cur) ?? 0) : 0)
  const totalMonthly = loans.reduce(
    (sum, loan) => sum + (toDisplay(loan.monthly, loan.cur) ?? 0),
    0,
  )
  const monthlyFixed = Number(futurePressureQuery.data?.total ?? 0) || totalMonthly
  const fixedPct = monthlyFixed > 0 ? Math.round((totalMonthly / monthlyFixed) * 100) : 0
  /** Only rows on screen count as selected; stale ids from a previous list never act. */
  const selectedLoanIds = loans.filter((loan) => bulk.isSelected(loan.id)).map((loan) => loan.id)

  function handleSave(form: LoanForm) {
    const principal = Math.abs(Number(form.principal) || 0)
    const monthly = Math.abs(Number(form.monthly) || 0)
    createLoan.mutate({
      name: form.name.trim(),
      lender: form.bank.trim() || null,
      principalAmount: principal.toFixed(2),
      currentPrincipalEstimate: principal.toFixed(2),
      annualRateBps: Math.round((Number(form.rate) || 0) * 100),
      paymentAmount: monthly.toFixed(2),
      paymentDay: Number(form.startDate.slice(8, 10)),
      startDate: form.startDate,
      termMonths: Math.max(Number(form.termTotal) || 1, 1),
      currency: form.cur,
    })
    setShowAdd(false)
    setVoiceLoanForm(undefined)
  }

  async function refreshLoanViews() {
    await queryClient.invalidateQueries(trpc.loans.list.queryFilter())
    await queryClient.invalidateQueries(trpc.loans.occurrences.queryFilter())
    await queryClient.invalidateQueries(trpc.loans.futurePressure.queryFilter())
    await queryClient.invalidateQueries(trpc.reference.currentRates.queryFilter())
  }

  async function closeLoan(id: string) {
    await archiveLoan.mutateAsync({ id })
    await refreshLoanViews()
  }

  function confirmCloseLoan(loan: { id: string; name: string }) {
    confirm({
      title: "标记结清",
      description: `「${loan.name}」会被标记为已结清，未到期的分期预测将从未来支出中移除。`,
      confirmText: "标记结清",
      danger: true,
      onConfirm: () => closeLoan(loan.id),
    })
  }

  function confirmCloseSelected(ids: string[]) {
    if (ids.length === 0) return
    confirm({
      title: `标记结清 ${ids.length} 笔贷款`,
      description: "这些贷款会被标记为已结清，未到期的分期预测将从未来支出中移除。",
      confirmText: "标记结清",
      loadingText: "处理中…",
      danger: true,
      onConfirm: async () => {
        let failed = 0
        for (const id of ids) {
          try {
            await archiveLoan.mutateAsync({ id })
          } catch {
            failed += 1
          }
        }
        bulk.exit()
        await refreshLoanViews()
        if (failed > 0) throw new Error(`${failed} 笔贷款处理失败`)
      },
    })
  }

  const pathname = useRouterState({ select: (s) => s.location.pathname })
  if (pathname !== "/loans") return <Outlet />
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
        <div style={{ display: "flex", alignItems: "flex-start", gap: 44 }}>
          <div>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>欠款总额</div>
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
              {fmt(totalLiab)}
            </div>
          </div>
          <div style={{ paddingTop: 6 }}>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>每月还款</div>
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
              {fmt(totalMonthly)}
            </div>
          </div>
          <div style={{ paddingTop: 6 }}>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>占每月固定支出</div>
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
              {fixedPct}%
            </div>
          </div>
          <div
            style={{
              marginLeft: "auto",
              paddingTop: 8,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            {!bulk.active && (
              <BulkManageButton onPress={bulk.enter} className="h-[30px] px-2.5 text-[11px]" />
            )}
            <Button size="sm" variant="primary" onPress={() => setShowAdd(true)}>
              ＋ 添加贷款
            </Button>
          </div>
        </div>
      </div>

      {/* Scrollable content */}
      <ScrollArea className="h-full" style={{ flex: 1, minHeight: 0 }}>
        <div
          style={{ padding: "22px 32px 112px", display: "flex", flexDirection: "column", gap: 26 }}
        >
          {bulk.active && (
            <BulkActionBar
              count={selectedLoanIds.length}
              total={loans.length}
              allSelected={loans.length > 0 && selectedLoanIds.length === loans.length}
              onSelectAll={(next) =>
                bulk.selectAll(
                  loans.map((loan) => loan.id),
                  next,
                )
              }
              onDelete={() => confirmCloseSelected(selectedLoanIds)}
              onExit={bulk.exit}
              deleteLabel="标记结清"
              noun="笔"
              style={{ paddingTop: 0, paddingBottom: 0, marginBottom: -18 }}
            />
          )}
          <QueryState query={loansQuery} skeletonRows={5}>
            {loans.length > 0 && (
              <div className="grid grid-cols-1 gap-5 rounded-[12px] border border-[var(--hair-2)] bg-[var(--surface-2)] px-5 py-4 md:grid-cols-2">
                <div className="min-w-0">
                  <div className="mb-2 text-[11px] font-medium text-[var(--ink-3)]">
                    还款进度环 · 按期数
                  </div>
                  <ProgressRings
                    items={loans.map((loan) => ({
                      id: String(loan.id),
                      label: loan.name,
                      value: loan.paid,
                      maxValue: loan.termTotal,
                    }))}
                    size={136}
                    defaultLabel="平均已还"
                    formatSummary={(item) =>
                      `${Math.round(item.value)}/${Math.round(item.maxValue)}期`
                    }
                  />
                </div>
                <div className="min-w-0 md:border-l md:border-[var(--hair-2)] md:pl-5">
                  <div className="mb-1 text-[11px] font-medium text-[var(--ink-3)]">
                    剩余本金对比
                  </div>
                  <HorizontalRankBars
                    items={loans.map((loan) => ({
                      id: String(loan.id),
                      label: loan.name,
                      value: toDisplay(loan.remain, loan.cur) ?? loan.remain,
                      sublabel: `月供 ${currencySymbol(loan.cur)}${fmt(loan.monthly)}`,
                    }))}
                    height={140}
                    formatValue={(v) => `${baseSymbol}${fmt(v)}`}
                  />
                </div>
              </div>
            )}
            {loans.map((l) => {
              const pct = (l.paid / l.termTotal) * 100
              const yrsLeft = (l.termLeft / 12).toFixed(1)
              const paidAmt = l.total - l.remain

              return (
                <div key={l.id} className="group">
                  {/* Title row */}
                  <div style={{ display: "flex", alignItems: "baseline", marginBottom: 12 }}>
                    {bulk.active && (
                      <RowSelectCheckbox
                        checked={bulk.isSelected(l.id)}
                        onChange={() => bulk.toggle(l.id)}
                        label={`选择 ${l.name}`}
                        style={{ alignSelf: "center", marginRight: 6 }}
                      />
                    )}
                    <button
                      onClick={() => {
                        if (bulk.active) bulk.toggle(l.id)
                        else navigate({ to: "/loans/$id", params: { id: String(l.id) } })
                      }}
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: "var(--ink)",
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        padding: 0,
                        textDecoration: "underline",
                        textDecorationColor: "var(--hair)",
                        textUnderlineOffset: 3,
                      }}
                    >
                      {l.name}
                    </button>
                    <span style={{ fontSize: 11, color: "var(--ink-4)", marginLeft: 8 }}>
                      {l.bank} · {l.rate}% · 月供 {currencySymbol(l.cur)}
                      {fmt(l.monthly)} · 每条 1 期
                    </span>
                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 18,
                        fontWeight: 600,
                        marginLeft: "auto",
                        letterSpacing: "-0.02em",
                      }}
                    >
                      {currencySymbol(l.cur)}
                      {fmt(l.remain)}
                    </span>
                    {!bulk.active && (
                      <RowDeleteButton
                        label="标记结清"
                        onPress={() => confirmCloseLoan(l)}
                        style={{ alignSelf: "center", marginLeft: 6 }}
                      />
                    )}
                  </div>

                  {/* Bars + pct */}
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <LoanScheduleBar
                      sched={l.sched}
                      paid={l.paid}
                      termTotal={l.termTotal}
                      monthly={l.monthly}
                      symbol={currencySymbol(l.cur)}
                    />

                    {/* Pct label */}
                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 13,
                        fontWeight: 600,
                        color: "var(--accent)",
                        flexShrink: 0,
                        whiteSpace: "nowrap",
                      }}
                    >
                      已还 {pct.toFixed(0)}%
                    </span>
                  </div>

                  {/* Legend row */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      marginTop: 12,
                      gap: 18,
                      fontSize: 11,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 2,
                          background: "var(--accent)",
                          flexShrink: 0,
                          display: "inline-block",
                        }}
                      />
                      <span style={{ color: "var(--ink-4)" }}>已还 {l.paid} 期 · 偿本金</span>
                      <b style={{ fontFamily: "var(--mono)", fontWeight: 600 }}>
                        {currencySymbol(l.cur)}
                        {fmt(paidAmt)}
                      </b>
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 2,
                          background: "var(--surface-3)",
                          boxShadow: "inset 0 0 0 1px var(--hair)",
                          flexShrink: 0,
                          display: "inline-block",
                        }}
                      />
                      <span style={{ color: "var(--ink-4)" }}>剩 {l.termLeft} 期 · 余本金</span>
                      <b style={{ fontFamily: "var(--mono)", fontWeight: 600 }}>
                        {currencySymbol(l.cur)}
                        {fmt(l.remain)}
                      </b>
                    </span>
                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        color: "var(--ink-4)",
                        marginLeft: "auto",
                        whiteSpace: "nowrap",
                      }}
                    >
                      已还 {pct.toFixed(0)}% · 约 {yrsLeft} 年还清
                    </span>
                  </div>
                </div>
              )
            })}

            {/* Credit card row */}
            {loans.length === 0 && (
              <EmptyState
                icon="loans"
                title="暂无贷款计划"
                hint="添加贷款后，这里会显示未来还款节奏；资产负债仍以资产快照为准"
                action={{ label: "＋ 添加贷款", onClick: () => setShowAdd(true) }}
              />
            )}

            {card && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "14px 0",
                  borderTop: "1px solid var(--hair-2)",
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>
                  {card.name}
                </span>
                <span style={{ fontSize: 11, color: "var(--ink-4)" }}>
                  {card.bank} · {card.label}
                </span>
                <span
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: 16,
                    fontWeight: 600,
                    marginLeft: "auto",
                    letterSpacing: "-0.02em",
                  }}
                >
                  {currencySymbol(card.cur)}
                  {fmt(card.remain)}
                </span>
              </div>
            )}
          </QueryState>
        </div>
      </ScrollArea>

      <AddLoanModal
        open={showAdd}
        initial={voiceLoanForm}
        onClose={() => {
          const wasVoice = voiceLoanForm != null
          setShowAdd(false)
          setVoiceLoanForm(undefined)
          continueVoiceQueue("loan", wasVoice)
        }}
        onSave={handleSave}
      />
    </div>
  )
}
