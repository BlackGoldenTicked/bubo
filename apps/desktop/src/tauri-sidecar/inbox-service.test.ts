/**
 * @purpose Verify iCloud/folder inbox scanning, multi-format parsing, and archiving behavior.
 * @role    Unit tests for SidecarInboxService.
 * @deps    Vitest, Node fs/os/path, and SidecarInboxService.
 * @gotcha  Uses isolated temp directories so tests never touch real iCloud Drive files.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { parseInboxFileContent, SidecarInboxService } from "./inbox-service"

describe("parseInboxFileContent", () => {
  const fallback = "2026-12-15T10:00:00.000Z"

  it("parses plain text, JSON objects, JSON arrays, and JSONL files", () => {
    expect(parseInboxFileContent("a.txt", "  午饭 38.5  ", fallback)).toEqual({
      text: "午饭 38.5",
      capturedAt: fallback,
      source: "text",
    })

    expect(
      parseInboxFileContent(
        "b.json",
        JSON.stringify({
          text: "打车 26",
          capturedAt: "2026-12-15T12:00:00Z",
          source: "ios-shortcut",
        }),
        fallback,
      ),
    ).toEqual({
      text: "打车 26",
      capturedAt: "2026-12-15T12:00:00Z",
      source: "ios-shortcut",
    })

    expect(
      parseInboxFileContent(
        "c.jsonl",
        '{"text":"早饭 12"}\n{"content":"咖啡 28"}\n地铁 5\n',
        fallback,
      )?.text,
    ).toBe("早饭 12\n咖啡 28\n地铁 5")
  })
})

describe("SidecarInboxService", () => {
  let root: string
  let userDataDir: string
  let icloudRoot: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "bubo-inbox-test-"))
    userDataDir = join(root, "user-data")
    icloudRoot = join(root, "icloud")
    mkdirSync(userDataDir, { recursive: true })
    mkdirSync(icloudRoot, { recursive: true })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it("creates the default iCloud folder on enable, ignores dotfiles, and archives processed items", () => {
    const service = new SidecarInboxService({ userDataDir, icloudDriveRoot: icloudRoot })

    const initial = service.getStatus()
    expect(initial.enabled).toBe(false)
    expect(initial.icloudAvailable).toBe(true)
    expect(initial.pendingCount).toBe(0)

    const enabled = service.saveSettings({ enabled: true })
    expect(enabled.success).toBe(true)
    if (!enabled.success) return
    expect(enabled.data.dirExists).toBe(true)

    const inboxDir = enabled.data.resolvedDir
    writeFileSync(join(inboxDir, ".hidden.txt"), "should ignore")
    writeFileSync(join(inboxDir, ".2026.txt.icloud"), "placeholder")
    writeFileSync(join(inboxDir, "note.txt"), "午饭麻辣烫 38.5")
    writeFileSync(join(inboxDir, "entry.json"), JSON.stringify({ text: "咖啡 28" }))

    const status = service.getStatus()
    expect(status.pendingCount).toBe(2)
    expect(status.items.map((item) => item.fileName).sort()).toEqual(["entry.json", "note.txt"])

    const archived = service.markProcessed({ ids: ["note.txt", "../escape.txt"] })
    expect(archived.success).toBe(true)
    if (!archived.success) return
    expect(archived.data.pendingCount).toBe(1)
    expect(existsSync(join(inboxDir, "processed", "note.txt"))).toBe(true)
  })
})
