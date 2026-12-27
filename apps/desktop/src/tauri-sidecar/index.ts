/**
 * @purpose Host bubo's existing tRPC and SQLite stack as a long-lived Tauri sidecar.
 * @role    Newline-delimited JSON process boundary behind narrow Rust commands.
 * @deps    Node readline, the runtime-neutral tRPC transport, and TauriLedgerStore.
 * @gotcha  Stdout is protocol-only; diagnostics must be written to stderr.
 */

import { createInterface } from "node:readline"

import { createDesktopTrpcHandler, type DesktopTrpcRequest } from "../main/trpc/transport"
import { CardImageStore } from "./card-image-store"
import { SidecarCardService } from "./card-service"
import { SidecarInboxService } from "./inbox-service"
import { TauriLedgerStore } from "./ledger-store"
import { SidecarVoiceService } from "./voice-service"
import { VoiceTraceLog } from "./voice-trace-log"
import { VoiceSettingsStore } from "./voice-settings-store"

type SidecarRequest = {
  id: number
  action:
    | "trpc"
    | "databasePath"
    | "databaseExists"
    | "drainLedgerChanges"
    | "importLedger"
    | "ledgerPath"
  payload?: unknown
}

type SidecarResponse =
  | { id: number; ok: true; data: unknown }
  | { id: number; ok: false; error: { message: string } }

function requiredEnvironment(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing required sidecar environment: ${name}`)
  return value
}

function writeProtocol(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`)
}

function serializeError(error: unknown): { message: string } {
  return { message: error instanceof Error ? error.message : String(error) }
}

function requiredStringPayload(request: SidecarRequest): string {
  if (typeof request.payload !== "string" || request.payload.length === 0) {
    throw new Error(`${request.action} requires a non-empty string payload`)
  }
  return request.payload
}

async function main(): Promise<void> {
  const ledgerStore = new TauriLedgerStore({
    userDataDir: requiredEnvironment("BUBO_SIDECAR_USER_DATA_DIR"),
    migrationsDir: requiredEnvironment("BUBO_SIDECAR_MIGRATIONS_DIR"),
    resourcesDir: requiredEnvironment("BUBO_SIDECAR_RESOURCES_DIR"),
  })
  await ledgerStore.init()

  const settings = new VoiceSettingsStore(requiredEnvironment("BUBO_SIDECAR_USER_DATA_DIR"))
  const voice = new SidecarVoiceService({
    settings,
    getApi: () => ledgerStore.getApi(),
    trace: new VoiceTraceLog(requiredEnvironment("BUBO_SIDECAR_USER_DATA_DIR")),
  })

  const cards = new SidecarCardService({
    images: new CardImageStore({ userDataDir: requiredEnvironment("BUBO_SIDECAR_USER_DATA_DIR") }),
    getApi: () => ledgerStore.getApi(),
  })

  const inbox = new SidecarInboxService({
    userDataDir: requiredEnvironment("BUBO_SIDECAR_USER_DATA_DIR"),
  })

  const handleTrpc = createDesktopTrpcHandler(
    () => ({
      api: ledgerStore.getApi(),
      ledgers: ledgerStore,
      voice,
      cards,
      inbox,
      insights: ledgerStore.getInsights(),
      startInsight: (input) => ledgerStore.startInsight(input, settings.read().llm.apiKey),
    }),
    "sidecar",
  )
  writeProtocol({ kind: "ready" })

  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  for await (const line of lines) {
    let request: SidecarRequest
    try {
      request = JSON.parse(line) as SidecarRequest
    } catch (error) {
      console.error("[bubo-sidecar] Invalid JSON request", error)
      continue
    }

    let response: SidecarResponse
    try {
      let data: unknown
      switch (request.action) {
        case "trpc":
          data = await handleTrpc(request.payload as DesktopTrpcRequest)
          break
        case "databasePath":
          data = ledgerStore.getActiveFilePath()
          break
        case "databaseExists":
          data = ledgerStore.databaseExists()
          break
        case "drainLedgerChanges":
          data = ledgerStore.drainLedgerChanges()
          break
        case "importLedger":
          data = ledgerStore.importFromPath(requiredStringPayload(request))
          break
        case "ledgerPath":
          data = ledgerStore.ledgerPath(requiredStringPayload(request))
          break
      }
      response = { id: request.id, ok: true, data }
    } catch (error) {
      response = { id: request.id, ok: false, error: serializeError(error) }
    }
    writeProtocol(response)
  }

  ledgerStore.close()
}

void main().catch((error) => {
  writeProtocol({ kind: "fatal", error: serializeError(error) })
  process.exitCode = 1
})
