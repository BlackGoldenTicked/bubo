# 0032. Save AI Interpretation Snapshots Per Ledger

- Status: Accepted
- Date: 2026-12-10

## Context

An AI interpretation must keep its original evidence when an account, trade, or
cashflow entry changes. Financial data also needs an explicit review before it
leaves the device. The three finance layers already have distinct source data.

## Decision

- The sidecar prepares theme-specific evidence, and the renderer previews it.
  Generation verifies a fingerprint of the exact evidence, active ledger, model,
  and prompt version before transmission.
- Send evidence to the official DeepSeek endpoint using its fixed
  `deepseek-flash` model. Reuse the configured DeepSeek key and keep it in the
  sidecar. Generate only on explicit user action.
- Keep an attempt and its exact evidence in the active ledger. Validate the JSON
  answer and evidence references before storing the report. Stream model reasoning
  and draft deltas to the active report view while the job is running. Keep the
  temporary text in sidecar memory. Follow-up attempts
  can reuse a failed run's evidence without recomputing source data.
- Spending is based on included expense cashflow. Investment evidence uses trades,
  manual valuations and contract results. Household assets use the latest
  effective snapshots and leave forecasts in their own layer. Aggregates stay
  in their original currencies.

## Consequences

Reports are reproducible as saved even when the underlying ledger changes.
Model errors and interrupted attempts stay visible in the history, and deleting
an interpretation removes its input and output from the active ledger. Historical
reports travel with a copied or backed-up ledger file.
