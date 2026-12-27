/**
 * @purpose Define the runtime-neutral iCloud/folder inbox contract exposed over tRPC.
 * @role    Service boundary between the tRPC router and the sidecar filesystem inbox scanner.
 * @deps    @bubo/shared Result type.
 * @gotcha  Keep filesystem access inside the sidecar implementation, never in renderer code.
 */

import type { Result } from "@bubo/shared"

export interface InboxItem {
  /** Stable identifier derived from the filename inside the inbox directory. */
  id: string
  /** Original filename inside the inbox directory. */
  fileName: string
  /** Extracted natural-language text ready for bubo's AI intent parser. */
  text: string
  /** ISO timestamp from file metadata or payload `capturedAt`. */
  capturedAt: string
  /** Optional source label (e.g. "ios-shortcut" or "text"). */
  source: string
}

export interface InboxStatusSnapshot {
  enabled: boolean
  /** Custom user-chosen directory path, or null when following the default iCloud Drive folder. */
  dirPath: string | null
  /** Effective folder path currently scanned. */
  resolvedDir: string
  /** Default iCloud Drive inbox path on macOS. */
  defaultDir: string
  /** Whether the macOS iCloud Drive root directory exists on this machine. */
  icloudAvailable: boolean
  /** Whether `resolvedDir` currently exists on disk. */
  dirExists: boolean
  pendingCount: number
  items: InboxItem[]
}

export interface SaveInboxSettingsInput {
  enabled?: boolean
  /** Pass null to reset back to the default iCloud Drive folder. */
  dirPath?: string | null
}

export interface InboxIdsInput {
  ids: string[]
}

export interface InboxService {
  getStatus(): InboxStatusSnapshot
  saveSettings(input: SaveInboxSettingsInput): Result<InboxStatusSnapshot>
  markProcessed(input: InboxIdsInput): Result<InboxStatusSnapshot>
  createSample(): Result<InboxStatusSnapshot>
}
