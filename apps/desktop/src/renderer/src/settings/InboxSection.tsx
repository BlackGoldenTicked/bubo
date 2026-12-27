/**
 * @purpose Configure the iCloud Drive (or custom synced folder) mobile capture inbox.
 * @role    Settings section enabling iPhone Shortcuts -> iCloud Drive -> bubo AI parsing.
 * @deps    tRPC inbox.* queries/mutations, Jotai voice-capture atoms, HeroUI Button, and Settings rows.
 * @gotcha  Filesystem scanning and archiving live in the sidecar; this view only invokes tRPC and
 *          native folder picker / Finder reveal bridges.
 */

import { useState } from "react"
import { Button } from "@heroui/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useSetAtom } from "jotai"
import { notify } from "@bubo/ui"
import { trpc } from "@/lib/trpc"
import { pendingInboxCaptureAtom, voiceCaptureOpenAtom } from "@/lib/state/uiAtoms"
import { LinkRow, Row, SettingsGroup, Toggle } from "./components"

function compactPath(path: string): string {
  return path
    .replace(/^\/Users\/[^/]+\/Library\/Mobile Documents\/com~apple~CloudDocs/, "iCloud 云盘")
    .replace(/^\/Users\/[^/]+/, "~")
}

export function InboxSection() {
  const queryClient = useQueryClient()
  const setVoiceOpen = useSetAtom(voiceCaptureOpenAtom)
  const setPendingInbox = useSetAtom(pendingInboxCaptureAtom)
  const [guideOpen, setGuideOpen] = useState(false)

  const statusQuery = useQuery(trpc.inbox.status.queryOptions())
  const status = statusQuery.data

  const invalidate = () => void queryClient.invalidateQueries(trpc.inbox.status.queryFilter())

  const saveSettings = useMutation(
    trpc.inbox.saveSettings.mutationOptions({
      onSuccess: invalidate,
      onError: (error) => {
        notify.error("保存收件箱设置失败", { description: error.message })
      },
    }),
  )

  const markProcessed = useMutation(
    trpc.inbox.markProcessed.mutationOptions({
      onSuccess: () => {
        invalidate()
        notify.success("已归档到 processed 文件夹")
      },
      onError: (error) => {
        notify.error("归档失败", { description: error.message })
      },
    }),
  )

  const createSample = useMutation(
    trpc.inbox.createSample.mutationOptions({
      onSuccess: () => {
        invalidate()
        notify.success("已写入测试记录，可点击「解析并入账」体验")
      },
      onError: (error) => {
        notify.error("写入测试记录失败", { description: error.message })
      },
    }),
  )

  async function handlePickFolder() {
    try {
      const picked = await window.bubo.pickInboxFolder()
      if (!picked) return
      saveSettings.mutate({ dirPath: picked, enabled: true })
    } catch (error) {
      notify.error("选择文件夹失败", {
        description: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async function handleRevealFolder() {
    if (!status?.resolvedDir) return
    try {
      await window.bubo.revealPath(status.resolvedDir)
    } catch (error) {
      notify.error("无法在访达中打开", {
        description: error instanceof Error ? error.message : String(error),
      })
    }
  }

  function handleImportPending() {
    if (!status || status.items.length === 0) return
    setPendingInbox({
      ids: status.items.map((item) => item.id),
      text: status.items.map((item) => item.text).join("\n"),
    })
    setVoiceOpen(true)
  }

  const folderSub = !status
    ? "加载中…"
    : `${compactPath(status.resolvedDir)} · ${
        status.dirExists
          ? "目录已就绪"
          : status.icloudAvailable || status.dirPath
            ? "启用后自动创建"
            : "未检测到 iCloud 云盘，请自选同步目录"
      }`

  const pendingSub =
    !status || status.pendingCount === 0
      ? "暂无待处理文件（支持 .txt / .md / .json / .jsonl）"
      : status.items
          .slice(0, 2)
          .map((item) => item.text.replace(/\s+/g, " ").trim())
          .join(" · ")
          .slice(0, 68)

  return (
    <SettingsGroup title="手机收件箱（iCloud 同步）" icon="import">
      <Row
        first
        label="启用手机收件箱"
        sub="定时监听同步文件夹，手机端通过快捷指令写入后自动提醒入账"
      >
        <Toggle
          on={status?.enabled ?? false}
          onChange={(enabled) => saveSettings.mutate({ enabled })}
          ariaLabel="启用手机收件箱"
        />
      </Row>

      <Row label="同步文件夹" sub={folderSub}>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-[26px] px-2.5 text-[11.5px]"
            isDisabled={saveSettings.isPending}
            onPress={() => void handlePickFolder()}
          >
            选择目录
          </Button>
          {status?.dirPath && (
            <Button
              size="sm"
              variant="ghost"
              className="h-[26px] px-2 text-[11.5px]"
              isDisabled={saveSettings.isPending}
              onPress={() => saveSettings.mutate({ dirPath: null })}
            >
              默认 iCloud
            </Button>
          )}
          {status?.dirExists && (
            <Button
              size="sm"
              variant="ghost"
              className="h-[26px] px-2 text-[11.5px]"
              onPress={() => void handleRevealFolder()}
            >
              打开
            </Button>
          )}
        </div>
      </Row>

      <Row label={`待处理记录${status ? `（${status.pendingCount}）` : ""}`} sub={pendingSub}>
        <div className="flex items-center gap-1.5">
          {status && status.pendingCount > 0 ? (
            <>
              <Button
                size="sm"
                variant="primary"
                className="h-[26px] px-2.5 text-[11.5px]"
                onPress={handleImportPending}
              >
                解析并入账
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-[26px] px-2 text-[11.5px]"
                isDisabled={markProcessed.isPending}
                onPress={() => markProcessed.mutate({ ids: status.items.map((item) => item.id) })}
              >
                忽略
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-[26px] px-2.5 text-[11.5px]"
                isDisabled={statusQuery.isFetching}
                onPress={() => void statusQuery.refetch()}
              >
                立即扫描
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-[26px] px-2 text-[11.5px]"
                isDisabled={createSample.isPending}
                onPress={() => createSample.mutate()}
              >
                写入测试
              </Button>
            </>
          )}
        </div>
      </Row>

      <LinkRow
        note={guideOpen ? "收起" : "3 步完成配置"}
        onClick={() => setGuideOpen((value) => !value)}
      >
        iPhone 快捷指令配置方法
      </LinkRow>

      {guideOpen && (
        <div className="border-t border-[var(--hair-3)] py-3 text-[12px] leading-[1.7] text-[var(--ink-3)]">
          <ol className="list-decimal space-y-1.5 pl-4">
            <li>
              在 iPhone 打开「快捷指令」App，新建指令（如{" "}
              <span className="font-medium text-[var(--ink)]">bubo 记一笔</span>
              ），可添加到桌面或锁屏小组件。
            </li>
            <li>
              添加操作 <span className="font-medium text-[var(--ink)]">「听写文本」</span>（或{" "}
              <span className="font-medium text-[var(--ink)]">「要求输入」</span>
              ），说出或输入例如{" "}
              <code className="rounded bg-[var(--surface-2)] px-1 py-0.5 text-[11px]">
                午饭麻辣烫 38.5
              </code>
              。
            </li>
            <li>
              添加操作 <span className="font-medium text-[var(--ink)]">「保存文件」</span>
              ：取消勾选「询问存储位置」，服务选{" "}
              <span className="font-medium text-[var(--ink)]">iCloud 云盘</span>，子路径填{" "}
              <code className="rounded bg-[var(--surface-2)] px-1 py-0.5 text-[11px]">
                bubo-inbox/
              </code>
              （如自定义了同步目录则存到对应目录）。
            </li>
          </ol>
          <div className="mt-2 text-[11px] text-[var(--ink-4)]">
            同步到 Mac 后，bubo 会自动发现新文件并提醒；确认入账后原文件会归档到{" "}
            <code className="rounded bg-[var(--surface-2)] px-1 py-0.5 text-[10.5px]">
              processed/
            </code>{" "}
            子目录。
          </div>
        </div>
      )}
    </SettingsGroup>
  )
}
