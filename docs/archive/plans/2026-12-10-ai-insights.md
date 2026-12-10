# AI 解读 — 实施计划

- Date: 2026-12-10
- Scope: bubo desktop, local development

## Approach

Add a top navigation route for reviewing existing financial records. Prepare an anonymized,
structured snapshot inside the active ledger's sidecar. Bind generation to the exact preview,
send the structured facts to the fixed DeepSeek Flash model, and keep each attempt in that ledger.
Use the saved snapshot as the source for report charts and evidence.

## Tasks

1. Add ledger storage, consumption selection and aggregation, preview confirmation, and report history.
2. Connect investment trades, contract results, and latest asset snapshots with distinct date and currency labels.
3. Validate both visual styles, amount masking, historical replay, and the packaged desktop app.

## Verification

Run the focused feature tests, workspace tests, type and documentation checks, and the Tauri app bundle build.
