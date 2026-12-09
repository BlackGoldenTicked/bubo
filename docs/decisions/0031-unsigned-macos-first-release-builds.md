# 0031. Unsigned macOS-First Release Builds

- Status: accepted
- Date: 2026-11-23

## Context

The previous release workflow mirrored the signed-updater pipeline from
[0012](0012-add-signed-tauri-updates.md): macOS and Windows matrix jobs hard-failed unless
`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `APPLE_CERTIFICATE`, and the
App Store Connect key were all present as repository secrets. No release had ever been
published, because none of those secrets exist, so `v*` tag pushes produced a failed workflow
and no installers. The app itself is ad-hoc signed (`bundle.macOS.signingIdentity: "-"`), and
the maintainer's own machine is Intel, so the primary need is a downloadable macOS installer
for both architectures, not notarization or auto-update.

## Decision

1. `release.yml` builds **only macOS**, on `macos-latest` (arm64) and `macos-15-intel` (x86_64),
   and requires **no secrets** beyond the default `GITHUB_TOKEN`. Each job builds the `.app`
   bundle (`--bundles app`), then packages it itself: a `hdiutil`-created `.dmg` containing
   `bubo.app` plus an `/Applications` symlink, a `ditto`-zipped `.app`, and a per-architecture
   `SHA256SUMS`, all uploaded to the already-published release. Tauri's own `dmg` target is not
   used because `bundle_dmg.sh` drives Finder through AppleScript; one non-GUI or differently
   configured runner then fails the whole job, and the failure mode is invisible (the inner
   script's output is swallowed).
2. Updater artifacts are disabled at build time via
   `--config '{"bundle":{"createUpdaterArtifacts":false}}'`, since unsigned builds cannot be
   verified by the updater anyway.
3. The workflow fails fast when the pushed tag does not match `version` in
   `apps/desktop/src-tauri/tauri.conf.json`, and checks with `lipo` that the packaged `bubo` and
   `bubo-sidecar` binaries really are the advertised architecture — the sidecar is packaged from
   the runner host triple, so a mislabelled artifact is otherwise easy to ship.
4. `scripts/release.mjs` skips `latest.json` validation when the release has no such asset, so
   an unsigned release does not fail the maintainer's local release script.

## Consequences

Releases are downloadable again with zero credential setup, and Intel users get a native build.
Trade-offs: no notarization (first launch needs right-click → 打开, see README), no in-app
auto-update, and no Windows installer from CI — Windows builds remain source-only until a
signed pipeline is restored. Re-enabling any of those means adding the corresponding secrets and
removing the `createUpdaterArtifacts` override.
