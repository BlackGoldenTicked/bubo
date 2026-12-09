/**
 * @purpose Render and manage the asset detail panel workflow, including investment P&L.
 * @role    Renderer feature surface for manually maintained asset snapshots.
 * @deps    React, tRPC queries, and shared renderer UI components.
 * @gotcha  Do not infer asset balances from imported statement lines.
 */

import { useState, useMemo } from "react"
import { Button, Drawer } from "@heroui/react"
import { useQuery } from "@tanstack/react-query"
import type { AssetSnapshotSummary } from "@bubo/shared/contracts"
import { currencySymbol } from "@bubo/shared"
import { AreaChart } from "../components/charts/bklit/area-chart"
import { Area } from "../components/charts/bklit/area"
import { Grid } from "../components/charts/bklit/grid"
import { XAxis } from "../components/charts/bklit/x-axis"
import { ChartTooltip } from "../components/charts/bklit/tooltip/chart-tooltip"
import { useChartTheme } from "@/lib/chartTheme"
import { trpc } from "@/lib/trpc"
import { usePagePerf } from "@/lib/debug/perf"
import { useMoney } from "@/lib/useMoney"
import { Kicker } from "../components/ui/Kicker"
import { BackButton } from "../components/ui/BackButton"
import { Dim } from "../components/ui/Dim"
import { SectionTitle } from "../components/ui/SectionTitle"
import { useConfirm } from "../components/ui/ConfirmModal"
import { TYPE_LABEL } from "./AddAssetModal"
import { computeAssetPnl } from "./assetPnl"
import { isInvestmentAssetType } from "@/lib/domainDisplay"

interface HistoryEntry {
  date: string
  label: string
  value: number
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        padding: "7px 0",
        borderBottom: "1px solid var(--hair-3)",
      }}
    >
      <span style={{ fontSize: 12, color: "var(--ink-4)", flex: 1 }}>{label}</span>
      <span style={{ fontSize: 12, color: "var(--ink-2)" }}>{value}</span>
    </div>
  )
}

function HistoryRow({
  h,
  next,
  symbol,
}: {
  h: HistoryEntry
  next: HistoryEntry | undefined
  symbol: string
}) {
  const fmt = useMoney()
  const delta = next ? h.value - next.value : null
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        padding: "6px 0",
        borderBottom: "1px solid var(--hair-3)",
        gap: 8,
      }}
    >
      <span style={{ fontSize: 11, color: "var(--ink-4)", width: 34, flexShrink: 0 }}>
        {h.date}
      </span>
      <span style={{ fontSize: 12, color: "var(--ink-3)", flex: 1 }}>{h.label}</span>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--ink)" }}>
        {symbol}
        {fmt(h.value)}
      </span>
      {delta !== null ? (
        <span
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: 11,
            width: 60,
            textAlign: "right",
            color: delta >= 0 ? "var(--accent)" : "var(--red)",
          }}
        >
          {delta >= 0 ? "▲" : "▼"} {fmt(Math.abs(delta))}
        </span>
      ) : (
        <span style={{ width: 60 }} />
      )}
    </div>
  )
}

const PREVIEW_COUNT = 3

interface Props {
  asset: AssetSnapshotSummary
  onBack: () => void
  onEdit: (asset: AssetSnapshotSummary, mode: "balance" | "account") => void
  onDelete: (assetItemId: AssetSnapshotSummary["assetItemId"]) => void | Promise<void>
}

export function AssetDetailPanel({ asset, onBack, onEdit, onDelete }: Props) {
  const fmt = useMoney()
  const chartTheme = useChartTheme()
  const confirm = useConfirm()
  const [showHistory, setShowHistory] = useState(false)
  const historyQuery = useQuery(
    trpc.assets.snapshots.queryOptions({ assetItemId: asset.assetItemId, latestOnly: false }),
  )
  usePagePerf("asset-detail", [{ name: "assets.snapshots.assetHistory", query: historyQuery }], {
    assetItemId: asset.assetItemId,
    accountName: asset.accountName,
  })
  const history = useMemo<HistoryEntry[]>(() => {
    const rows = historyQuery.data?.length ? historyQuery.data : [asset]
    return [...rows]
      .sort((a, b) => a.snapshotAt.localeCompare(b.snapshotAt))
      .map((snapshot, index, list) => ({
        date: snapshot.snapshotAt.slice(5, 10),
        label: index === list.length - 1 ? "当前" : "手动更新",
        value: Math.round(Math.abs(Number(snapshot.valueNumber || 0))),
      }))
  }, [asset, historyQuery.data])

  const currentValue = Math.abs(Number(asset.valueNumber))
  const isLiability = asset.assetType === "liability"
  const isInvestment = isInvestmentAssetType(asset.assetType)
  const pnl = computeAssetPnl(asset)
  const prevEntry = history.length >= 2 ? history[history.length - 2] : null
  const lastChange = prevEntry ? history[history.length - 1].value - prevEntry.value : 0
  const symbol = currencySymbol(asset.valueCurrency)

  const chartData = useMemo(
    () =>
      history.map((h, index) => {
        const [m, d] = h.date.split("-").map(Number)
        return {
          date: new Date(2026, (m || 1) - 1, d || index + 1),
          dateLabel: h.date,
          value: h.value,
        }
      }),
    [history],
  )
  const chartLabels = useMemo(() => chartData.map((row) => row.dateLabel), [chartData])
  const tableRows = [...history].reverse()
  const previewRows = tableRows.slice(0, PREVIEW_COUNT)
  const nameParts = asset.accountName.split(/\s*·\s*/)
  const bankName = nameParts.length > 1 ? nameParts[0] : null

  return (
    <div style={{ padding: "20px 24px 112px" }}>
      {/* Back + kicker */}
      <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 10 }}>
        <BackButton onBack={onBack} />
        <Kicker>
          <span style={{ color: "var(--accent)", marginRight: 4 }}>●</span>
          {TYPE_LABEL[asset.assetType]} · 随时可用
        </Kicker>
      </div>

      {/* Title + value */}
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div style={{ fontSize: 20, fontWeight: 700, color: "var(--ink)", lineHeight: 1.2 }}>
          {asset.accountName}
        </div>
        <div
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: 24,
            fontWeight: 700,
            color: isLiability ? "var(--red)" : "var(--ink)",
            whiteSpace: "nowrap",
          }}
        >
          {symbol}
          {fmt(currentValue)}
        </div>
      </div>
      <Dim style={{ fontSize: 11, marginTop: 5 }}>
        上次更新 {asset.snapshotAt.slice(5, 10)} · 手动更新
      </Dim>

      <div style={{ margin: "14px 0 12px", borderTop: "1px solid var(--hair-2)" }} />

      {/* Change since last */}
      {prevEntry && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <Dim style={{ fontSize: 11 }}>较上次更新 {prevEntry.date}</Dim>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 15,
              fontWeight: 600,
              color: lastChange >= 0 ? "var(--accent)" : "var(--red)",
            }}
          >
            {lastChange >= 0 ? "+" : "−"}
            {symbol}
            {fmt(Math.abs(lastChange))}
          </span>
        </div>
      )}

      {/* Unrealized P&L against cost basis */}
      {pnl && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <Dim style={{ fontSize: 11 }}>
            未实现盈亏 · 成本基础 {symbol}
            {fmt(pnl.costBasis)}
          </Dim>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 15,
              fontWeight: 600,
              color: pnl.pnlAmount >= 0 ? "var(--accent)" : "var(--red)",
            }}
          >
            {pnl.pnlAmount >= 0 ? "+" : "−"}
            {symbol}
            {fmt(Math.abs(pnl.pnlAmount))}
            {" · "}
            {pnl.pnlAmount >= 0 ? "+" : "−"}
            {Math.abs(pnl.pnlPercent).toFixed(1)}%
          </span>
        </div>
      )}

      {/* Chart header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginBottom: 6,
        }}
      >
        <SectionTitle>{isInvestment ? "市值变化" : "余额变化"}</SectionTitle>
        <Dim style={{ fontSize: 10.5 }}>历次更新 · 共{history.length}次</Dim>
      </div>

      {/* Area chart */}
      <div className="bklit-chart-surface h-[112px] w-full">
        <AreaChart
          data={chartData}
          xDataKey="date"
          aspectRatio=""
          margin={{ top: 8, right: 6, bottom: 24, left: 6 }}
          animationDuration={chartTheme.animationDuration}
          className="h-full w-full"
        >
          {chartTheme.showGrid && <Grid horizontal vertical={false} numTicksRows={2} />}
          <Area
            dataKey="value"
            fill={isLiability ? "var(--chart-negative)" : "var(--chart-1)"}
            stroke={isLiability ? "var(--chart-negative)" : "var(--chart-1)"}
            strokeWidth={chartTheme.strokeWidth}
            fillOpacity={chartTheme.areaFillOpacity}
            fadeEdges={chartTheme.style === "rich"}
          />
          <XAxis labels={chartLabels} numTicks={Math.min(chartLabels.length, 4)} />
          <ChartTooltip
            showDatePill={false}
            content={({ point }) => (
              <div className="whitespace-nowrap px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--ink-4)]">
                  {String(point.dateLabel ?? "")}
                </div>
                <div className="font-['IBM_Plex_Mono'] text-[12px] font-semibold text-[var(--ink)]">
                  {symbol}
                  {fmt(Number(point.value ?? 0))}
                </div>
              </div>
            )}
          />
        </AreaChart>
      </div>

      {/* History table — preview rows */}
      <div style={{ marginTop: 4, marginBottom: 14 }}>
        {previewRows.map((h, i) => (
          <HistoryRow key={i} h={h} next={tableRows[i + 1]} symbol={symbol} />
        ))}
        {tableRows.length > PREVIEW_COUNT && (
          <div
            onClick={() => setShowHistory(true)}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "8px 0",
              cursor: "pointer",
              fontSize: 12,
              color: "var(--ink-4)",
              borderBottom: "1px solid var(--hair-3)",
            }}
          >
            显示更多 · 共{tableRows.length}条
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ marginLeft: 4 }}>
              <path
                d="M3 5L6 8L9 5"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}
      </div>

      <div style={{ borderTop: "1px solid var(--hair-2)", marginBottom: 12 }} />

      {/* Account info */}
      <div style={{ marginBottom: 4 }}>
        <SectionTitle>账户信息</SectionTitle>
      </div>
      {bankName && <InfoRow label="开户行 / 机构" value={bankName} />}
      <InfoRow label="账户类型" value={TYPE_LABEL[asset.assetType]} />
      <InfoRow label="币种" value={`${asset.valueCurrency} · ${symbol}`} />
      {asset.quantityAmount && <InfoRow label="数量" value={asset.quantityAmount} />}
      {pnl && <InfoRow label="成本基础" value={`${symbol}${fmt(pnl.costBasis)}`} />}
      {asset.note && <InfoRow label="备注" value={asset.note} />}

      <Dim style={{ fontSize: 11, marginTop: 12, lineHeight: 1.6 }}>
        余额由你手动更新，流水仅作参考核对，不强制对账。
      </Dim>

      {/* Actions */}
      <div style={{ display: "flex", gap: 8, marginTop: 20, alignItems: "center" }}>
        <Button size="sm" variant="primary" onPress={() => onEdit(asset, "balance")}>
          {isInvestment ? "更新市值" : "更新余额"}
        </Button>
        <Button size="sm" variant="outline" onPress={() => onEdit(asset, "account")}>
          编辑账户
        </Button>
        <div style={{ flex: 1 }} />
        <Button
          size="sm"
          variant="danger-soft"
          onPress={() =>
            confirm({
              title: "归档账户",
              description: `归档「${asset.accountName}」后，该账户会从当前资产列表中移除，但余额历史仍可在归档账户中查看和恢复。确定继续？`,
              confirmText: "归档",
              danger: true,
              onConfirm: () => onDelete(asset.assetItemId),
            })
          }
        >
          归档账户
        </Button>
      </div>

      {/* History drawer */}
      <Drawer.Backdrop
        isOpen={showHistory}
        onOpenChange={(v) => {
          if (!v) setShowHistory(false)
        }}
      >
        <Drawer.Content placement="right">
          <Drawer.Dialog>
            <Drawer.CloseTrigger />
            <Drawer.Header>
              <Drawer.Heading style={{ fontSize: 14 }}>
                {asset.accountName} · 余额历史
              </Drawer.Heading>
              <Dim style={{ fontSize: 11, marginTop: 2 }}>共{tableRows.length}条记录</Dim>
            </Drawer.Header>
            <Drawer.Body>
              <div>
                {tableRows.map((h, i) => (
                  <HistoryRow key={i} h={h} next={tableRows[i + 1]} symbol={symbol} />
                ))}
              </div>
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </div>
  )
}
