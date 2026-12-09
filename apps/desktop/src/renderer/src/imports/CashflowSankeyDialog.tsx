/**
 * @purpose Present the selected period as a cashflow journal with a drill-down to records.
 * @role    Read-only modal and interaction state for the date-scoped Sankey.
 * @deps    HeroUI, bubo theme and money formatters, and the Sankey model and chart.
 * @gotcha  Inspecting a category never changes the table filters or opens the ledger for editing.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { Modal } from "@heroui/react"
import type { CashflowEventSummary } from "@bubo/api"
import { currencySymbol } from "@bubo/shared"
import { AppIcon, Button } from "@bubo/ui"
import { formatRangeText } from "@/lib/dateRanges"
import { useAmountsHidden, useMoney } from "@/lib/useMoney"
import { QueryState } from "../components/ui/QueryState"
import { FilterSelectField } from "./filterControls"
import { buildCashflowSankeys } from "./cashflowSankey"
import { layoutCashflowSankey, type FlowNode, type LedgerSankey } from "./cashflowSankeyLayout"
import { CashflowSankeyChart } from "./CashflowSankeyChart"

interface CashflowQuery {
  data?: CashflowEventSummary[]
  isPending: boolean
  isError: boolean
  error: unknown
  refetch: () => unknown
}

const RECORD_PAGE_SIZE = 25

function CashflowRecords({
  node,
  money,
  onClose,
}: {
  node: FlowNode
  money: (cents: number) => string
  onClose: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [limit, setLimit] = useState(RECORD_PAGE_SIZE)
  const records = useMemo(
    () =>
      [...node.records].sort(
        (a, b) =>
          b.event.date.localeCompare(a.event.date) ||
          (b.event.occurredAt ?? b.event.createdAt).localeCompare(
            a.event.occurredAt ?? a.event.createdAt,
          ),
      ),
    [node.records],
  )

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])

  return (
    <section className="cashflow-sankey-records sticky bottom-0 z-10 mt-4 rounded-[var(--radius-lg)] border border-[var(--hair)] bg-[var(--surface-2)]">
      <div className="flex items-start justify-between gap-4 border-b border-[var(--hair-3)] px-4 py-3">
        <div className="min-w-0">
          <h3
            ref={heading}
            tabIndex={-1}
            className="break-words text-base font-semibold text-[var(--ink)]"
          >
            {node.label} · 流水记录
          </h3>
          <p className="mt-1 text-xs text-[var(--ink-3)]">
            {records.length} 笔 · {money(node.cents)}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={onClose}>
          收起明细
        </Button>
      </div>
      <ul className="bubo-scroller max-h-[min(26vh,13rem)] divide-y divide-[var(--hair-3)] overflow-y-auto px-4">
        {records.slice(0, limit).map(({ event, cents }) => (
          <li
            key={event.id}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-3 py-2.5"
          >
            <time dateTime={event.date} className="text-xs tabular-nums text-[var(--ink-3)]">
              {event.date}
            </time>
            <div className="min-w-0">
              <p className="break-words text-[13px] text-[var(--ink)]">
                {event.title || event.counterparty || event.categoryName || "未命名流水"}
              </p>
              {(event.userNote || event.categoryName) && (
                <p className="mt-0.5 break-words text-xs text-[var(--ink-3)]">
                  {[event.categoryName, event.userNote].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
            <span className="whitespace-nowrap font-[family-name:var(--font-mono)] text-xs text-[var(--ink-2)]">
              {node.recordKind === "income" ? "+" : "−"}
              {money(cents)}
            </span>
          </li>
        ))}
      </ul>
      {limit < records.length && (
        <div className="border-t border-[var(--hair-3)] px-4 py-2">
          <Button size="sm" variant="secondary" onClick={() => setLimit(limit + RECORD_PAGE_SIZE)}>
            显示更多流水
          </Button>
        </div>
      )}
    </section>
  )
}

function CashflowJournal({
  model,
  options,
  setCurrency,
  truncated,
}: {
  model: LedgerSankey
  options: { key: string; label: string }[]
  setCurrency: (currency: string) => void
  truncated: boolean
}) {
  const fmt = useMoney()
  const hidden = useAmountsHidden()
  const [allTransactions, setAllTransactions] = useState(false)
  const [selection, setSelection] = useState<{ id: string; restoreFocus: () => void }>()
  const [showRecords, setShowRecords] = useState(false)
  const listButton = useRef<HTMLButtonElement>(null)
  const layout = useMemo(() => layoutCashflowSankey(model), [model])
  const selectedNode = layout.nodes.find((node) => node.id === selection?.id)
  const net = model.income - model.expense
  const symbol = model.currency === "CNY" ? "¥" : currencySymbol(model.currency)
  const money = (cents: number) => `${symbol}${fmt(cents / 100, 2)}`
  const categoryCount = model.sources.length + model.destinations.length
  const recordCount = [...model.sources, ...model.destinations].reduce(
    (count, branch) => count + branch.records.length,
    0,
  )
  const changeView = (showAll: boolean) => {
    if (showAll === allTransactions) return
    setSelection(undefined)
    setShowRecords(false)
    setAllTransactions(showAll)
  }
  const collapseSelection = () => {
    selection?.restoreFocus()
    setSelection(undefined)
    setShowRecords(false)
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3 border-y border-[var(--hair)] bg-[var(--surface-2)] px-4 py-3 sm:px-5">
        <dl className="grid min-w-0 flex-1 grid-cols-3 gap-3 sm:gap-5">
          {[
            { label: "总收入", cents: model.income, color: "var(--ink)" },
            { label: "总支出", cents: model.expense, color: "var(--ink)" },
            {
              label: net < 0 ? "期间缺口" : "期间结余",
              cents: Math.abs(net),
              color: net < 0 ? "var(--red)" : "var(--green)",
            },
          ].map(({ label, cents, color }) => (
            <div key={label} className="min-w-0 border-l border-[var(--hair)] pl-2.5 sm:pl-4">
              <dt className="text-xs text-[var(--ink-3)]">{label}</dt>
              <dd
                className="mt-1 break-words font-[family-name:var(--font-display)] text-[clamp(14px,2.3vw,29px)] font-semibold leading-tight tabular-nums"
                style={{ color }}
              >
                {money(cents)}
              </dd>
            </div>
          ))}
        </dl>
        {options.length > 1 ? (
          <FilterSelectField
            label="币种"
            value={model.currency}
            onChange={setCurrency}
            options={options}
            className="w-24 shrink-0"
          />
        ) : (
          <span className="text-xs tabular-nums text-[var(--ink-3)]">{model.currency}</span>
        )}
      </div>
      {truncated && (
        <p className="mt-3 text-xs text-[var(--ink-3)]">
          已达到流水加载上限，缩短日期范围可查看完整流向。
        </p>
      )}
      <div className="mt-4 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--hair)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hair-3)] bg-[var(--surface-2)] px-4 py-2.5 text-xs text-[var(--ink-3)]">
          <span>
            {recordCount} 笔流水 · {categoryCount} 个收支分类
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            {selectedNode ? (
              <>
                <span aria-live="polite">
                  {selectedNode.label} · {selectedNode.records.length} 笔
                </span>
                <Button
                  ref={listButton}
                  size="xs"
                  variant="secondary"
                  aria-expanded={showRecords}
                  onClick={() => setShowRecords(!showRecords)}
                >
                  {showRecords ? "收起列表" : "流水列表"}
                </Button>
                {!allTransactions && (
                  <Button size="xs" variant="secondary" onClick={collapseSelection}>
                    收起逐笔
                  </Button>
                )}
              </>
            ) : (
              <span>{allTransactions ? "可选择分类查看列表" : "选择分类，展开逐笔流向"}</span>
            )}
            <div className="flex gap-1" role="group" aria-label="资金流向展示方式">
              <Button
                size="xs"
                variant={allTransactions ? "ghost" : "accent"}
                aria-pressed={!allTransactions}
                onClick={() => changeView(false)}
              >
                大分类
              </Button>
              <Button
                size="xs"
                variant={allTransactions ? "accent" : "ghost"}
                aria-pressed={allTransactions}
                onClick={() => changeView(true)}
              >
                全部细项
              </Button>
            </div>
          </div>
        </div>
        <CashflowSankeyChart
          model={model}
          layout={layout}
          selectedId={selectedNode?.id}
          allTransactions={allTransactions}
          maskAmounts={hidden}
          money={money}
          onSelect={(node, restoreFocus) => {
            if (selection?.id === node.id) {
              collapseSelection()
              return
            }
            setSelection({ id: node.id, restoreFocus })
            setShowRecords(false)
          }}
        />
      </div>
      {showRecords && selectedNode && (
        <CashflowRecords
          key={selectedNode.id}
          node={selectedNode}
          money={money}
          onClose={() => {
            setShowRecords(false)
            listButton.current?.focus()
          }}
        />
      )}
    </>
  )
}

function SankeyContent({
  events,
  listLimit,
}: {
  events: CashflowEventSummary[]
  listLimit: number
}) {
  const models = useMemo(() => buildCashflowSankeys(events), [events])
  const [currency, setCurrency] = useState<string | null>(null)
  const model = models.find((entry) => entry.currency === currency) ?? models[0]

  if (!model) {
    return (
      <p className="py-14 text-center text-sm text-[var(--ink-3)]">所选时间范围内暂无收支流水</p>
    )
  }
  return (
    <CashflowJournal
      key={model.currency}
      model={model}
      options={models.map(({ currency }) => ({ key: currency, label: currency }))}
      setCurrency={setCurrency}
      truncated={events.length >= listLimit}
    />
  )
}

export function CashflowSankeyDialog({
  open,
  onOpenChange,
  dateFrom,
  dateTo,
  query,
  listLimit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  dateFrom: string
  dateTo: string
  query: CashflowQuery
  listLimit: number
}) {
  return (
    <Modal.Backdrop isOpen={open} onOpenChange={onOpenChange}>
      <Modal.Container scroll="inside">
        <Modal.Dialog className="max-h-[calc(100dvh-64px)] max-w-[1180px]">
          <Modal.CloseTrigger />
          <Modal.Header>
            <div className="flex items-center gap-2 text-[var(--accent)]">
              <AppIcon name="cashflow" size={19} />
              <Modal.Heading className="text-lg font-semibold text-[var(--ink)]">
                资金流向
              </Modal.Heading>
            </div>
            <p className="text-xs text-[var(--ink-3)]">
              {formatRangeText({ from: dateFrom, to: dateTo })}
            </p>
          </Modal.Header>
          <Modal.Body className="bubo-scroller min-h-0 overflow-y-auto">
            <QueryState query={query}>
              {open && query.data && (
                <SankeyContent
                  key={`${dateFrom}/${dateTo}`}
                  events={query.data}
                  listLimit={listLimit}
                />
              )}
            </QueryState>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}
