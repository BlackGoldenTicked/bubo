/**
 * @purpose Watch/scan an iCloud Drive (or custom synced) folder for mobile quick-capture files.
 * @role    Sidecar filesystem service for Scheme 1 (iPhone Shortcuts -> iCloud Drive -> bubo).
 * @deps    Node fs/os/path and the shared InboxService contract.
 * @gotcha  Ignores hidden files (including undownloaded `.icloud` placeholders) and subdirectories
 *          such as `processed/`. Processed files are moved to `processed/` instead of deleted.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, extname, join } from "node:path"

import type { Result } from "@bubo/shared"
import type {
  InboxIdsInput,
  InboxItem,
  InboxService,
  InboxStatusSnapshot,
  SaveInboxSettingsInput,
} from "../main/trpc/inbox-service"

export const INBOX_SETTINGS_FILE = "bubo-inbox.json"
export const INBOX_FOLDER_NAME = "bubo-inbox"
const PROCESSED_DIR_NAME = "processed"
const SUPPORTED_EXTENSIONS = new Set([".txt", ".md", ".json", ".jsonl"])
const MAX_FILE_BYTES = 256 * 1024

interface StoredInboxSettings {
  enabled: boolean
  dirPath: string | null
}

export interface SidecarInboxServiceOptions {
  userDataDir: string
  /** Override iCloud Drive root for deterministic unit tests. */
  icloudDriveRoot?: string
}

function defaultIcloudDriveRoot(): string {
  return join(homedir(), "Library", "Mobile Documents", "com~apple~CloudDocs")
}

function fail<T = never>(message: string): Result<T> {
  return { success: false, error: message }
}

/**
 * Parse a single inbox file into one text block + metadata.
 * Accepts `.txt` / `.md` plain text, `.json` (`{ text }` or array), and `.jsonl` lines.
 */
export function parseInboxFileContent(
  fileName: string,
  raw: string,
  fallbackIso: string,
): Omit<InboxItem, "id" | "fileName"> | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const ext = extname(fileName).toLowerCase()
  if (ext === ".json") {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      const extracted = extractJsonEntries(parsed, fallbackIso)
      if (extracted) return extracted
    } catch {
      // Fall through to plain text so malformed JSON from a shortcut is not silently lost.
    }
  }

  if (ext === ".jsonl") {
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    const texts: string[] = []
    let capturedAt = fallbackIso
    let source = "ios-shortcut"
    for (const line of lines) {
      try {
        const obj = JSON.parse(line) as Record<string, unknown>
        const text = pickText(obj)
        if (text) {
          texts.push(text)
          if (typeof obj.capturedAt === "string" && obj.capturedAt.trim()) {
            capturedAt = obj.capturedAt.trim()
          }
          if (typeof obj.source === "string" && obj.source.trim()) {
            source = obj.source.trim()
          }
          continue
        }
      } catch {
        // Plain text line inside .jsonl
      }
      texts.push(line)
    }
    if (texts.length === 0) return null
    return { text: texts.join("\n"), capturedAt, source }
  }

  return { text: trimmed, capturedAt: fallbackIso, source: "text" }
}

function pickText(obj: Record<string, unknown>): string | null {
  for (const key of ["text", "content", "message", "note", "transcript"]) {
    const value = obj[key]
    if (typeof value === "string" && value.trim().length > 0) return value.trim()
  }
  return null
}

function extractJsonEntries(
  parsed: unknown,
  fallbackIso: string,
): Omit<InboxItem, "id" | "fileName"> | null {
  if (typeof parsed === "string" && parsed.trim()) {
    return { text: parsed.trim(), capturedAt: fallbackIso, source: "ios-shortcut" }
  }
  if (Array.isArray(parsed)) {
    const parts: string[] = []
    let capturedAt = fallbackIso
    let source = "ios-shortcut"
    for (const entry of parsed) {
      if (typeof entry === "string" && entry.trim()) {
        parts.push(entry.trim())
      } else if (entry && typeof entry === "object") {
        const record = entry as Record<string, unknown>
        const text = pickText(record)
        if (text) parts.push(text)
        if (typeof record.capturedAt === "string" && record.capturedAt.trim()) {
          capturedAt = record.capturedAt.trim()
        }
        if (typeof record.source === "string" && record.source.trim()) {
          source = record.source.trim()
        }
      }
    }
    return parts.length > 0 ? { text: parts.join("\n"), capturedAt, source } : null
  }
  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>
    const text = pickText(record)
    if (!text) return null
    const capturedAt =
      typeof record.capturedAt === "string" && record.capturedAt.trim()
        ? record.capturedAt.trim()
        : fallbackIso
    const source =
      typeof record.source === "string" && record.source.trim()
        ? record.source.trim()
        : "ios-shortcut"
    return { text, capturedAt, source }
  }
  return null
}

export class SidecarInboxService implements InboxService {
  private readonly settingsPath: string
  private readonly icloudRoot: string

  constructor(options: SidecarInboxServiceOptions) {
    this.settingsPath = join(options.userDataDir, INBOX_SETTINGS_FILE)
    this.icloudRoot = options.icloudDriveRoot ?? defaultIcloudDriveRoot()
  }

  private defaultDir(): string {
    return join(this.icloudRoot, INBOX_FOLDER_NAME)
  }

  private readSettings(): StoredInboxSettings {
    if (!existsSync(this.settingsPath)) {
      return { enabled: false, dirPath: null }
    }
    try {
      const raw = JSON.parse(readFileSync(this.settingsPath, "utf8")) as Record<string, unknown>
      const dirPath =
        typeof raw.dirPath === "string" && raw.dirPath.trim().length > 0 ? raw.dirPath.trim() : null
      return {
        enabled: raw.enabled === true,
        dirPath,
      }
    } catch (error) {
      console.error("[bubo-sidecar] Failed to read inbox settings, using defaults", error)
      return { enabled: false, dirPath: null }
    }
  }

  private writeSettings(settings: StoredInboxSettings): void {
    mkdirSync(dirname(this.settingsPath), { recursive: true })
    writeFileSync(this.settingsPath, `${JSON.stringify(settings, null, 2)}\n`)
  }

  private resolvedDir(settings: StoredInboxSettings): string {
    return settings.dirPath ?? this.defaultDir()
  }

  private scanDir(dir: string): InboxItem[] {
    if (!existsSync(dir)) return []
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch (error) {
      console.error("[bubo-sidecar] Failed to read inbox directory", dir, error)
      return []
    }

    const items: InboxItem[] = []
    for (const fileName of entries) {
      // Skip dotfiles (including macOS `.DS_Store` and undownloaded `.xxx.icloud` stubs).
      if (fileName.startsWith(".")) continue
      const ext = extname(fileName).toLowerCase()
      if (!SUPPORTED_EXTENSIONS.has(ext)) continue

      const fullPath = join(dir, fileName)
      try {
        const stats = statSync(fullPath)
        if (!stats.isFile() || stats.size === 0 || stats.size > MAX_FILE_BYTES) continue
        const raw = readFileSync(fullPath, "utf8")
        const parsed = parseInboxFileContent(fileName, raw, stats.mtime.toISOString())
        if (!parsed) continue
        items.push({
          id: fileName,
          fileName,
          ...parsed,
        })
      } catch (error) {
        console.error("[bubo-sidecar] Failed to read inbox file", fullPath, error)
      }
    }

    return items.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
  }

  getStatus(): InboxStatusSnapshot {
    const settings = this.readSettings()
    const defaultDir = this.defaultDir()
    const resolvedDir = this.resolvedDir(settings)
    const icloudAvailable = existsSync(this.icloudRoot)
    const dirExists = existsSync(resolvedDir)
    const items = dirExists ? this.scanDir(resolvedDir) : []
    return {
      enabled: settings.enabled,
      dirPath: settings.dirPath,
      resolvedDir,
      defaultDir,
      icloudAvailable,
      dirExists,
      pendingCount: items.length,
      items,
    }
  }

  saveSettings(input: SaveInboxSettingsInput): Result<InboxStatusSnapshot> {
    try {
      const current = this.readSettings()
      const next: StoredInboxSettings = {
        enabled: input.enabled ?? current.enabled,
        dirPath:
          input.dirPath === undefined
            ? current.dirPath
            : input.dirPath && input.dirPath.trim().length > 0
              ? input.dirPath.trim()
              : null,
      }

      const targetDir = this.resolvedDir(next)
      // When enabling, ensure the inbox folder exists if its parent (e.g. iCloud Drive) is ready.
      if (next.enabled && !existsSync(targetDir)) {
        const parent = dirname(targetDir)
        if (existsSync(parent)) {
          mkdirSync(targetDir, { recursive: true })
        }
      }

      this.writeSettings(next)
      return { success: true, data: this.getStatus() }
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error))
    }
  }

  markProcessed(input: InboxIdsInput): Result<InboxStatusSnapshot> {
    try {
      const settings = this.readSettings()
      const dir = this.resolvedDir(settings)
      if (!existsSync(dir)) return { success: true, data: this.getStatus() }

      const processedDir = join(dir, PROCESSED_DIR_NAME)
      mkdirSync(processedDir, { recursive: true })

      const stamp = new Date().toISOString().replace(/[:.]/g, "-")
      for (const id of input.ids ?? []) {
        // Guard against path traversal: only plain basenames inside `dir` are allowed.
        const safeName = basename(id)
        if (!safeName || safeName !== id || safeName.startsWith(".")) continue
        const sourcePath = join(dir, safeName)
        if (!existsSync(sourcePath)) continue
        let destPath = join(processedDir, safeName)
        if (existsSync(destPath)) {
          const ext = extname(safeName)
          const stem = safeName.slice(0, safeName.length - ext.length)
          destPath = join(processedDir, `${stem}-${stamp}${ext}`)
        }
        renameSync(sourcePath, destPath)
      }

      return { success: true, data: this.getStatus() }
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error))
    }
  }

  createSample(): Result<InboxStatusSnapshot> {
    try {
      const settings = this.readSettings()
      const dir = this.resolvedDir(settings)
      const parent = dirname(dir)
      if (!existsSync(dir)) {
        if (!existsSync(parent)) {
          return fail("收件箱所在的上级目录不存在，请先开启 iCloud 云盘或选择一个本地同步文件夹")
        }
        mkdirSync(dir, { recursive: true })
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, "-")
      const samplePath = join(dir, `sample-${stamp}.txt`)
      writeFileSync(samplePath, "午饭麻辣烫 38.5\n咖啡 28\n")
      return { success: true, data: this.getStatus() }
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error))
    }
  }
}
