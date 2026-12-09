# bubo Desktop

[![CI](https://github.com/BlackGoldenTicked/bubo/actions/workflows/ci.yml/badge.svg)](https://github.com/BlackGoldenTicked/bubo/actions/workflows/ci.yml)
[![Release](https://github.com/BlackGoldenTicked/bubo/actions/workflows/release.yml/badge.svg)](https://github.com/BlackGoldenTicked/bubo/actions/workflows/release.yml)
[![License: GPL v3](https://img.shields.io/badge/license-GPL%20v3-blue.svg)](./LICENSE)
[![Tauri 2](https://img.shields.io/badge/shell-Tauri%202-24c8db.svg)](https://tauri.app)

bubo 是一款**本地优先的个人财务桌面应用**，把「已经花掉的钱、此刻拥有的钱、将来大概要付的钱」
当成三件互相独立的事实分别保存。全部数据只存在你机器上的一个 SQLite 文件里——没有账号、没有
同步、没有埋点。

<!-- 截图：把 2–3 张界面图或一段短 GIF 放到 docs/assets/ 下，替换本节 -->

## 它解决什么问题

复式记账要求每个账户严格配平，这在个人场景下常常是错的目标：一份导入的银行流水、一次手工盘点的
资产快照、一份订阅续费预测，是三条各自成立的信息，没有理由被强行调成一册平衡账。

所以 bubo 让它们保持分离：

| 层       | 回答的问题         | 数据来源                               |
| -------- | ------------------ | -------------------------------------- |
| 过去流水 | 花了多少、赚了多少 | 导入的账单、手工记录、语音录入         |
| 现在资产 | 此刻有多少钱和价值 | 资产快照、持仓、合约仓位               |
| 未来义务 | 之后大概要付多少   | 订阅、贷款、计划（只做预测，不转实际） |

三层可以在同一屏里互相参照，但永远不会被合并成一册平衡账，预测也不会悄悄变成已发生的支出。

## 功能

- **流水**——导入银行 / 微信 / 支付宝账单（CSV / XLSX），分类、打标签、关联记录，按周 / 月 /
  季 / 年汇总。
- **资产与净值**——按币种维护资产快照、持仓与带杠杆的合约仓位，并给出净值趋势；负债来自负债类
  资产快照，而不是贷款计划。
- **订阅与贷款**——按计划规则在读取时投影，保持「预测」的形态。
- **卡包**——银行卡 / 信用卡 / 预付卡，正反面扫描件存本地，按银行分组并能搜索银行；库里只记录
  卡号后四位。
- **语音录入**——按住快捷键说一句话（或多条），应用把它拆成一条条记录并预填对应表单：一句话
  可以同时产生流水、订阅、贷款、资产、投资五类意图。批量结果以平铺窗口呈现，改完一次「保存全部」
  即可落库。
- **菜单栏常驻**——钱包图标常驻 macOS 菜单栏，全局快捷键唤起小捕获窗，记完就关。
- **两套视觉语言**——`bubo`（紧凑、扁平、等宽标题）与 `lumno`（柔和、渐变），各自带明暗两套主题。

## 几个刻意的取舍

- **不做强制对账**：三层独立，省掉只为配平服务的伪工作，也让导入、盘点、计划三类操作互不阻塞。
- **渲染进程碰不到数据库**：只有一个私有的 Node 22 sidecar 持有 SQLite 连接，渲染层通过
  `window.bubo` 适配层与窄接口 Rust 命令访问数据；卡面扫描件是普通文件，库里只存文件名。
- **不要求用户装 Node**：sidecar 用 `@yao-pkg/pkg` 打成自带 `better-sqlite3` 原生绑定的单文件
  可执行程序，随 app 一起分发。
- **备份用 `VACUUM INTO` 而不是复制文件**：直接拷 `.sqlite3` 会漏掉未 checkpoint 的 WAL 页，
  每次打开账本前用 `VACUUM INTO` 生成快照，只保留最近 7 份。
- **语音优先走本地系统识别**：macOS 上先调原生 Apple Speech（zh-CN），失败或非 macOS 才回落到
  云端 ASR；解析走模型池顺序回退，最后以 DeepSeek 兜底，金额从不猜测。
- **批量录入改成一次眺望**：多张卡片平铺展示、就地编辑，而不是「确认→填表→保存」重复十遍。
- **中文优先的日期面**：全局只保留一套日期控件与一套区间控件，内置本周 / 本月 / 上个月 /
  最近一个季度 / 上个季度 / 半年 / 全年，周起始与月份标题由 `zh-CN` 区域设置推导。
- **长列表虚拟滚动**：账单导入预览用 TanStack Virtual，几万行也不卡。
- **运行时不请求 CDN**：字体与样式全部本地打包，不依赖网络起步。
- **演示数据与真实数据分开**：首次启动只用一份**合成的**演示账本撑起界面，你自己记的东西写在旁边。
- **零遥测**：网络只用于你配置的 AI 服务商和更新检查。

## 下载与安装

从 [Releases](https://github.com/BlackGoldenTicked/bubo/releases) 取最新安装包：

| 平台                | 产物                                                  |
| ------------------- | ----------------------------------------------------- |
| macOS（Apple 芯片） | `bubo-<版本>-arm64.dmg` / `bubo-<版本>-arm64.app.zip` |
| macOS（Intel）      | `bubo-<版本>-x64.dmg` / `bubo-<版本>-x64.app.zip`     |

安装包使用 ad-hoc 签名，未做 Apple 公证。首次打开请**右键 → 打开**；若系统仍拦截，可执行：

```bash
xattr -dr com.apple.quarantine /Applications/bubo.app
```

首次启动会在应用数据目录下生成一份合成的演示账本，方便你先看清界面。

## 你的数据在哪里

| 内容             | 位置（macOS）                                                  |
| ---------------- | -------------------------------------------------------------- |
| 账本             | `~/Library/Application Support/com.chaordex.bubo/bubo.sqlite3` |
| 滚动快照（7 份） | 同目录下 `bubo.sqlite3.bak-*`                                  |
| 卡面扫描件       | `…/com.chaordex.bubo/card-images/`                             |
| AI 密钥（可选）  | `…/com.chaordex.bubo/bubo-voice.json`（权限 `0600`）           |

- 删除应用**不会**删除这个目录；删除这个目录会丢失数据。
- `.bak-*` 快照只含数据库，**不含**卡面扫描件；要保住扫描件请整目录备份。
- 账本未做静态加密；密钥存在 `0600` 文件里而不是系统钥匙串（已知限制，见 [SECURITY.md](./SECURITY.md)）。

## 从源码构建

前置条件：**Node 22**、**pnpm 10.12.1**（`corepack enable`）、Rust 与 Xcode Command Line Tools。
`better-sqlite3` 按 Node 22 的 ABI 编译，换一个大版本 Node 会同时坏掉 sidecar 与测试。

```bash
pnpm install
pnpm dev            # 渲染层 + sidecar，热更新
pnpm dev:tauri      # 完整桌面外壳

pnpm check-types    # 全工作区 tsc
pnpm lint           # oxlint
pnpm format:check   # oxfmt
pnpm check-architecture
pnpm check-docs     # 文件头与模块文档一致性
pnpm test           # Vitest（Node 22）

pnpm package:app    # 打包 -> apps/desktop/src-tauri/target/release/bundle/macos/bubo.app
pnpm install:local  # 同上，并安装到 /Applications/bubo.app
```

`pnpm package` 是发布变体，需要 updater 签名私钥，缺少 `TAURI_SIGNING_PRIVATE_KEY` 会失败；
日常构建请用 `package:app`。发布走 `.github/workflows/release.yml`：推 `v*` 标签即在 macOS 上
分别构建 arm64 与 x64 的 `.dmg` / `.app.zip`，附上 `SHA256SUMS.txt` 并上传到对应 Release，
不需要任何签名密钥。

## 架构

```text
React 渲染层 ──► window.bubo 适配层 ──► 窄接口 Rust 命令（Tauri v2）
                                            │ stdio 上的 NDJSON
                                            ▼
                                  私有 Node 22 sidecar
                                  （tRPC + @bubo/api + @bubo/db）
                                            │ 唯一的 SQLite 句柄
                                            ▼
                                      SQLite（+ card-images/）
```

- 桌面外壳：Tauri v2（Rust）+ 随包分发的 Node 22 sidecar。
- 渲染层：React 19、TanStack Router / Query、Jotai、Tailwind v4、HeroUI，以及 `packages/ui` 里
  手绘的图元。
- 业务层：TypeScript 包（`api`、`db`、`shared`、`ui`）。

## 文档

- [AGENTS.md](./AGENTS.md)——仓库的协作方式（含仅维护者使用的 Plane 流程）。
- [docs/architecture.md](./docs/architecture.md)、[docs/run.md](./docs/run.md)、
  [docs/testing.md](./docs/testing.md)、[docs/conventions.md](./docs/conventions.md)。
- [docs/modules/](./docs/modules/)——按包的说明；[docs/decisions/](./docs/decisions/)——架构决策记录。
- [CONTRIBUTING.md](./CONTRIBUTING.md)——检查项、提交风格、产品模型红线。
- [SECURITY.md](./SECURITY.md)——数据布局、威胁模型、私密上报方式。

## 致谢

bubo 站在一堆开源软件上，这里列出必须记住的那些。

**起源与设计语言**

- **[flowm-desktop](https://github.com/BarrySong97/flowm-desktop)**（BarrySong97）——bubo 最初是它的
  个人分支。非对称三层产品模型、受约束的账本 CLI、账单导入链路都源自这里。
- **[lumno-extension](https://github.com/kubai087/lumno-extension)**（kubai087）——`lumno` 视觉语言
  及其调色板由它的设计语言移植而来，该作品以 **GPL-3.0** 发布，这也是 bubo 自身采用 GPL-3.0 的
  直接原因。

**运行时与数据**

- [Tauri](https://tauri.app)（MIT / Apache-2.0）——桌面外壳与打包
- [Node.js](https://nodejs.org)、[@yao-pkg/pkg](https://github.com/yao-pkg/pkg)——sidecar 打包
- [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)、[SQLite](https://sqlite.org)
- [Drizzle ORM](https://github.com/drizzle-team/drizzle-orm)（Apache-2.0）
- [tRPC](https://trpc.io)、[Zod](https://zod.dev)
- [Vite](https://vite.dev)、[Turbo](https://turbo.build)

**界面**

- [React](https://react.dev)、[TanStack Router / Query / Table / Virtual](https://tanstack.com)、
  [Jotai](https://jotai.org)
- [HeroUI](https://github.com/heroui-inc/heroui)、[React Aria](https://github.com/adobe/react-spectrum)
  （Adobe，Apache-2.0）、[Radix UI](https://radix-ui.com)
- [QingIcon](https://github.com/asorn/qingicon-open)（Apache-2.0）——图标集
- [Tailwind CSS](https://tailwindcss.com)、[Recharts](https://recharts.org)、[Sonner](https://sonner.emilkowal.ski)、
  [react-hook-form](https://react-hook-form.com)、[cmdk](https://cmdk.paco.me)、
  [react-resizable-panels](https://github.com/bvaughn/react-resizable-panels)、[nuqs](https://nuqs.dev)

**字体**

- **IBM Plex Sans / IBM Plex Mono**，经 `@fontsource/*` 本地打包，SIL Open Font License 1.1；
  中文回落到系统字体（macOS PingFang SC、Windows 微软雅黑）。

**工具链**

- [TypeScript](https://www.typescriptlang.org)、[Vitest](https://vitest.dev)、
  [oxlint](https://oxc.rs)、[oxfmt](https://oxc.rs)、[Rust](https://www.rust-lang.org)、[pnpm](https://pnpm.io)

完整的第三方归属与许可义务见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。

## 许可证

[GPL-3.0-only](./LICENSE)。
