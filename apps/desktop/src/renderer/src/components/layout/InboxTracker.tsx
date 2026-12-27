/**
 * @purpose Poll the user's iCloud/synced mobile inbox and notify when new phone captures arrive.
 * @role    Root-level inbox sensor mounted once in the main desktop shell.
 * @deps    TanStack Query, tRPC inbox.status, Jotai capture atoms, and shared toast UI.
 * @gotcha  Only alerts when the user has enabled the inbox in Settings and new file IDs appear.
 */

import { useEffect, useRef } from "react"
import { useQuery } from "@tanstack/react-query"
import { useSetAtom } from "jotai"
import { notify } from "@bubo/ui"
import { trpc } from "@/lib/trpc"
import { pendingInboxCaptureAtom, voiceCaptureOpenAtom } from "@/lib/state/uiAtoms"

const INBOX_TOAST_ID = "bubo-mobile-inbox"
const INBOX_POLL_MS = 15_000

export function InboxTracker() {
  const setVoiceOpen = useSetAtom(voiceCaptureOpenAtom)
  const setPendingInboxCapture = useSetAtom(pendingInboxCaptureAtom)
  const notifiedIdsRef = useRef<Set<string>>(new Set())

  const statusQuery = useQuery({
    ...trpc.inbox.status.queryOptions(),
    refetchInterval: INBOX_POLL_MS,
    refetchOnWindowFocus: true,
  })

  const data = statusQuery.data

  useEffect(() => {
    if (!data?.enabled) {
      notifiedIdsRef.current.clear()
      return
    }
    const items = data.items
    if (items.length === 0) {
      notifiedIdsRef.current.clear()
      return
    }

    const hasNew = items.some((item) => !notifiedIdsRef.current.has(item.id))
    if (!hasNew) return
    for (const item of items) notifiedIdsRef.current.add(item.id)

    const preview = items
      .map((item) => item.text.replace(/\s+/g, " ").trim())
      .join(" · ")
      .slice(0, 72)

    notify.action(`收到 ${items.length} 条手机记账`, {
      id: INBOX_TOAST_ID,
      description: preview || "点击立即通过 AI 解析并确认入账",
      actionLabel: "解析并入账",
      onAction: () => {
        setPendingInboxCapture({
          ids: items.map((item) => item.id),
          text: items.map((item) => item.text).join("\n"),
        })
        setVoiceOpen(true)
      },
    })
  }, [data, setPendingInboxCapture, setVoiceOpen])

  return null
}
