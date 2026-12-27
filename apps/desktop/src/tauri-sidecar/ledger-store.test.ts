/**
 * @purpose Verify the Tauri sidecar reuses bubo's data API and local refresh protocol.
 * @role    Integration regression for isolated SQLite, tRPC reads/writes, and CLI refresh hints.
 * @deps    Vitest, Node sockets, shared IPC/tRPC contracts, and TauriLedgerStore.
 * @gotcha  Run through Node 22 so better-sqlite3 matches the packaged sidecar ABI.
 */

import { randomUUID } from "node:crypto"
import { mkdtempSync, mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"
import { resolveInsight } from "@bubo/api"
import type { LedgerChangeEvent } from "@bubo/shared/ipc"

import { createDesktopTrpcHandler } from "../main/trpc/transport"
import { TauriLedgerStore } from "./ledger-store"
import { SidecarCardService } from "./card-service"
import { SidecarInboxService } from "./inbox-service"
import { CardImageStore } from "./card-image-store"
import { SidecarVoiceService } from "./voice-service"
import { VoiceSettingsStore } from "./voice-settings-store"

vi.mock("@bubo/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@bubo/api")>()),
  resolveInsight: vi.fn(),
}))

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("TauriLedgerStore", () => {
  it("serves existing tRPC reads and writes through one isolated SQLite ledger", async () => {
    const root = mkdtempSync(join(tmpdir(), "bubo-tauri-sidecar-test-"))
    temporaryDirectories.push(root)
    const resourcesDir = join(root, "resources")
    mkdirSync(resourcesDir)
    let emitLedgerChange: ((event: LedgerChangeEvent & { receivedAt: string }) => void) | null =
      null

    const store = new TauriLedgerStore({
      userDataDir: join(root, "user-data"),
      migrationsDir: resolve(import.meta.dirname, "../../../../packages/db/migrations"),
      resourcesDir,
      backgroundMaintenance: false,
      ledgerChangeServerStarter: async (options) => {
        emitLedgerChange = options.onLedgerChanged
        return null
      },
    })
    try {
      await store.init()

      expect(store.databaseExists()).toBe(true)
      expect(store.getActive()).toMatchObject({ name: "我的账本", isDemo: false })

      const request = createDesktopTrpcHandler(
        () => ({
          api: store.getApi(),
          insights: store.getInsights(),
          startInsight: (input) => store.startInsight(input, ""),
          ledgers: store,
          voice: new SidecarVoiceService({
            settings: new VoiceSettingsStore(join(root, "user-data")),
            getApi: () => store.getApi(),
          }),
          cards: new SidecarCardService({
            images: new CardImageStore({ userDataDir: join(root, "user-data") }),
            getApi: () => store.getApi(),
          }),
          inbox: new SidecarInboxService({ userDataDir: join(root, "user-data") }),
        }),
        "test-sidecar",
      )
      const created = await request({
        type: "mutation",
        path: "reference.createCategory",
        input: { name: "Tauri Bridge Test", categoryKind: "expense" },
      })
      expect(created.ok).toBe(true)

      const listed = await request({
        type: "query",
        path: "reference.categories",
        input: { categoryKind: "expense" },
      })
      expect(listed.ok).toBe(true)
      if (listed.ok) {
        expect(listed.data).toEqual(
          expect.arrayContaining([expect.objectContaining({ name: "Tauri Bridge Test" })]),
        )
      }

      const account = await request({
        type: "mutation",
        path: "assets.createItem",
        input: { name: "华泰证券账户", assetType: "brokerage", defaultCurrency: "CNY" },
      })
      expect(account.ok).toBe(true)
      const accountId =
        account.ok && account.data != null && typeof account.data === "object"
          ? (account.data as { id: string | number }).id
          : null
      expect(accountId).not.toBeNull()

      const position = await request({
        type: "mutation",
        path: "investments.createPosition",
        input: {
          assetItemId: accountId,
          symbol: "600519",
          name: "贵州茅台",
          instrumentKind: "stock",
          currency: "CNY",
          initialQuantity: "10",
          initialPrice: "1580.00",
          initialFeeAmount: "5.00",
          initialExecutedAt: "2026-09-01T02:00:00.000Z",
        },
      })
      expect(position.ok).toBe(true)

      const quote = await request({
        type: "mutation",
        path: "investments.recordQuote",
        input: { symbol: "600519", price: "1690.00", currency: "CNY" },
      })
      expect(quote.ok).toBe(true)

      const positions = await request({
        type: "query",
        path: "investments.positions",
        input: {},
      })
      expect(positions.ok).toBe(true)
      if (positions.ok) {
        expect(positions.data).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ symbol: "600519", quantity: "10", lastPrice: "1690.00" }),
          ]),
        )
      }

      const contract = await request({
        type: "mutation",
        path: "contracts.createPosition",
        input: {
          symbol: "BTCUSD",
          side: "long",
          leverageBps: 100_000,
          quantity: "0.5",
          entryPrice: "60000",
          markPrice: "64500",
        },
      })
      expect(contract.ok).toBe(true)

      const contracts = await request({
        type: "query",
        path: "contracts.positions",
        input: {},
      })
      expect(contracts.ok).toBe(true)
      if (contracts.ok) {
        expect(contracts.data).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ symbol: "BTCUSD", side: "long", status: "open" }),
          ]),
        )
      }

      const dbPath = store.getActiveFilePath()!
      const event: LedgerChangeEvent = {
        type: "ledger.changed",
        dbPath,
        source: "bubo-cli",
        command: "tauri-sidecar-test",
        pid: process.pid,
        changedAt: new Date().toISOString(),
      }
      expect(emitLedgerChange).not.toBeNull()
      emitLedgerChange!({ ...event, receivedAt: new Date().toISOString() })
      expect(store.drainLedgerChanges()).toEqual([
        expect.objectContaining({ command: "tauri-sidecar-test", dbPath }),
      ])
    } finally {
      store.close()
    }
  })
})

it("keeps a completed background interpretation with its originating ledger", async () => {
  const root = mkdtempSync(join(tmpdir(), "bubo-insight-sidecar-test-"))
  temporaryDirectories.push(root)
  const resourcesDir = join(root, "resources")
  mkdirSync(resourcesDir)
  const store = new TauriLedgerStore({
    userDataDir: join(root, "user-data"),
    migrationsDir: resolve(import.meta.dirname, "../../../../packages/db/migrations"),
    resourcesDir,
    backgroundMaintenance: false,
    ledgerChangeServerStarter: async () => null,
  })
  try {
    await store.init()
    const origin = store.getActive().id
    const alternate = await store.create("验收账本")
    const now = new Date()
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-")
    const added = await store.getApi().createCashflowEvent({
      eventDate: date,
      amount: "28",
      direction: "out",
      flowKind: "expense",
    })
    expect(added.success).toBe(true)
    const selection = { theme: "consumption", months: 1, categoryId: null } satisfies Parameters<
      ReturnType<typeof store.getInsights>["preview"]
    >[0]
    const preview = await store.getInsights().preview(selection)
    const id = randomUUID()
    type Outcome = Awaited<ReturnType<typeof resolveInsight>>
    let finish: (outcome: Outcome) => void = () => {
      throw new Error("model request was not initialized")
    }
    const promise = new Promise<Outcome>((resolveRequest) => {
      finish = resolveRequest
    })
    let push = (_delta: Parameters<NonNullable<Parameters<typeof resolveInsight>[3]>>[0]) => {}
    vi.mocked(resolveInsight).mockImplementationOnce((_key, _snapshot, _request, onDelta) => {
      if (onDelta) push = onDelta
      return promise
    })
    const started = await store.startInsight(
      { id, selection, fingerprint: preview.fingerprint },
      "fixture",
    )
    expect(started).toMatchObject({ id, status: "running" })
    push({ kind: "reasoning", text: "正在检查数据" })
    expect(store.getInsights().get(id)?.progress?.reasoning).toBe("正在检查数据")

    store.switchTo(alternate.id)
    push({ kind: "content", text: '{"summary":"有一笔消费' })
    expect(store.getInsights().get(id)).toBeNull()
    store.switchTo(origin)
    expect(store.getInsights().get(id)?.progress?.content).toBe('{"summary":"有一笔消费')
    store.switchTo(alternate.id)
    finish({
      status: "completed",
      report: {
        summary: "一次已记录的消费",
        findings: [
          {
            title: "本期支出",
            observation: "一笔支出",
            interpretation: "样本较少",
            limitation: "缺少比较",
            evidence: ["E1.1"],
          },
        ],
        suggestions: [{ action: "继续观察", finding: 0 }],
      },
    })
    await promise
    expect(store.getInsights().get(id)).toBeNull()
    store.switchTo(origin)
    expect(store.getInsights().get(id)?.progress).toBeUndefined()
    expect(store.getInsights().get(id)).toMatchObject({
      id,
      status: "completed",
      snapshot: preview.snapshot,
    })
  } finally {
    store.close()
  }
})
