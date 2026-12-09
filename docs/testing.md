# Testing And Verification

## Principles

- Verify the affected runtime path, not only the source text.
- Start with the smallest meaningful test or typecheck.
- Broaden to the workspace checks before finishing substantial changes.
- Keep production ledgers out of mutation tests; use disposable SQLite files or
  the `com.chaordex.bubo.dev` application identity.

## Standard Commands

```bash
pnpm lint
pnpm format:check
pnpm check-architecture
pnpm check-types
pnpm test
pnpm build
pnpm check-docs
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
```

## Native Dependency Rule

Workspace tests, CLI development, and the packaged sidecar all use the Node 22
ABI for `better-sqlite3`. A clean `pnpm install` establishes that ABI. If a
checkout contains an old Electron rebuild, repair it with:

```bash
pnpm -F desktop rebuild better-sqlite3
```

Do not rebuild the shared native module for another runtime.

### Renderer tests on a modern Node

On a Node release that ships the experimental Web Storage globals, a
`window.localStorage` getter is installed on `globalThis` before Vitest can
inject jsdom's, so renderer tests fail with
`Cannot read properties of undefined (reading 'clear')`. Disable the feature for
the run instead of changing test code:

```bash
env NODE_OPTIONS=--no-experimental-webstorage pnpm test
```

CI runs Node 22 and does not need the flag. Under fish, the `env` prefix is
required — `VAR=value cmd` is not valid fish syntax.

## What To Test

- Product facade/database behavior: package tests under `packages/*/tests`.
- Sidecar boundary: isolated SQLite creation, real tRPC mutation/readback,
  ledger lifecycle, and refresh-queue behavior.
- Renderer workflows: nearby unit/component tests plus manual app verification.
- Database schema changes: migration generation/application and API tests.
- Packaging: target-specific sidecar, migrations/demo resource presence,
  bundle identifier, and platform signature.
- Harness changes: lint, format, architecture, and documentation checks.

## Manual Tauri Verification

Run the isolated development app:

```bash
pnpm -F desktop dev:tauri
```

Confirm:

- The page URL is `tauri://localhost` and the data-backed dashboard loads.
- Hash-route, mouse side-button, browser back/forward, and Command+[ / Command+]
  navigation use TanStack Router history.
- Ledger import opens a native SQLite chooser and registers the selected file
  through the sidecar.
- Reveal opens the selected ledger in Finder/Explorer.
- CLI `--commit` refresh hints invalidate renderer queries for the active
  database only.
- Investments: create a position on a linked brokerage account, verify open/closed
  grouping and replayed cost/P&L, record a quote, and confirm the linked account's
  same-day `system` snapshot shows in the assets surface while a same-day manual
  balance still wins net worth.
- Contracts: on the investments page contracts tab, create a long/short position with
  leverage and margin, verify the derived notional/margin/unrealized P&L, close it with
  an exit price, and confirm nothing new appears in net worth, cashflow, or the assets
  surface.
- Settings show the app version, a manual update check/install action, and a
  browser download fallback. Development builds must reject production update
  checks.

Use a disposable ledger for writes. File selection and reveal may be tested on
known development data; do not overwrite or delete production data.

## Release Bundle Verification

```bash
pnpm -F desktop package
codesign --verify --deep --strict apps/desktop/src-tauri/target/release/bundle/macos/bubo.app
```

Also confirm the macOS bundle contains:

- `Contents/MacOS/bubo-sidecar`
- `Contents/Resources/migrations/`
- `Contents/Resources/resources/bubo-demo.sqlite3`
- `CFBundleIdentifier = com.chaordex.bubo`

For release builds also confirm:

- the tag matches `version` in `apps/desktop/src-tauri/tauri.conf.json` — the workflow
  fails before building when they differ;
- `macos-latest` (arm64) and `macos-15-intel` (x64) each publish
  `bubo-<version>-<arch>.dmg`, `bubo-<version>-<arch>.app.zip`, and
  `SHA256SUMS-macos-<arch>.txt`, uploaded to the published release;
- `lipo -archs` on the packaged `bubo` and `bubo-sidecar` matches the advertised
  architecture, because the sidecar is packaged from the runner host triple;
- the build contains no updater artifacts (`bubo.app.tar.gz` / `.sig` / `latest.json`) —
  unsigned CI builds skip them by design ([ADR 0031](decisions/0031-unsigned-macos-first-release-builds.md));
- opening the downloaded app once on a clean machine shows the expected ad-hoc signature
  behaviour (right-click → 打开, or `xattr -dr com.apple.quarantine`).

Windows has no CI installer any more: build it from source on Windows with the x64 sidecar,
since sidecar artifacts are never cross-OS reusable.
