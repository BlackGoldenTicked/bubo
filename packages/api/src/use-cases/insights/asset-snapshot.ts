/**
 * @purpose Prepare household allocation from the latest effective account snapshots.
 * @role    Read-only evidence projection with per-currency assets and liabilities.
 * @deps    The asset repository's latest-snapshot precedence and shared type vocabulary.
 * @gotcha  Linked investment snapshots already include investment values counted in assets.
 */

import type { InsightsRepository } from "../../infrastructure/db/repositories/insights.repository"
import type { InsightSnapshot } from "@bubo/db/schema"
import type { AssetSnapshotType } from "@bubo/shared/contracts"
import { localDateKey } from "../../domain/voice/voice-entry-rules"
import {
  grouped,
  numberEvidence,
  type AssetSelection,
  type EvidenceSection,
} from "./insight-snapshot"

const ASSET_LABEL = {
  cash: "现金",
  bank: "银行账户",
  wallet: "电子钱包",
  brokerage: "证券账户",
  fund: "基金",
  stock: "股票",
  crypto: "加密资产",
  real_estate: "房产",
  vehicle: "车辆",
  fixed_asset: "固定资产",
  liability: "负债",
  investment: "投资",
  other: "其他资产",
} satisfies Record<AssetSnapshotType, string>

export function householdSnapshot(
  repository: InsightsRepository,
  input: AssetSelection,
  today: Date,
): InsightSnapshot {
  const dateTo = localDateKey(today)
  const selected = new Set(input.accountIds)
  const accounts = repository
    .assetItems()
    .filter((account) => !selected.size || selected.has(account.id))
  const accountIds = new Set(accounts.map((account) => account.id))
  const latest = repository.assetSnapshots(dateTo).filter((row) => accountIds.has(row.assetItemId))
  const sections: EvidenceSection[] = []
  for (const [currency, rows] of grouped(latest, (row) => row.valueCurrency)) {
    const assets = rows.filter((row) => row.assetType !== "liability")
    const liabilities = rows.filter((row) => row.assetType === "liability")
    const assetValue = assets.reduce((sum, row) => sum + Number(row.valueAmount), 0)
    const liabilityValue = liabilities.reduce((sum, row) => sum + Number(row.valueAmount), 0)
    const liquidValue = assets
      .filter(
        (row) => row.assetType === "cash" || row.assetType === "bank" || row.assetType === "wallet",
      )
      .reduce((sum, row) => sum + Number(row.valueAmount), 0)
    sections.push(
      {
        title: "同币种资产概览",
        unit: currency,
        facts: [
          { label: "资产", value: assetValue },
          { label: "已记录负债", value: liabilityValue },
          { label: "净资产", value: assetValue - liabilityValue },
          {
            label: "现金、银行账户与电子钱包",
            value: liquidValue,
            context: "按账户类型归类，实际可取用程度取决于账户本身",
          },
        ],
      },
      {
        title: "资产类型分布",
        unit: currency,
        chart: "breakdown",
        facts: Array.from(
          grouped(assets, (row) => row.assetType),
          ([, items]) => {
            const value = items.reduce((sum, row) => sum + Number(row.valueAmount), 0)
            return {
              label: ASSET_LABEL[items[0].assetType],
              value,
              context:
                assetValue > 0
                  ? `占该币种资产 ${((value / assetValue) * 100).toFixed(1)}%`
                  : undefined,
            }
          },
        ).sort((a, b) => b.value - a.value),
      },
      {
        title: "各账户最新快照",
        unit: currency,
        facts: rows.map((row, index) => ({
          label: `${ASSET_LABEL[row.assetType]} · 账户 ${index + 1}`,
          value: Number(row.valueAmount),
          context: `快照日 ${row.snapshotAt.slice(0, 10)}${row.sourceKind === "system" ? " · 系统估值" : ""}`,
        })),
      },
    )
  }
  return {
    theme: "assets",
    scope: selected.size ? `已选 ${accounts.length} 个账户` : "全部在用账户",
    dateFrom: null,
    dateTo,
    recordCount: latest.length,
    limitations: [
      "每个账户采用截至所选日期的最新快照。账户名称和机构没有包含在发送数据中。",
      "按原币种呈现资产、负债和配置占比。投资的系统快照只作为相应资产账户的快照计入。",
      `${accounts.length - latest.length} 个所选账户没有有效快照。未记录的资产或负债无法估算。`,
    ],
    sections: numberEvidence(sections),
  }
}
