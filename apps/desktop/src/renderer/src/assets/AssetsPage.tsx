/**
 * @purpose Render and manage the present-asset assets page workflow, including investment P&L.
 * @role    Renderer feature surface for manually maintained asset snapshots.
 * @deps    React, tRPC queries, and shared renderer UI components.
 * @gotcha  Do not infer asset balances from imported statement lines.
 */

import { memo, useMemo, useState } from "react"
import { Group as PanelGroup, Panel, Separator as PanelResizeHandle } from "react-resizable-panels"
import { Button, Drawer } from "@heroui/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type {
  AddAssetSnapshotInput,
  AssetItemSummary,
  AssetSnapshotSummary,
  BuboId,
} from "@bubo/shared/contracts"
import { trpc } from "@/lib/trpc"
import { usePagePerf } from "@/lib/debug/perf"
import { continueVoiceQueue } from "@/lib/voice/voiceQueueControl"
import { useVoiceIntent } from "@/lib/voice/useVoiceIntent"
import { ASSET_GROUP_COLORS, ASSET_GROUPS, isInvestmentAssetType } from "@/lib/domainDisplay"
import { useMoney } from "@/lib/useMoney"
import { todayKey } from "@/lib/dates"
import { ScrollArea } from "../components/ui/ScrollArea"
import { Kicker } from "../components/ui/Kicker"
import { BigNumber } from "../components/ui/BigNumber"
import { StatBlock } from "../components/ui/StatBlock"
import { SectionTitle } from "../components/ui/SectionTitle"
import { ColorDot } from "../components/ui/ColorDot"
import { Dim } from "../components/ui/Dim"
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
import { AssetTreemap } from "../components/charts/AssetTreemap"
import { CategoryDonut } from "../components/charts/CategoryDonut"
import { Segmented } from "@bubo/ui"
import { AddAssetModal, TYPE_LABEL } from "./AddAssetModal"
import { DeltaText } from "../components/ui/DeltaText"
import type { AssetForm } from "./AddAssetModal"
import { AssetDetailPanel } from "./AssetDetailPanel"
import { computeAssetPnl } from "./assetPnl"
import { useCurrentRates } from "@/lib/useCurrentRates"
import { currencySymbol } from "@bubo/shared"

const EMPTY: AssetForm = {
  accountName: "",
  assetType: "bank",
  valueNumber: "",
  valueCurrency: "CNY",
  snapshotAt: todayKey(),
  note: "",
  quantityNumber: "",
  costBasisNumber: "",
}

function snapshotInput(values: AssetForm, assetItemId: BuboId): AddAssetSnapshotInput {
  const costBasis = values.costBasisNumber.trim()
  const currency = values.valueCurrency || "CNY"
  return {
    assetItemId,
    snapshotAt: `${values.snapshotAt}T00:00:00.000Z`,
    valueAmount: Math.abs(Number(values.valueNumber)).toFixed(2),
    valueCurrency: currency,
    quantityAmount: values.quantityNumber.trim() || null,
    costBasisAmount: costBasis ? Math.abs(Number(costBasis)).toFixed(2) : null,
    costBasisCurrency: costBasis ? currency : null,
    sourceKind: "manual",
    note: values.note.trim() || null,
  }
}

const NO_CHANGE = { label: "—", positive: true }

interface AssetRowProps {
  asset: AssetSnapshotSummary
  change: { label: string; positive: boolean }
  onSelect: (asset: AssetSnapshotSummary) => void
  bulkActive: boolean
  selected: boolean
  onToggle: () => void
  onDelete: () => void
}

const AssetRow = memo(function AssetRow({
  asset,
  change,
  onSelect,
  bulkActive,
  selected,
  onToggle,
  onDelete,
}: AssetRowProps) {
  const fmt = useMoney()
  const rawValue = Number(asset.valueNumber || 0)
  const isLiability = asset.assetType === "liability"
  const val = isLiability ? -Math.abs(rawValue) : rawValue
  const pnl = computeAssetPnl(asset)
  const subPositive = pnl ? pnl.pnlAmount >= 0 : change.positive
  const subText = pnl
    ? `${pnl.pnlAmount >= 0 ? "+" : "−"}${currencySymbol(asset.valueCurrency)}${fmt(Math.abs(pnl.pnlAmount))} · ${pnl.pnlAmount >= 0 ? "+" : "−"}${Math.abs(pnl.pnlPercent).toFixed(1)}%`
    : change.label
  return (
    <div
      className="group"
      style={{
        borderBottom: "1px solid var(--hair-3)",
        display: "flex",
        alignItems: "center",
        gap: 4,
      }}
    >
      {bulkActive && (
        <RowSelectCheckbox
          checked={selected}
          onChange={onToggle}
          label={`选择 ${asset.accountName}`}
          style={{ marginLeft: 6 }}
        />
      )}
      <Button
        variant="ghost"
        onPress={() => {
          if (bulkActive) onToggle()
          else onSelect(asset)
        }}
        style={{
          width: "auto",
          flex: 1,
          minWidth: 0,
          display: "flex",
          alignItems: "center",
          padding: "10px 6px",
          gap: 10,
          height: "auto",
          border: "none",
          borderRadius: 4,
          outline: "none",
          textAlign: "left",
          justifyContent: "flex-start",
          boxShadow: "none",
          background: selected ? "var(--row-selected)" : "transparent",
        }}
      >
        <div style={{ width: 160, flexShrink: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>
            {asset.accountName}
          </div>
          <Dim style={{ fontSize: 10.5, marginTop: 1 }}>
            {asset.note ? asset.note : TYPE_LABEL[asset.assetType]}
          </Dim>
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 14,
              fontWeight: 500,
              color: isLiability ? "var(--red)" : "var(--ink)",
            }}
          >
            {isLiability ? "−" : ""}
            {currencySymbol(asset.valueCurrency)}
            {fmt(Math.abs(val))}
          </div>
          <div style={{ fontSize: 10.5, marginTop: 1 }}>
            <DeltaText value={subPositive ? 1 : -1} arrow={false}>
              {subText}
            </DeltaText>
          </div>
        </div>
      </Button>
      {!bulkActive && (
        <RowDeleteButton label="归档账户" onPress={onDelete} style={{ marginRight: 6 }} />
      )}
    </div>
  )
})

interface ArchivedAssetsDrawerProps {
  open: boolean
  items: AssetItemSummary[]
  latestSnapshots: Map<string, AssetSnapshotSummary>
  restoring: boolean
  onRestore: (assetItemId: AssetItemSummary["id"]) => void | Promise<void>
  onClose: () => void
}

function ArchivedAssetsDrawer({
  open,
  items,
  latestSnapshots,
  restoring,
  onRestore,
  onClose,
}: ArchivedAssetsDrawerProps) {
  const fmt = useMoney()
  return (
    <Drawer.Backdrop
      isOpen={open}
      onOpenChange={(v) => {
        if (!v) onClose()
      }}
    >
      <Drawer.Content placement="right">
        <Drawer.Dialog style={{ width: 576, maxWidth: "85vw", touchAction: "none" }}>
          <Drawer.CloseTrigger />
          <Drawer.Header>
            <Drawer.Heading style={{ fontSize: 14 }}>归档账户</Drawer.Heading>
            <Dim style={{ fontSize: 11, marginTop: 2 }}>
              不计入当前资产、净值和资产构成，可恢复后继续更新余额。
            </Dim>
          </Drawer.Header>
          <Drawer.Body>
            {items.length === 0 ? (
              <div style={{ padding: "16px 0", fontSize: 12, color: "var(--ink-4)" }}>
                暂无归档账户。
              </div>
            ) : (
              <div>
                {items.map((item) => {
                  const latest = latestSnapshots.get(String(item.id))
                  const symbol = latest ? currencySymbol(latest.valueCurrency) : ""
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: "10px 4px",
                        borderBottom: "1px solid var(--hair-3)",
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--ink)" }}>
                          {item.name}
                        </div>
                        <Dim style={{ fontSize: 10.5, marginTop: 2 }}>
                          {TYPE_LABEL[item.assetType]} ·{" "}
                          {item.archivedAt ? `归档于 ${item.archivedAt.slice(0, 10)}` : "已归档"}
                        </Dim>
                      </div>
                      {latest && (
                        <div
                          style={{
                            fontFamily: "var(--font-mono)",
                            fontSize: 12,
                            color: item.assetType === "liability" ? "var(--red)" : "var(--ink-2)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {symbol}
                          {fmt(Math.abs(Number(latest.valueNumber || 0)))}
                        </div>
                      )}
                      <Button
                        size="sm"
                        variant="primary"
                        isDisabled={restoring}
                        className="shrink-0"
                        onPress={() => onRestore(item.id)}
                      >
                        恢复
                      </Button>
                    </div>
                  )
                })}
              </div>
            )}
          </Drawer.Body>
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  )
}

export function AssetsPage() {
  const fmt = useMoney()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const bulk = useBulkSelection()
  const assetSnapshotsQuery = useQuery(trpc.assets.snapshots.queryOptions({ latestOnly: true }))
  const assetItemsQuery = useQuery(trpc.assets.items.queryOptions({ includeArchived: true }))
  const allLatestSnapshotsQuery = useQuery(
    trpc.assets.snapshots.queryOptions({ latestOnly: true, includeArchived: true }),
  )
  const assetSparklinesQuery = useQuery(trpc.assets.sparklines.queryOptions({}))
  const createAssetItem = useMutation(trpc.assets.createItem.mutationOptions())
  const updateAssetItem = useMutation(trpc.assets.updateItem.mutationOptions())
  const archiveAssetItem = useMutation(trpc.assets.archiveItem.mutationOptions())
  const restoreAssetItem = useMutation(trpc.assets.restoreItem.mutationOptions())
  const addAssetSnapshot = useMutation(trpc.assets.addSnapshot.mutationOptions())
  usePagePerf("assets", [
    { name: "assets.snapshots.latest", query: assetSnapshotsQuery },
    { name: "assets.items.all", query: assetItemsQuery },
    { name: "assets.snapshots.allLatest", query: allLatestSnapshotsQuery },
    { name: "assets.sparklines", query: assetSparklinesQuery },
  ])

  const [form, setForm] = useState<AssetForm>(EMPTY)
  const [formMode, setFormMode] = useState<"add" | "balance" | "account">("add")
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [detailAsset, setDetailAsset] = useState<AssetSnapshotSummary | null>(null)
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null)
  const [chartView, setChartView] = useState<"treemap" | "donut">("treemap")
  const [showArchived, setShowArchived] = useState(false)
  const [voicePrefilled, setVoicePrefilled] = useState(false)

  // Voice intents either append a balance reading to a matched account or open the new-account form.
  useVoiceIntent("asset", (intent) => {
    setForm({
      assetItemId: intent.assetItemId ?? undefined,
      accountName: intent.accountName,
      assetType: intent.assetType,
      valueNumber: intent.valueAmount,
      valueCurrency: intent.currency,
      snapshotAt: intent.snapshotAt,
      note: intent.note ?? "",
      quantityNumber: intent.quantity ?? "",
      costBasisNumber: intent.costBasisAmount ?? "",
    })
    setFormMode(intent.assetItemId ? "balance" : "add")
    setVoicePrefilled(true)
    setShowForm(true)
  })

  const assetSnapshots = assetSnapshotsQuery.data ?? []
  const archivedItems = useMemo(
    () => (assetItemsQuery.data ?? []).filter((item) => item.archived),
    [assetItemsQuery.data],
  )
  const latestSnapshotByAsset = useMemo(() => {
    const map = new Map<string, AssetSnapshotSummary>()
    for (const snapshot of allLatestSnapshotsQuery.data ?? []) {
      map.set(String(snapshot.assetItemId), snapshot)
    }
    return map
  }, [allLatestSnapshotsQuery.data])

  const changeByAsset = useMemo(() => {
    const grouped = new Map<string, number[]>()
    for (const point of assetSparklinesQuery.data ?? []) {
      const key = String(point.assetItemId)
      const rows = grouped.get(key) ?? []
      rows.push(Number(point.valueNumber || 0))
      grouped.set(key, rows)
    }
    const changes = new Map<string, { label: string; positive: boolean }>()
    for (const [assetItemId, history] of grouped) {
      if (history.length < 2) continue
      const latest = history[history.length - 1]
      const previous = history[history.length - 2]
      const delta = latest - previous
      const pct = previous === 0 ? 0 : (delta / previous) * 100
      changes.set(assetItemId, {
        label: `${delta >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`,
        positive: delta >= 0,
      })
    }
    return changes
  }, [assetSparklinesQuery.data])

  const { toDisplay, baseSymbol } = useCurrentRates()
  const nonLiab = assetSnapshots.filter((a) => a.assetType !== "liability")
  const liabilities = assetSnapshots.filter((a) => a.assetType === "liability")
  // Convert each snapshot to the base currency before summing (see useCurrentRates).
  const totalAssets = nonLiab.reduce(
    (s, a) => s + (toDisplay(Number(a.valueNumber || 0), a.valueCurrency) ?? 0),
    0,
  )
  const totalLiab = liabilities.reduce(
    (s, a) => s + Math.abs(toDisplay(Number(a.valueNumber || 0), a.valueCurrency) ?? 0),
    0,
  )
  const liquidAssets = assetSnapshots
    .filter((a) => ["cash", "bank", "wallet"].includes(a.assetType))
    .reduce((s, a) => s + (toDisplay(Number(a.valueNumber || 0), a.valueCurrency) ?? 0), 0)

  const groups = useMemo(() => {
    const map = new Map<string, AssetSnapshotSummary[]>()
    for (const a of assetSnapshots) {
      const g = ASSET_GROUPS[a.assetType] ?? "其他"
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push(a)
    }
    return map
  }, [assetSnapshots])

  /** Rows actually rendered, so bulk select-all never reaches outside the current group. */
  const visibleAssets = useMemo(
    () =>
      selectedGroup
        ? (groups.get(selectedGroup) ?? [])
        : ["现金", "投资", "不动产", "负债", "其他"].flatMap((g) => groups.get(g) ?? []),
    [groups, selectedGroup],
  )
  const selectedAssetIds = visibleAssets
    .filter((asset) => bulk.isSelected(String(asset.assetItemId)))
    .map((asset) => String(asset.assetItemId))

  const treemapGroups = useMemo(() => {
    const order = ["不动产", "固定资产", "投资", "现金", "其他"]
    return order
      .filter((g) => groups.has(g))
      .map((g) => ({
        name: g,
        sum: (groups.get(g) ?? []).reduce(
          (s, a) => s + Math.abs(toDisplay(Number(a.valueNumber || 0), a.valueCurrency) ?? 0),
          0,
        ),
        color: ASSET_GROUP_COLORS[g] ?? "#8c8fa0",
      }))
      .filter((g) => g.sum > 0)
  }, [groups, toDisplay])

  const drilldownItems = useMemo(() => {
    if (!selectedGroup) return null
    return (groups.get(selectedGroup) ?? []).map((a) => ({
      name: a.accountName,
      sum: Math.abs(toDisplay(Number(a.valueNumber || 0), a.valueCurrency) ?? 0),
      color: ASSET_GROUP_COLORS[selectedGroup] ?? "#8c8fa0",
    }))
  }, [selectedGroup, groups, toDisplay])

  const currentTreemapData = drilldownItems ?? treemapGroups
  const panelTotal = drilldownItems ? drilldownItems.reduce((s, x) => s + x.sum, 0) : totalAssets

  const lastUpdated = useMemo(() => {
    if (assetSnapshots.length === 0) return "—"
    const latest = assetSnapshots.reduce((a, b) => (a.snapshotAt > b.snapshotAt ? a : b))
    return latest.snapshotAt.slice(0, 10).slice(5)
  }, [assetSnapshots])

  function openAdd() {
    setForm(EMPTY)
    setFormMode("add")
    setShowForm(true)
  }

  function openEdit(a: AssetSnapshotSummary, mode: "balance" | "account") {
    setForm({
      // Balance updates append a fresh reading: default to today with an empty
      // amount, while position fields (quantity / cost basis) carry over so a
      // value refresh does not silently drop the investment cost basis.
      id: mode === "account" ? a.id : undefined,
      assetItemId: a.assetItemId,
      accountName: a.accountName,
      assetType: a.assetType,
      valueNumber: mode === "balance" ? "" : String(Math.abs(Number(a.valueNumber))),
      valueCurrency: a.valueCurrency,
      snapshotAt: mode === "balance" ? todayKey() : a.snapshotAt.slice(0, 10),
      note: mode === "balance" ? "" : (a.note ?? ""),
      quantityNumber: a.quantityAmount ?? "",
      costBasisNumber: a.costBasisAmount ?? "",
    })
    setFormMode(mode)
    setShowForm(true)
  }

  async function save(values: AssetForm) {
    if (formMode === "account") {
      if (!values.assetItemId || !values.accountName.trim()) return
      setSaving(true)
      try {
        await updateAssetItem.mutateAsync({
          id: values.assetItemId,
          name: values.accountName.trim(),
          assetType: values.assetType,
          note: values.note.trim() || null,
        })
        await queryClient.invalidateQueries(trpc.assets.snapshots.queryFilter())
        await queryClient.invalidateQueries(trpc.assets.items.queryFilter())
        setShowForm(false)
        setForm(EMPTY)
      } finally {
        setSaving(false)
      }
      return
    }
    if (!values.accountName.trim() || !values.valueNumber) return
    setSaving(true)
    try {
      if (formMode === "balance") {
        // Updating a balance appends a new dated snapshot to the existing
        // account so the history/trend keeps growing — it does not overwrite
        // the latest reading.
        if (!values.assetItemId) return
        await addAssetSnapshot.mutateAsync(snapshotInput(values, values.assetItemId))
      } else {
        const item = await createAssetItem.mutateAsync({
          name: values.accountName.trim(),
          assetType: values.assetType,
          defaultCurrency: values.valueCurrency || "CNY",
          valuationMethod: isInvestmentAssetType(values.assetType)
            ? "manual_market_value"
            : "manual_balance",
          note: values.note.trim() || null,
        })
        await addAssetSnapshot.mutateAsync(snapshotInput(values, item.id))
      }
      await queryClient.invalidateQueries(trpc.assets.snapshots.queryFilter())
      await queryClient.invalidateQueries(trpc.assets.items.queryFilter())
      await queryClient.invalidateQueries(trpc.assets.sparklines.queryFilter())
      await queryClient.invalidateQueries(trpc.assets.netWorth.queryFilter())
      await queryClient.invalidateQueries(trpc.reference.currentRates.queryFilter())
      setShowForm(false)
      setForm(EMPTY)
    } finally {
      setSaving(false)
    }
  }

  async function removeAsset(assetItemId: AssetSnapshotSummary["assetItemId"]) {
    await archiveAssetItem.mutateAsync({ id: assetItemId })
    await queryClient.invalidateQueries(trpc.assets.items.queryFilter())
    await queryClient.invalidateQueries(trpc.assets.snapshots.queryFilter())
    await queryClient.invalidateQueries(trpc.assets.sparklines.queryFilter())
    await queryClient.invalidateQueries(trpc.assets.netWorth.queryFilter())
  }

  async function restoreAsset(assetItemId: AssetItemSummary["id"]) {
    await restoreAssetItem.mutateAsync({ id: assetItemId })
    await queryClient.invalidateQueries(trpc.assets.items.queryFilter())
    await queryClient.invalidateQueries(trpc.assets.snapshots.queryFilter())
    await queryClient.invalidateQueries(trpc.assets.sparklines.queryFilter())
    await queryClient.invalidateQueries(trpc.assets.netWorth.queryFilter())
  }

  function confirmArchiveAsset(asset: AssetSnapshotSummary) {
    confirm({
      title: "归档账户",
      description: `归档「${asset.accountName}」后，该账户会从当前资产列表中移除，但余额历史仍可在归档账户中查看和恢复。确定继续？`,
      confirmText: "归档",
      danger: true,
      onConfirm: async () => {
        await removeAsset(asset.assetItemId)
        if (detailAsset?.assetItemId === asset.assetItemId) setDetailAsset(null)
      },
    })
  }

  function confirmArchiveSelected(ids: string[]) {
    if (ids.length === 0) return
    confirm({
      title: `归档 ${ids.length} 个账户`,
      description: "归档后这些账户会从当前资产列表移除，余额历史保留在归档账户中，可随时恢复。",
      confirmText: "归档",
      loadingText: "处理中…",
      danger: true,
      onConfirm: async () => {
        let failed = 0
        for (const id of ids) {
          try {
            await archiveAssetItem.mutateAsync({ id })
          } catch {
            failed += 1
          }
        }
        bulk.exit()
        if (detailAsset != null && ids.includes(String(detailAsset.assetItemId))) {
          setDetailAsset(null)
        }
        await queryClient.invalidateQueries(trpc.assets.items.queryFilter())
        await queryClient.invalidateQueries(trpc.assets.snapshots.queryFilter())
        await queryClient.invalidateQueries(trpc.assets.sparklines.queryFilter())
        await queryClient.invalidateQueries(trpc.assets.netWorth.queryFilter())
        if (failed > 0) throw new Error(`${failed} 个账户归档失败`)
      },
    })
  }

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
      {/* Header — fixed, never scrolls */}
      <div
        style={{
          flexShrink: 0,
          position: "relative",
          padding: "28px 32px 16px",
          borderBottom: "1px solid var(--hair-2)",
        }}
      >
        <span
          onClick={() => setShowArchived(true)}
          className="absolute top-7 right-8 cursor-pointer text-[11px] text-[var(--accent)] hover:opacity-75 transition-opacity"
        >
          归档账户{archivedItems.length > 0 ? ` · ${archivedItems.length}` : ""} →
        </span>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 36 }}>
          <div>
            <Kicker className="mb-1.5">资产 · 现在有多少钱</Kicker>
            <BigNumber style={{ fontSize: 40 }}>
              <span style={{ fontSize: 18, marginRight: 6, fontWeight: 400 }}>{baseSymbol}</span>
              {fmt(totalAssets)}
            </BigNumber>
          </div>
          <div
            style={{
              marginLeft: "auto",
              display: "flex",
              gap: 30,
              paddingTop: 20,
              alignItems: "center",
            }}
          >
            <StatBlock label="流动资产" value={`${baseSymbol}${fmt(liquidAssets)}`} />
            <StatBlock
              label="负债"
              value={
                <span style={{ color: "var(--red)" }}>
                  {baseSymbol}
                  {fmt(totalLiab)}
                </span>
              }
            />
            <StatBlock label="账户数" value={assetSnapshots.length} />
            <StatBlock label="上次更新" value={lastUpdated} />
            {!bulk.active && (
              <BulkManageButton onPress={bulk.enter} className="h-[30px] px-2.5 text-[11px]" />
            )}
            <Button size="sm" variant="primary" onPress={openAdd}>
              ＋ 添加账户
            </Button>
          </div>
        </div>
      </div>

      {/* Content — fills remaining height */}
      <PanelGroup orientation="horizontal" style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
        {/* Left: independently scrollable asset list */}
        <Panel defaultSize={60} minSize={30}>
          <ScrollArea className="h-full">
            <div style={{ padding: "16px 32px 112px" }}>
              {bulk.active && (
                <BulkActionBar
                  count={selectedAssetIds.length}
                  total={visibleAssets.length}
                  allSelected={
                    visibleAssets.length > 0 && selectedAssetIds.length === visibleAssets.length
                  }
                  onSelectAll={(next) =>
                    bulk.selectAll(
                      visibleAssets.map((asset) => String(asset.assetItemId)),
                      next,
                    )
                  }
                  onDelete={() => confirmArchiveSelected(selectedAssetIds)}
                  onExit={bulk.exit}
                  deleteLabel="归档"
                  noun="个"
                  style={{ paddingTop: 0, paddingBottom: 8 }}
                />
              )}
              <QueryState query={assetSnapshotsQuery} skeletonRows={6}>
                {(selectedGroup ? [selectedGroup] : ["现金", "投资", "不动产", "负债", "其他"]).map(
                  (g) => {
                    const items = groups.get(g)
                    if (!items || items.length === 0) return null
                    return (
                      <div key={g}>
                        <div
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            color: "var(--ink-4)",
                            textTransform: "uppercase",
                            letterSpacing: "0.1em",
                            padding: "12px 0 4px",
                          }}
                        >
                          {g}
                        </div>
                        {items.map((a) => (
                          <AssetRow
                            key={a.id}
                            asset={a}
                            change={changeByAsset.get(String(a.assetItemId)) ?? NO_CHANGE}
                            onSelect={setDetailAsset}
                            bulkActive={bulk.active}
                            selected={bulk.isSelected(String(a.assetItemId))}
                            onToggle={() => bulk.toggle(String(a.assetItemId))}
                            onDelete={() => confirmArchiveAsset(a)}
                          />
                        ))}
                      </div>
                    )
                  },
                )}
                {assetSnapshots.length === 0 && (
                  <EmptyState
                    icon="assets"
                    title="暂无资产快照"
                    hint="添加账户后，这里会显示最新余额和历史增长"
                    action={{ label: "＋ 添加账户", onClick: openAdd }}
                  />
                )}
              </QueryState>
              <div style={{ marginTop: 16, fontSize: 11, color: "var(--ink-4)", lineHeight: 1.6 }}>
                余额自己手动记录，不从流水推算。允许和流水之间有误差。
              </div>
            </div>
          </ScrollArea>
        </Panel>

        <PanelResizeHandle
          style={{
            position: "relative",
            width: 4,
            background: "transparent",
            cursor: "col-resize",
          }}
        >
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: "1.5px",
              width: 1,
              background: "var(--hair-2)",
            }}
          />
        </PanelResizeHandle>

        {/* Right: detail panel or treemap */}
        <Panel defaultSize={40} minSize={20}>
          <ScrollArea className="h-full">
            {detailAsset ? (
              <AssetDetailPanel
                asset={detailAsset}
                onBack={() => setDetailAsset(null)}
                onEdit={openEdit}
                onDelete={async (assetItemId) => {
                  await removeAsset(assetItemId)
                  setDetailAsset(null)
                }}
              />
            ) : (
              <div style={{ padding: "16px 32px 112px" }}>
                {/* Header row */}
                <div
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}
                >
                  {selectedGroup ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        onPress={() => setSelectedGroup(null)}
                        style={{ width: 24, height: 24, minWidth: 24, borderRadius: 5 }}
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                          <path
                            d="M9 2L4 7L9 12"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </Button>
                      <SectionTitle>{selectedGroup}</SectionTitle>
                    </div>
                  ) : (
                    <SectionTitle icon="assets">资产构成</SectionTitle>
                  )}
                  <div className="flex items-center gap-2">
                    <Segmented
                      options={[
                        { key: "treemap", label: "矩阵" },
                        { key: "donut", label: "环形" },
                      ]}
                      value={chartView}
                      onChange={(key) => setChartView(key as "treemap" | "donut")}
                      aria-label="资产图表样式"
                    />
                  </div>
                </div>
                {/* Treemap or Bklit Donut */}
                <div style={{ marginTop: 12 }}>
                  {chartView === "treemap" ? (
                    <AssetTreemap
                      groups={currentTreemapData}
                      total={panelTotal}
                      height={220}
                      symbol={baseSymbol}
                    />
                  ) : (
                    <div className="flex h-[220px] items-center justify-center">
                      <CategoryDonut
                        segments={currentTreemapData.map((g) => ({
                          id: g.name,
                          label: g.name,
                          value: g.sum,
                          color: g.color,
                        }))}
                        size={200}
                        centerLabel={selectedGroup ?? "总资产"}
                        formatValue={(v) => `${baseSymbol}${fmt(v)}`}
                        onSelect={(seg) => {
                          if (selectedGroup) {
                            const acct = (groups.get(selectedGroup) ?? []).find(
                              (a) => a.accountName === seg.id,
                            )
                            if (acct) setDetailAsset(acct)
                          } else {
                            setSelectedGroup(seg.id)
                          }
                        }}
                      />
                    </div>
                  )}
                </div>
                {/* Legend list */}
                <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 5 }}>
                  {currentTreemapData.map((g) => (
                    <div
                      key={g.name}
                      onClick={() => {
                        if (selectedGroup) {
                          const acct = (groups.get(selectedGroup) ?? []).find(
                            (a) => a.accountName === g.name,
                          )
                          if (acct) setDetailAsset(acct)
                        } else {
                          setSelectedGroup(g.name)
                        }
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        cursor: "pointer",
                        borderRadius: 4,
                        padding: "2px 0",
                      }}
                    >
                      <ColorDot color={g.color} />
                      <span style={{ fontSize: 12, color: "var(--ink-2)" }}>{g.name}</span>
                      <span
                        style={{
                          marginLeft: "auto",
                          fontFamily: "var(--font-mono)",
                          fontSize: 12,
                          paddingRight: 8,
                        }}
                      >
                        {baseSymbol}
                        {fmt(g.sum)}
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          color: "var(--ink-4)",
                          width: 28,
                          textAlign: "right",
                        }}
                      >
                        {panelTotal > 0 ? Math.round((g.sum / panelTotal) * 100) : 0}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </ScrollArea>
        </Panel>
      </PanelGroup>

      <AddAssetModal
        open={showForm}
        form={form}
        mode={formMode}
        saving={saving}
        onSave={(values) => void save(values)}
        onClose={() => {
          const wasVoice = voicePrefilled
          setShowForm(false)
          setVoicePrefilled(false)
          continueVoiceQueue("asset", wasVoice)
        }}
      />
      <ArchivedAssetsDrawer
        open={showArchived}
        items={archivedItems}
        latestSnapshots={latestSnapshotByAsset}
        restoring={restoreAssetItem.isPending}
        onRestore={(assetItemId) => void restoreAsset(assetItemId)}
        onClose={() => setShowArchived(false)}
      />
    </div>
  )
}
