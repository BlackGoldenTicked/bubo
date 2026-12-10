/**
 * @purpose Let users review consented financial data and reopen past AI reports.
 * @role    Desktop controller for input selection, generation, and report history.
 * @deps    TanStack Query, bubo primitives, and the typed insights router.
 * @gotcha  Menus only select data. Only an explicit generation action sends it to DeepSeek.
 */

import { useLayoutEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Button, Segmented, Select } from "@bubo/ui"
import { trpc, type RouterInputs } from "@/lib/trpc"
import { QueryState } from "@/components/ui/QueryState"
import { InsightLive } from "./InsightLive"
import { useConfirm } from "@/components/ui/ConfirmModal"
import {
  InsightInput,
  ReportReview,
  THEME_LABEL,
  insightDates,
  type InsightRun,
} from "./InsightReport"

const RANGES = [
  { key: "1", label: "最近 1 个月" },
  { key: "3", label: "最近 1 个季度" },
  { key: "6", label: "最近半年" },
]
const MODEL = "DeepSeek V4.1 Flash"
const STATUS = {
  running: "正在生成",
  interrupted: "生成中断",
  failed: "生成失败",
  completed: "已生成",
}

type Selection = RouterInputs["insights"]["preview"]
type Theme = Selection["theme"]

const THEMES: Array<{ key: Theme; label: string }> = [
  { key: "consumption", label: THEME_LABEL.consumption },
  { key: "investment", label: THEME_LABEL.investment },
  { key: "assets", label: THEME_LABEL.assets },
]
const MARKETS = [
  { key: "all", label: "现货与合约" },
  { key: "spot", label: "仅现货" },
  { key: "contracts", label: "仅合约" },
]

function NewInsight({ generate }: { generate: ReturnType<typeof useGenerate> }) {
  const [theme, setTheme] = useState<Theme>("consumption")
  const [months, setMonths] = useState<1 | 3 | 6>(1)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [market, setMarket] = useState<"all" | "spot" | "contracts">("all")
  const [accountIds, setAccountIds] = useState<string[]>([])
  const [preview, setPreview] = useState(false)
  const categories = useQuery(
    trpc.reference.categories.queryOptions(
      { categoryKind: "expense", includeArchived: true },
      { enabled: theme === "consumption" },
    ),
  )
  const accounts = useQuery(trpc.assets.items.queryOptions({}, { enabled: theme === "assets" }))
  const selection: Selection =
    theme === "consumption"
      ? { theme, months, categoryId }
      : theme === "investment"
        ? { theme, months, market }
        : { theme, accountIds }

  function changeSelection() {
    setPreview(false)
    generate.reset()
  }

  return (
    <section className="insight-panel">
      <h2>选择解读主题</h2>
      <fieldset className="insight-selection" disabled={generate.isPending}>
        <Segmented
          options={THEMES}
          value={theme}
          aria-label="解读主题"
          onChange={(key) => {
            setTheme(key === "investment" || key === "assets" ? key : "consumption")
            changeSelection()
          }}
        />
        <div className="insight-fields">
          {theme !== "assets" && (
            <div className="insight-field">
              <span>时间范围</span>
              <Segmented
                options={RANGES}
                value={String(months)}
                aria-label="时间范围"
                onChange={(key) => {
                  setMonths(key === "6" ? 6 : key === "3" ? 3 : 1)
                  changeSelection()
                }}
              />
            </div>
          )}
          {theme === "consumption" && (
            <div className="insight-field">
              <span>消费分类</span>
              <QueryState query={categories} skeletonRows={1}>
                <Select
                  aria-label="消费分类"
                  value={categoryId ?? "all"}
                  onChange={(key) => {
                    setCategoryId(key === "all" ? null : key)
                    changeSelection()
                  }}
                  options={[
                    { key: "all", label: "全部分类" },
                    ...(categories.data ?? []).map((category) => ({
                      key: String(category.id),
                      label: category.archived ? `${category.name}（已归档）` : category.name,
                    })),
                  ]}
                />
              </QueryState>
            </div>
          )}
          {theme === "investment" && (
            <div className="insight-field">
              <span>投资类型</span>
              <Select
                aria-label="投资类型"
                options={MARKETS}
                value={market}
                onChange={(key) => {
                  setMarket(key === "spot" || key === "contracts" ? key : "all")
                  changeSelection()
                }}
              />
            </div>
          )}
          {theme === "assets" && (
            <div className="insight-field">
              <span>账户范围 · 最新有效快照</span>
              <QueryState query={accounts} skeletonRows={1}>
                <Select
                  aria-label="选择资产账户"
                  selectionMode="multiple"
                  value={accountIds}
                  placeholder="全部在用账户"
                  onChange={(ids) => {
                    setAccountIds(ids)
                    changeSelection()
                  }}
                  options={(accounts.data ?? []).map((account) => ({
                    key: String(account.id),
                    label: account.name,
                  }))}
                />
              </QueryState>
            </div>
          )}
        </div>
      </fieldset>
      {preview ? (
        <Preview selection={selection} generate={generate} />
      ) : (
        <Button variant="primary" onClick={() => setPreview(true)}>
          预览数据
        </Button>
      )}
    </section>
  )
}

function insightRunId(): string {
  // WKWebView custom origins can expose getRandomValues without randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-")
}

function useGenerate(onReport: (id: string) => void) {
  const client = useQueryClient()
  return useMutation(
    trpc.insights.generate.mutationOptions({
      onSuccess: (run) => {
        if (!run) return
        client.setQueryData(trpc.insights.get.queryKey(run.id), run)
        void client.invalidateQueries({ queryKey: trpc.insights.list.queryKey() })
        onReport(run.id)
      },
    }),
  )
}

function Preview({
  selection,
  generate,
}: {
  selection: Selection
  generate: ReturnType<typeof useGenerate>
}) {
  const preview = useQuery(trpc.insights.preview.queryOptions(selection, { staleTime: 0 }))
  const settings = useQuery(trpc.voice.settings.queryOptions())
  const data = preview.data
  return (
    <div className="insight-preview">
      <QueryState query={preview} skeletonRows={3}>
        {data && (
          <>
            <h3>发送预览</h3>
            <p>
              {insightDates(data.snapshot)} · {data.snapshot.scope} · {data.snapshot.recordCount}{" "}
              条记录
            </p>
            <InsightInput snapshot={data.snapshot} />
            {data.snapshot.recordCount > 0 ? (
              <QueryState query={settings} skeletonRows={1}>
                {settings.data?.llm.configured ? (
                  <>
                    <p className="insight-muted">确认后将把预览中的数据发送至 DeepSeek。</p>
                    <div className="insight-button-row">
                      <Button
                        variant="primary"
                        aria-busy={generate.isPending}
                        disabled={generate.isPending || preview.isFetching}
                        onClick={() =>
                          generate.mutate({
                            id: insightRunId(),
                            selection,
                            fingerprint: data.fingerprint,
                          })
                        }
                      >
                        {generate.isPending ? "正在生成…" : "发送并生成解读"}
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={generate.isPending || preview.isFetching}
                        onClick={() => {
                          generate.reset()
                          void preview.refetch()
                        }}
                      >
                        刷新预览
                      </Button>
                    </div>
                    {generate.isError && <p role="alert">{generate.error.message}</p>}
                  </>
                ) : (
                  <p>
                    请先在{" "}
                    <Link className="underline" to="/settings">
                      设置
                    </Link>{" "}
                    中填写 DeepSeek API Key。
                  </p>
                )}
              </QueryState>
            ) : (
              <p>这段时间没有可解读的数据。试试更长的时间范围或其他分类。</p>
            )}
          </>
        )}
      </QueryState>
    </div>
  )
}

function History({ onReport }: { onReport: (id: string) => void }) {
  const history = useQuery(
    trpc.insights.list.queryOptions(undefined, {
      refetchInterval: (query) =>
        query.state.data?.some((run) => run.status === "running") ? 1500 : false,
    }),
  )
  return (
    <section className="insight-panel">
      <h2>历史报告</h2>
      <QueryState query={history}>
        {history.data?.length ? (
          <ul className="insight-history">
            {history.data.map((run) => (
              <li key={run.id}>
                <button type="button" onClick={() => onReport(run.id)}>
                  <span>
                    <strong>{THEME_LABEL[run.theme]}</strong>
                    <small>
                      {run.scope} · {insightDates(run)}
                    </small>
                  </span>
                  <span>
                    <strong>{STATUS[run.status]}</strong>
                    <small>{new Date(run.createdAt).toLocaleString("zh-CN")}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="insight-muted">生成解读后，报告和发送的数据会保存在当前账本。</p>
        )}
      </QueryState>
    </section>
  )
}

function ReportDetail({
  id,
  generate,
  onBack,
}: {
  id: string
  generate: ReturnType<typeof useGenerate>
  onBack: () => void
}) {
  const query = useQuery(
    trpc.insights.get.queryOptions(id, {
      refetchInterval: (result) => (result.state.data?.status === "running" ? 350 : false),
    }),
  )
  const toolbar = useRef<HTMLDivElement>(null)
  const status = query.data?.status
  useLayoutEffect(() => {
    if (status === "completed") toolbar.current?.closest("main")?.scrollTo({ top: 0 })
  }, [status])
  const client = useQueryClient()
  const confirm = useConfirm()
  const remove = useMutation(
    trpc.insights.remove.mutationOptions({
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: trpc.insights.list.queryKey() })
        onBack()
      },
    }),
  )

  function removeReport(run: InsightRun) {
    confirm({
      title: "删除这条解读记录？",
      description: "这份报告和该次发送的数据将从当前账本移除。",
      confirmText: "删除",
      danger: true,
      onConfirm: async () => {
        await remove.mutateAsync(run.id)
      },
    })
  }

  return (
    <QueryState query={query}>
      {query.data ? (
        <>
          <div className="insight-detail-toolbar" ref={toolbar}>
            <Button variant="secondary" onClick={onBack} disabled={generate.isPending}>
              返回历史报告
            </Button>
            <Button
              variant="secondary"
              disabled={generate.isPending || query.data.status === "running"}
              onClick={() => {
                if (query.data) removeReport(query.data)
              }}
            >
              删除记录
            </Button>
          </div>
          {query.data.status === "running" && <InsightLive progress={query.data.progress} />}
          {(query.data.status === "failed" || query.data.status === "interrupted") && (
            <section className="insight-panel">
              <h2>{STATUS[query.data.status]}</h2>
              <p>
                {query.data.error ?? "上一次生成在完成前中断。"}{" "}
                重试会重新发送同一份数据，生成一条新记录。
              </p>
              <Button
                variant="primary"
                aria-busy={generate.isPending}
                disabled={generate.isPending}
                onClick={() => generate.mutate({ id: insightRunId(), retryOf: id })}
              >
                {generate.isPending ? "正在生成…" : "用原数据重试"}
              </Button>
            </section>
          )}
          {query.data.status !== "running" && <ReportReview run={query.data} />}
        </>
      ) : (
        <p>这条记录已不存在。</p>
      )}
    </QueryState>
  )
}

export function InsightsPage() {
  const [view, setView] = useState<"new" | "history">("new")
  const [reportId, setReportId] = useState<string | null>(null)
  const scrollArea = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    scrollArea.current?.scrollTo({ top: 0 })
  }, [reportId, view])

  const generate = useGenerate((id) => {
    setView("history")
    setReportId(id)
  })
  function openReport(id: string) {
    generate.reset()
    setReportId(id)
  }

  return (
    <main ref={scrollArea} className="insight-page h-full min-h-0 flex-1 overflow-auto">
      <div className="insight-content">
        <header className="insight-page-heading">
          <div>
            <h1>
              <span aria-hidden="true">✦</span> AI 解读
            </h1>
            <p>{MODEL}</p>
          </div>
          <fieldset disabled={generate.isPending}>
            <Segmented
              aria-label="AI 解读视图"
              options={[
                { key: "new", label: "新建解读" },
                { key: "history", label: "历史报告" },
              ]}
              value={view}
              onChange={(key) => {
                setView(key === "history" ? "history" : "new")
                setReportId(null)
                generate.reset()
              }}
            />
          </fieldset>
        </header>
        {reportId ? (
          <ReportDetail
            key={reportId}
            id={reportId}
            generate={generate}
            onBack={() => setReportId(null)}
          />
        ) : view === "history" ? (
          <History onReport={openReport} />
        ) : (
          <NewInsight generate={generate} />
        )}
      </div>
    </main>
  )
}
