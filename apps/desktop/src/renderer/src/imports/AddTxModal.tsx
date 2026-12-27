/**
 * @purpose Render and manage imported cashflow add tx modal workflow.
 * @role    Renderer feature surface for statement lines and cashflow details.
 * @deps    React, tRPC import/cashflow queries, and table/detail UI.
 * @gotcha  Imports describe past cashflow and must not update asset balances automatically.
 *          Voice captures arrive as a prefilled `initial` form from the page-level handoff;
 *          saving still goes through the page's manual cashflow mutation.
 */

import { useEffect, useMemo, useState } from "react"
import { Button, Input, Label, Modal } from "@heroui/react"
import { Controller, useForm } from "react-hook-form"
import type { CategorySummary } from "@bubo/api"
import { ParticleDissolve } from "../components/layout/ParticleDissolve"
import { todayKey } from "@/lib/dates"
import { FormField } from "../components/ui/FormField"
import { DateInput } from "../components/ui/DateInput"

export interface TxForm {
  flowKind: "expense" | "income"
  amount: string
  counterparty: string
  categoryId: CategorySummary["id"] | null
  source: string
  date: string
  note: string
}

export function emptyTxForm(): TxForm {
  return {
    flowKind: "expense",
    amount: "",
    counterparty: "",
    categoryId: null,
    source: "现金",
    date: todayKey(),
    note: "",
  }
}

interface Props {
  open: boolean
  categories: CategorySummary[]
  /** Voice capture fills this form through the page-level intent handoff. */
  initial?: TxForm
  title?: string
  subtitle?: string
  onClose: () => void
  /** Returning a promise lets the dialog celebrate the save before it closes. */
  onSave: (form: TxForm) => void | Promise<void>
}

function TypeButton({
  active,
  onPress,
  children,
}: {
  active: boolean
  onPress: () => void
  children: string
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      style={{
        padding: "5px 18px",
        borderRadius: 7,
        fontSize: 13,
        fontWeight: 500,
        cursor: "pointer",
        border: active ? "none" : "1px solid var(--hair-2)",
        background: active ? "var(--accent)" : "var(--surface-1)",
        color: active ? "var(--accent-foreground)" : "var(--ink-3)",
        transition: "all 0.15s",
      }}
    >
      {children}
    </button>
  )
}

function CatChip({
  category,
  active,
  onPress,
}: {
  category: CategorySummary
  active: boolean
  onPress: () => void
}) {
  const color = category.color ?? "var(--c-other)"
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onPress={onPress}
      className="h-[28px] min-w-0 px-3 text-[12px]"
      style={{
        gap: 5,
        borderRadius: 6,
        borderColor: active ? color : "var(--hair-2)",
        background: active ? `${color}1f` : "var(--surface-1)",
        color: active ? color : "var(--ink-3)",
        fontWeight: active ? 650 : 500,
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: 2,
          background: color,
          flexShrink: 0,
        }}
      />
      {category.name}
    </Button>
  )
}

export function AddTxModal({
  open,
  categories,
  initial,
  title = "记一笔",
  subtitle = "用于现金等未绑卡的支出",
  onClose,
  onSave,
}: Props) {
  const {
    control,
    formState: { errors, isSubmitting },
    getValues,
    handleSubmit,
    register,
    reset,
    setValue,
    watch,
  } = useForm<TxForm>({ defaultValues: initial ?? emptyTxForm() })
  const form = watch()
  const [celebrating, setCelebrating] = useState(false)

  const selectedCategory = useMemo(
    () => categories.find((category) => String(category.id) === String(form.categoryId)),
    [categories, form.categoryId],
  )
  const categoryOptions = useMemo(() => {
    const active = categories.filter((category) => !category.archived)
    const preferred = active.filter(
      (category) => category.categoryKind === form.flowKind || category.kind === form.flowKind,
    )
    const options = preferred.length > 0 ? preferred : active
    if (
      selectedCategory &&
      !options.some((category) => String(category.id) === String(selectedCategory.id))
    ) {
      return [selectedCategory, ...options]
    }
    return options
  }, [categories, form.flowKind, selectedCategory])

  useEffect(() => {
    if (!open) return
    reset(initial ?? emptyTxForm())
  }, [initial, open, reset])

  // A fresh open must not inherit the previous run's dissolve state; keep it independent of
  // `initial` so a parent re-render during celebration cannot abort the dissolve before `onClose`.
  useEffect(() => {
    if (open) setCelebrating(false)
  }, [open])

  useEffect(() => {
    if (!open) return
    // Read the live form value, not this render's `watch()` snapshot: the effect above
    // resets the form to `initial` in the same commit, so a stale `null` here would
    // overwrite a voice-prefilled category with the first chip ("三餐").
    if (getValues("categoryId") != null) return
    // The category query may still be in flight right after a voice handoff navigates
    // here; this effect re-runs when the options arrive, so never clear a prefilled id.
    const fallback = categoryOptions[0]?.id
    if (fallback != null) setValue("categoryId", fallback)
  }, [categoryOptions, getValues, open, setValue])

  function setFlowKind(flowKind: TxForm["flowKind"]) {
    if (form.flowKind === flowKind) return
    setValue("flowKind", flowKind)
    setValue("categoryId", null)
  }

  function handleClose() {
    reset(emptyTxForm())
    onClose()
  }

  /**
   * Save, then dissolve the dialog and only afterwards close it. The panel owns the feedback:
   * closing first would have animated the whole window instead, which reads as a page
   * transition rather than a receipt.
   */
  async function submit(values: TxForm) {
    if (celebrating) return
    try {
      await onSave(values)
    } catch {
      // The global mutation handler already toasted the failure; stay open to retry.
      return
    }
    setCelebrating(true)
  }

  return (
    <Modal.Backdrop
      isOpen={open}
      onOpenChange={(v) => {
        if (!v && !celebrating) handleClose()
      }}
    >
      <Modal.Container>
        <Modal.Dialog style={{ maxWidth: 400, position: "relative" }}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
            <p style={{ fontSize: 12, color: "var(--ink-4)", marginTop: 2 }}>{subtitle}</p>
          </Modal.Header>

          <Modal.Body>
            <form
              id="tx-form"
              onSubmit={(event) => {
                event.preventDefault()
                void handleSubmit((values) => submit(values))()
              }}
              style={{ display: "flex", flexDirection: "column", gap: 16 }}
            >
              {/* 类型 */}
              <div>
                <Label
                  style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 8, display: "block" }}
                >
                  类型
                </Label>
                <div style={{ display: "flex", gap: 8 }}>
                  <TypeButton
                    active={form.flowKind === "expense"}
                    onPress={() => setFlowKind("expense")}
                  >
                    支出
                  </TypeButton>
                  <TypeButton
                    active={form.flowKind === "income"}
                    onPress={() => setFlowKind("income")}
                  >
                    收入
                  </TypeButton>
                </div>
              </div>

              {/* 金额 */}
              <div>
                <Label
                  style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 8, display: "block" }}
                >
                  金额
                </Label>
                <label
                  className="flex cursor-text items-center gap-1.5 rounded-[10px] border bg-[var(--surface-1)] px-4 py-3 transition-colors focus-within:ring-2"
                  style={{
                    borderColor: errors.amount ? "var(--red)" : "var(--hair)",
                    // Subtle semantic focus ring matching expense/income color.
                    ["--tw-ring-color" as string]:
                      form.flowKind === "expense"
                        ? "color-mix(in oklab, var(--red) 18%, transparent)"
                        : "color-mix(in oklab, var(--accent) 18%, transparent)",
                  }}
                >
                  <span
                    className="select-none font-['IBM_Plex_Mono'] text-[26px] font-bold tracking-[-0.02em]"
                    style={{
                      color: form.flowKind === "expense" ? "var(--red)" : "var(--accent)",
                    }}
                  >
                    {form.flowKind === "expense" ? "-¥" : "+¥"}
                  </span>
                  <Controller
                    control={control}
                    name="amount"
                    rules={{
                      validate: (value) =>
                        (value.trim().length > 0 && Number(value) > 0) || "请输入大于 0 的金额",
                    }}
                    render={({ field }) => (
                      <input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0.00"
                        aria-label="金额"
                        aria-invalid={Boolean(errors.amount)}
                        value={field.value}
                        onBlur={field.onBlur}
                        ref={field.ref}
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
                          field.onChange(cleaned)
                        }}
                        className="min-w-0 flex-1 border-none bg-transparent font-['IBM_Plex_Mono'] text-[26px] font-bold tracking-[-0.02em] outline-none placeholder:opacity-35"
                        style={{
                          color: form.flowKind === "expense" ? "var(--red)" : "var(--accent)",
                        }}
                      />
                    )}
                  />
                </label>
                {errors.amount?.message && (
                  <div style={{ marginTop: 5, fontSize: 11, lineHeight: 1.4, color: "var(--red)" }}>
                    {errors.amount.message}
                  </div>
                )}
              </div>

              {/* 项目 */}
              <FormField label="项目" required error={errors.counterparty?.message}>
                <Input
                  variant="primary"
                  className="border border-[var(--hair-2)] bg-[var(--surface-1)]"
                  placeholder="例如：菜市场/现金红包"
                  aria-invalid={Boolean(errors.counterparty)}
                  {...register("counterparty", {
                    validate: (value) => value.trim().length > 0 || "请输入项目",
                  })}
                />
              </FormField>

              {/* 类别 */}
              <div>
                <Label
                  style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 8, display: "block" }}
                >
                  类别
                </Label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {categoryOptions.map((category) => (
                    <CatChip
                      key={category.id}
                      category={category}
                      active={String(form.categoryId) === String(category.id)}
                      onPress={() => setValue("categoryId", category.id)}
                    />
                  ))}
                  {categoryOptions.length === 0 && (
                    <span style={{ fontSize: 12, color: "var(--ink-4)" }}>暂无分类</span>
                  )}
                </div>
              </div>

              {/* 来源 + 日期 */}
              <div style={{ display: "flex", gap: 12 }}>
                <FormField label="来源" className="flex-1">
                  <Input
                    variant="primary"
                    className="border border-[var(--hair-2)] bg-[var(--surface-1)]"
                    placeholder="例如：现金"
                    {...register("source")}
                  />
                </FormField>
                <FormField label="日期" required error={errors.date?.message} className="flex-1">
                  <Controller
                    control={control}
                    name="date"
                    rules={{ required: "请选择日期" }}
                    render={({ field }) => (
                      <DateInput value={field.value} onChange={field.onChange} />
                    )}
                  />
                </FormField>
              </div>
              <FormField label="备注">
                <Input
                  variant="primary"
                  className="border border-[var(--hair-2)] bg-[var(--surface-1)]"
                  placeholder="可选"
                  {...register("note")}
                />
              </FormField>
            </form>
          </Modal.Body>

          <Modal.Footer>
            <Button
              variant="primary"
              isDisabled={isSubmitting || celebrating}
              onPress={() => void handleSubmit((values) => submit(values))()}
            >
              {celebrating ? "已保存" : isSubmitting ? "保存中…" : "保存"}
            </Button>
            <Button variant="outline" slot="close">
              取消
            </Button>
          </Modal.Footer>
          {celebrating && <ParticleDissolve onDone={handleClose} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}
