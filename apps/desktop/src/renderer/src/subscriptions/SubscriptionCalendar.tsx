/**
 * @purpose Render a compact, interactive subscription billing calendar with month navigation and agenda inspector.
 * @role    Replaces the oversized square-cell calendar in SubscriptionsPage so small windows show the full month cleanly.
 * @deps    React, monthCells/localDateKey, chartSeriesColor, MoneyAmount, and @bubo/shared currency helpers.
 * @gotcha  All charges shown are ephemeral read-time projections (both past and future months);
 *          they never write cashflow entries or mutate subscription plans.
 */

import { useMemo, useState } from "react"
import { AppIcon } from "@bubo/ui"
import { currencySymbol } from "@bubo/shared"
import { localDateKey, monthCells } from "@/lib/dates"
import { chartSeriesColor } from "@/lib/chartTheme"
import { useMoney } from "@/lib/useMoney"
import { MoneyAmount } from "../components/ui/MoneyAmount"

export interface CalendarSubscriptionPlan {
  id: string | number
  name: string
  amount: string | number
  currency: string
  billingCycle: string
  intervalCount?: number | null
  nextChargeDate: string
  autoRenew: boolean
  status?: string | null
}

interface ProjectedDayCharge {
  occurrenceKey: string
  subscriptionId: string
  name: string
  amount: number
  currency: string
  billingCycle: "monthly" | "yearly" | "weekly"
  autoRenew: boolean
  dueDate: string
  day: number
  color: string
  isPast: boolean
  isToday: boolean
}

interface Props {
  plans: readonly CalendarSubscriptionPlan[]
  baseCurrency: string
  toDisplay: (amount: number, currency: string) => number | null
  onSelectSubscription: (subscriptionId: string) => void
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"] as const
const MAX_STEPS = 240

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

function parseYmd(dateStr: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.slice(0, 10))
  if (!match) return null
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
}

function formatYmd(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m, 0).getDate()
}

function addMonthsClamped(
  anchor: { y: number; m: number; d: number },
  deltaMonths: number,
): string {
  const zeroBased = anchor.y * 12 + (anchor.m - 1) + deltaMonths
  const y = Math.floor(zeroBased / 12)
  const m = (((zeroBased % 12) + 12) % 12) + 1
  const d = Math.min(anchor.d, daysInMonth(y, m))
  return formatYmd(y, m, d)
}

function addDaysUtc(anchor: { y: number; m: number; d: number }, deltaDays: number): string {
  const dt = new Date(Date.UTC(anchor.y, anchor.m - 1, anchor.d + deltaDays))
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

function stepDate(
  anchor: { y: number; m: number; d: number },
  cycle: "monthly" | "yearly" | "weekly",
  interval: number,
  index: number,
): string {
  const step = interval * index
  if (cycle === "weekly") return addDaysUtc(anchor, step * 7)
  if (cycle === "yearly") return addMonthsClamped(anchor, step * 12)
  return addMonthsClamped(anchor, step)
}

function normalizeCycle(raw: string): "monthly" | "yearly" | "weekly" {
  if (raw === "yearly") return "yearly"
  if (raw === "weekly") return "weekly"
  return "monthly"
}

/**
 * Project a subscription bidirectionally into `[monthStart, monthEnd]` so both previous
 * months (historical rhythm) and upcoming months show accurate billing markers.
 */
function projectPlanIntoMonth(
  plan: CalendarSubscriptionPlan,
  monthStart: string,
  monthEnd: string,
  todayStr: string,
  color: string,
): ProjectedDayCharge[] {
  if (plan.status != null && plan.status !== "active") return []
  const anchor = parseYmd(plan.nextChargeDate)
  if (!anchor) return []

  const cycle = normalizeCycle(plan.billingCycle)
  const interval = Math.max(1, Math.trunc(plan.intervalCount ?? 1))
  const anchorStr = formatYmd(anchor.y, anchor.m, anchor.d)
  const results: ProjectedDayCharge[] = []
  const seen = new Set<string>()

  const pushIfInMonth = (dueDate: string) => {
    if (dueDate < monthStart || dueDate > monthEnd || seen.has(dueDate)) return
    seen.add(dueDate)
    results.push({
      occurrenceKey: `${plan.id}:${dueDate}`,
      subscriptionId: String(plan.id),
      name: plan.name,
      amount: Math.abs(Number(plan.amount) || 0),
      currency: plan.currency,
      billingCycle: cycle,
      autoRenew: plan.autoRenew,
      dueDate,
      day: Number(dueDate.slice(8, 10)),
      color,
      isPast: dueDate < todayStr,
      isToday: dueDate === todayStr,
    })
  }

  if (anchorStr <= monthEnd) {
    for (let i = 0; i < MAX_STEPS; i += 1) {
      const d = stepDate(anchor, cycle, interval, i)
      if (d > monthEnd) break
      pushIfInMonth(d)
    }
  }
  if (anchorStr >= monthStart) {
    for (let i = -1; i > -MAX_STEPS; i -= 1) {
      const d = stepDate(anchor, cycle, interval, i)
      if (d < monthStart) break
      pushIfInMonth(d)
    }
  }

  return results
}

function dayDiffFromToday(dueDate: string, todayStr: string): number {
  const a = parseYmd(todayStr)
  const b = parseYmd(dueDate)
  if (!a || !b) return 0
  const utcA = Date.UTC(a.y, a.m - 1, a.d)
  const utcB = Date.UTC(b.y, b.m - 1, b.d)
  return Math.round((utcB - utcA) / 86_400_000)
}

function relativeDayLabel(dueDate: string, todayStr: string): string {
  const diff = dayDiffFromToday(dueDate, todayStr)
  if (diff === 0) return "今天"
  if (diff === 1) return "明天"
  if (diff > 1 && diff <= 30) return `${diff} 天后`
  if (diff === -1) return "昨天"
  if (diff < 0) return "已过"
  return `${Math.round(diff / 30)} 个月后`
}

export function SubscriptionCalendar({
  plans,
  baseCurrency,
  toDisplay,
  onSelectSubscription,
}: Props) {
  const fmt = useMoney()
  const baseSymbol = currencySymbol(baseCurrency)
  const todayStr = localDateKey()
  const todayParts = parseYmd(todayStr) ?? { y: 2026, m: 12, d: 1 }

  const [viewYear, setViewYear] = useState(todayParts.y)
  const [viewMonth, setViewMonth] = useState(todayParts.m)
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [hoveredDay, setHoveredDay] = useState<number | null>(null)

  const isCurrentMonth = viewYear === todayParts.y && viewMonth === todayParts.m

  function shiftMonth(delta: number) {
    const zeroBased = viewYear * 12 + (viewMonth - 1) + delta
    setViewYear(Math.floor(zeroBased / 12))
    setViewMonth((((zeroBased % 12) + 12) % 12) + 1)
    setSelectedDay(null)
    setHoveredDay(null)
  }

  function jumpToToday() {
    setViewYear(todayParts.y)
    setViewMonth(todayParts.m)
    setSelectedDay(null)
    setHoveredDay(null)
  }

  const monthStart = formatYmd(viewYear, viewMonth, 1)
  const monthEnd = formatYmd(viewYear, viewMonth, daysInMonth(viewYear, viewMonth))
  const cells = useMemo(() => monthCells(viewYear, viewMonth), [viewYear, viewMonth])

  const charges = useMemo(() => {
    const all: ProjectedDayCharge[] = []
    plans.forEach((plan, index) => {
      const color = chartSeriesColor(index)
      all.push(...projectPlanIntoMonth(plan, monthStart, monthEnd, todayStr, color))
    })
    return all.sort((a, b) => a.day - b.day || a.name.localeCompare(b.name, "zh-Hans-CN"))
  }, [monthEnd, monthStart, plans, todayStr])

  const byDay = useMemo(() => {
    const map = new Map<number, ProjectedDayCharge[]>()
    for (const c of charges) {
      const existing = map.get(c.day)
      if (existing) existing.push(c)
      else map.set(c.day, [c])
    }
    return map
  }, [charges])

  const dayTotals = useMemo(() => {
    const totals = new Map<number, number>()
    let maxTotal = 0
    for (const [day, list] of byDay.entries()) {
      const sum = list.reduce((acc, item) => acc + (toDisplay(item.amount, item.currency) ?? 0), 0)
      totals.set(day, sum)
      if (sum > maxTotal) maxTotal = sum
    }
    return { totals, maxTotal }
  }, [byDay, toDisplay])

  const monthTotal = useMemo(
    () => charges.reduce((sum, c) => sum + (toDisplay(c.amount, c.currency) ?? 0), 0),
    [charges, toDisplay],
  )
  const pastCount = useMemo(() => charges.filter((c) => c.isPast).length, [charges])
  const upcomingCount = charges.length - pastCount

  const activeDay = selectedDay ?? hoveredDay
  const visibleCharges = useMemo(() => {
    if (selectedDay != null) return byDay.get(selectedDay) ?? []
    return charges
  }, [byDay, charges, selectedDay])

  return (
    <div className="overflow-hidden rounded-[14px] border border-[var(--hair-2)] bg-[var(--surface-1)] shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      {/* Compact Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hair-3)] bg-[var(--surface-2)]/55 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-['IBM_Plex_Mono'] text-[13.5px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
            {viewYear} 年 {pad2(viewMonth)} 月
          </span>
          <div className="inline-flex items-center rounded-[7px] border border-[var(--hair-2)] bg-[var(--surface-1)] p-0.5">
            <button
              type="button"
              aria-label="上个月"
              onClick={() => shiftMonth(-1)}
              className="grid h-[22px] w-[22px] cursor-pointer place-items-center rounded-[5px] text-[var(--ink-3)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
            >
              <AppIcon name="chevronRight" size={13} className="rotate-180" />
            </button>
            <button
              type="button"
              onClick={jumpToToday}
              disabled={isCurrentMonth && selectedDay == null}
              className="h-[22px] cursor-pointer rounded-[5px] px-2 text-[11px] font-medium text-[var(--ink-3)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--ink)] disabled:cursor-default disabled:opacity-45"
            >
              本月
            </button>
            <button
              type="button"
              aria-label="下个月"
              onClick={() => shiftMonth(1)}
              className="grid h-[22px] w-[22px] cursor-pointer place-items-center rounded-[5px] text-[var(--ink-3)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
            >
              <AppIcon name="chevronRight" size={13} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11.5px]">
          <span className="text-[var(--ink-4)]">
            {charges.length > 0 ? (
              <>
                <span className="font-['IBM_Plex_Mono'] font-semibold text-[var(--ink)]">
                  {baseSymbol}
                  {fmt(monthTotal)}
                </span>
                <span className="mx-1.5 text-[var(--hair)]">·</span>
                {charges.length} 笔
                {isCurrentMonth && upcomingCount > 0 && (
                  <span className="ml-1.5 text-[var(--accent)]">待扣 {upcomingCount}</span>
                )}
              </>
            ) : (
              "本月无预计扣费"
            )}
          </span>
        </div>
      </div>

      {/* Adaptive Split Body: Compact Month Matrix + Interactive Agenda */}
      <div className="grid grid-cols-1 divide-y divide-[var(--hair-3)] lg:grid-cols-[296px_minmax(0,1fr)] lg:divide-x lg:divide-y-0">
        {/* Left: Compact Full-Month Matrix */}
        <div className="p-3.5">
          <div className="mb-1.5 grid grid-cols-7 gap-1">
            {WEEKDAYS.map((wd) => (
              <div
                key={wd}
                className="text-center text-[10px] font-medium tracking-[0.04em] text-[var(--ink-4)]"
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((day, idx) => {
              if (!day) return <div key={`empty-${idx}`} className="h-[34px]" />
              const dayCharges = byDay.get(day)
              const hasCharge = Boolean(dayCharges && dayCharges.length > 0)
              const hasYearly = Boolean(dayCharges?.some((c) => c.billingCycle === "yearly"))
              const isToday = isCurrentMonth && day === todayParts.d
              const isPastDay =
                viewYear < todayParts.y ||
                (viewYear === todayParts.y && viewMonth < todayParts.m) ||
                (isCurrentMonth && day < todayParts.d)
              const isSelected = selectedDay === day
              const isHovered = hoveredDay === day && selectedDay == null

              const daySum = dayTotals.totals.get(day) ?? 0
              const intensity =
                hasCharge && dayTotals.maxTotal > 0
                  ? 0.08 + (daySum / dayTotals.maxTotal) * 0.14
                  : 0

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => {
                    if (!hasCharge) {
                      setSelectedDay(null)
                      return
                    }
                    setSelectedDay((prev) => (prev === day ? null : day))
                  }}
                  onMouseEnter={() => {
                    if (hasCharge) setHoveredDay(day)
                  }}
                  onMouseLeave={() => {
                    setHoveredDay((prev) => (prev === day ? null : prev))
                  }}
                  className={`relative flex h-[34px] flex-col items-center justify-center rounded-[8px] transition-all duration-150 ${
                    hasCharge ? "cursor-pointer" : "cursor-default"
                  }`}
                  style={{
                    background: isSelected
                      ? "var(--ink)"
                      : hasCharge
                        ? `color-mix(in oklab, var(--chart-1) ${Math.round(
                            (isHovered ? intensity + 0.08 : intensity) * 100,
                          )}%, transparent)`
                        : "transparent",
                    boxShadow: isToday
                      ? "inset 0 0 0 1.5px var(--accent)"
                      : isHovered && !isSelected
                        ? "inset 0 0 0 1px var(--hair)"
                        : undefined,
                    opacity: !isSelected && !isToday && isPastDay && hasCharge ? 0.62 : 1,
                  }}
                  title={
                    hasCharge
                      ? dayCharges!
                          .map((c) => `${c.name} ${currencySymbol(c.currency)}${fmt(c.amount)}`)
                          .join(" · ")
                      : undefined
                  }
                >
                  {hasYearly && (
                    <span
                      aria-hidden
                      className="absolute top-[3px] right-[4px] h-[4px] w-[4px] rotate-45"
                      style={{
                        background: isSelected ? "var(--surface-1)" : "var(--chart-2)",
                      }}
                    />
                  )}
                  <span
                    className="font-['IBM_Plex_Mono'] text-[11.5px] leading-none"
                    style={{
                      fontWeight: isToday || hasCharge || isSelected ? 600 : 400,
                      color: isSelected
                        ? "var(--surface-1)"
                        : isToday
                          ? "var(--accent)"
                          : hasCharge
                            ? "var(--ink)"
                            : "var(--ink-4)",
                    }}
                  >
                    {day}
                  </span>
                  {hasCharge && (
                    <span className="mt-[3px] flex items-center gap-[2.5px]">
                      {dayCharges!.slice(0, 3).map((c) => (
                        <span
                          key={c.occurrenceKey}
                          className="h-[4px] w-[4px] rounded-full"
                          style={{
                            background: isSelected ? "var(--surface-1)" : c.color,
                          }}
                        />
                      ))}
                      {dayCharges!.length > 3 && (
                        <span
                          className="text-[8px] leading-none font-bold"
                          style={{ color: isSelected ? "var(--surface-1)" : "var(--ink-3)" }}
                        >
                          +
                        </span>
                      )}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Minimal Legend */}
          <div className="mt-2.5 flex items-center justify-between border-t border-[var(--hair-3)] pt-2 text-[10px] text-[var(--ink-4)]">
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block h-[6px] w-[6px] rounded-full"
                style={{ background: "var(--chart-1)" }}
              />
              扣费日（色深 = 金额高）
            </span>
            <span className="flex items-center gap-1">
              <span
                className="inline-block h-[5px] w-[5px] rotate-45"
                style={{ background: "var(--chart-2)" }}
              />
              年付
            </span>
          </div>
        </div>

        {/* Right: Month Billing Agenda & Day Inspector */}
        <div className="flex min-w-0 flex-col p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-[var(--ink-2)]">
              {selectedDay != null
                ? `${viewMonth} 月 ${selectedDay} 日扣费明细`
                : `${viewMonth} 月扣费日程`}
            </span>
            {selectedDay != null ? (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="cursor-pointer rounded-[5px] px-1.5 py-0.5 text-[11px] text-[var(--accent)] transition-colors hover:bg-[var(--surface-2)]"
              >
                查看整月 ({charges.length})
              </button>
            ) : (
              charges.length > 0 && (
                <span className="text-[10.5px] text-[var(--ink-4)]">
                  已过 {pastCount} · 待扣 {upcomingCount}
                </span>
              )
            )}
          </div>

          {visibleCharges.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
              <div className="text-[12px] text-[var(--ink-4)]">
                {viewMonth} 月没有预计扣费的订阅
              </div>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="mt-2 cursor-pointer rounded-[6px] border border-[var(--hair-2)] px-2.5 py-1 text-[11px] text-[var(--ink-3)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                查看下个月 →
              </button>
            </div>
          ) : (
            <div className="flex max-h-[228px] flex-col gap-1.5 overflow-y-auto pr-0.5">
              {visibleCharges.map((item) => {
                const isDayHighlighted = activeDay === item.day
                const relLabel = relativeDayLabel(item.dueDate, todayStr)
                return (
                  <button
                    key={item.occurrenceKey}
                    type="button"
                    onClick={() => onSelectSubscription(item.subscriptionId)}
                    onMouseEnter={() => setHoveredDay(item.day)}
                    onMouseLeave={() => setHoveredDay((prev) => (prev === item.day ? null : prev))}
                    className="group flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-left transition-all duration-150"
                    style={{
                      borderColor: isDayHighlighted ? "var(--accent)" : "var(--hair-3)",
                      background: isDayHighlighted
                        ? "color-mix(in oklab, var(--accent) 6%, var(--surface-1))"
                        : "var(--surface-2)",
                      opacity: item.isPast && !isDayHighlighted ? 0.68 : 1,
                    }}
                  >
                    <span className="flex h-[28px] w-[36px] shrink-0 flex-col items-center justify-center rounded-[6px] border border-[var(--hair-2)] bg-[var(--surface-1)] font-['IBM_Plex_Mono'] leading-none">
                      <span className="text-[11px] font-semibold text-[var(--ink)]">
                        {pad2(item.day)}
                      </span>
                      <span className="mt-0.5 text-[8.5px] text-[var(--ink-4)]">{viewMonth}月</span>
                    </span>

                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: item.color }}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-medium text-[var(--ink)]">
                          {item.name}
                        </span>
                        {item.billingCycle === "yearly" && (
                          <span className="shrink-0 rounded-[4px] bg-[var(--surface-1)] px-1 py-0.5 text-[9.5px] font-medium text-[var(--ink-3)]">
                            年付
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--ink-4)]">
                        <span
                          style={{
                            color: item.isToday
                              ? "var(--accent)"
                              : item.isPast
                                ? "var(--ink-4)"
                                : "var(--ink-3)",
                            fontWeight: item.isToday ? 600 : 400,
                          }}
                        >
                          {relLabel}
                        </span>
                        <span>·</span>
                        <span>{item.autoRenew ? "自动续费" : "手动续费"}</span>
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-['IBM_Plex_Mono'] text-[12.5px] font-semibold text-[var(--ink)]">
                      <MoneyAmount
                        amount={item.amount}
                        currency={item.currency}
                        base={baseCurrency}
                        decimals={0}
                      />
                    </div>
                    <span className="text-[var(--ink-4)] opacity-0 transition-opacity group-hover:opacity-100">
                      <AppIcon name="chevronRight" size={13} />
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
