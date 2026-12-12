# Desktop App

## Responsibility

`apps/desktop` owns the Tauri v2 shell, bundled Node data sidecar, React
renderer, routing, local app resources, and desktop packaging configuration.

## Module Map

这个模块文档只保留总览与跨领域不变量；细节按主题拆到 `docs/topics/`：

| 主题           | 文档                                                                                                               | 覆盖内容                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| 运行期         | [desktop-runtime](../../topics/desktop-runtime.md)                                                                 | 进程边界、`window.bubo` 契约、窗口与拖拽、账本生命周期、外部提交刷新、更新与身份                                          |
| 渲染层         | [renderer-surfaces](../../topics/renderer-surfaces.md)                                                             | 页面功能图、渲染层通用约定、各页面规则、保存光效（弹窗内 shader 垂直波前，时长按尺寸计算，播完再关闭；无 WebGL 退回 CSS） |
| 构建与发布     | [desktop-build](../../topics/desktop-build.md)                                                                     | renderer/sidecar/bundle 构建、CI、签名与更新产物                                                                          |
| 菜单栏与快采   | [menu-bar-capture](../../topics/menu-bar-capture.md)                                                               | 托盘常驻、全局快捷键、快采窗口                                                                                            |
| 卡片钱包       | [cards](../../topics/cards.md)                                                                                     | 卡片身份数据、扫描图、卡片视图                                                                                            |
| 语音录入       | [voice-entry](../../topics/voice-entry.md)                                                                         | ASR、意图解析、模型池、诊断日志、批量平铺确认与一键保存（[ADR 0030](../../decisions/0030-tiled-batch-review.md)）         |
| sidecar 与 IPC | [tauri-sidecar-trpc](../../topics/tauri-sidecar-trpc.md)、[tauri-node-sidecar](../../topics/tauri-node-sidecar.md) | tRPC 边界、Node SEA 打包与原生 ABI                                                                                        |

Key entry points stay here: `src-tauri/src/lib.rs` (composition root),
`src/tauri-sidecar/index.ts` (NDJSON process), `src/main/trpc/router.ts` (tRPC surface),
`src/renderer/src/main.tsx` (renderer root).

## Data Flow

```text
React renderer -> window.bubo adapter -> Tauri Command -> private NDJSON
sidecar -> shared tRPC router -> @bubo/api -> @bubo/db -> SQLite
```

The sidecar owns the connection and ledger lifecycle; the renderer never receives
shell, filesystem, or raw SQL access. Details and the `window.bubo` contract live in
[desktop runtime](../../topics/desktop-runtime.md).

## Chart Appearance

设置 → 图表风格 keeps the palette, Cartesian drawing style, category donut style,
progress ring style, bar treatment, and line/area treatment as independent local preferences. Category donuts share
solid, patterned, and tick treatments. Budget and loan progress rings share
solid and comet treatments. Categorical and composed bars, lines, and areas support
solid, patterned, ticks, and comet treatments. The settings preview uses the same interactive chart
components as the other pages.

## AI Interpretations

The top navigation opens the local preview and report history. A confirmed request
starts a background job in the Node sidecar so the Tauri IPC remains available.
The renderer polls the active job for DeepSeek reasoning and readable draft text.
Partial text stays in memory. The validated report stays with the originating ledger even if the user switches ledgers
while generation is running. See [ADR 0032](../../decisions/0032-save-ai-interpretation-snapshots-per-ledger.md).

## Built-In Ledgers

On first launch, `TauriLedgerStore` materializes two SQLite files under the production `com.chaordex.bubo` app-data directory:

- `bubo-demo.sqlite3` - copied from the packaged demo resource and used for the full sample ledger.
- `bubo.sqlite3` - migrated in place and seeded as the user's editable personal ledger with default categories plus small starter budgets, assets, subscriptions, and loans.

Fresh installs start on the demo ledger, while the personal ledger is already present so the user can switch out of demo mode without landing on an empty database. Switching rules are in
[desktop runtime](../../topics/desktop-runtime.md#ledger-lifecycle-sidecar-owned).

## Appearance Preferences

设置 → 外观 holds the look-and-feel knobs, split by who owns the state:

- 界面风格 / 主题 / 字体 are renderer-only: `data-style`, `data-theme`, and `data-font` attributes
  on `<html>`, persisted in localStorage through `lib/state/uiAtoms.ts`.
- 顶部背景 is a local renderer preference shared across ledgers. Choose a JPG, PNG or WebP
  (up to 20 MB), adjust the crop position and strength in the live header, then apply or
  cancel. Only the resized copy and adjustments are stored under `bubo.navigationBackground`.
  调整 → 往返滚动 optionally replaces the position slider with a speed control (4–40 CSS
  pixels per second, default 16). Disabling motion restores the static crop. Existing photos
  stay still until explicitly enabled. 调整 → 恢复默认 removes the copy. The original file and ledger are untouched.
- 应用图标 is native: `src-tauri/src/appearance.rs` exposes `app_icons` (gallery + current id)
  and `set_app_icon`, which writes the PNG twice — `NSApplication.setApplicationIconImage` for the
  running process and `NSWorkspace.setIcon(_:forFile:)` onto the `.app` so it survives a quit.
  The second write adds Finder's `Icon\r` marker inside the bundle, which invalidates the ad-hoc
  code signature (`codesign -v` reports detritus) without preventing launches; the gallery is read
  from the bundled `app-icons` resources (see
  [icons README](../../../apps/desktop/resources/icons/README.md)), and the choice is stored in
  `appearance.json`.

## Watchouts

- The cashflow toolbar's 「资金流向」 modal shows a date-scoped Sankey from
  the existing cashflow query, with separate graphs per currency and dated
  transaction branches for a selected category or the whole period.
- Keep the sidecar boundary intact: SQLite access stays behind Rust commands and the private
  sidecar; the renderer never gets sidecar execution, raw SQL, Node, or filesystem access.
- Sidecar stdout is the NDJSON protocol. All diagnostics, including local socket startup
  messages, must go to stderr or be suppressed.
- Do not overwrite `bubo.sqlite3` when it already exists; that file is user data, even if the starter seed changes later.
- New non-demo ledgers created from settings use the same personal starter seed as `bubo.sqlite3`.
- Keep the desktop-visible app name `bubo` and production identifier `com.chaordex.bubo` stable so existing data stays in place; development uses `com.chaordex.bubo.dev`.
- Jotai has one store (`lib/state/store.ts` → `appStore`): `TRPCProvider` passes it to the provider,
  and imperative writes outside React must use it. `getDefaultStore()` is a different store, so its
  updates never reach the UI.
- Handwritten desktop source files carry AI headers. Generated files such as `routeTree.gen.ts` and ambient Vite declarations are skipped in `check-docs.config.json`.
