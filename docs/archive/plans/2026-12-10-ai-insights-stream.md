# AI 解读流式展示 — 实施计划

- Date: 2026-12-10
- Scope: local desktop

Read the DeepSeek reasoning and report text deltas in the background sidecar job.
Expose temporary progress through the existing ledger-scoped report read. Render
the draft as readable text and replace it with the persisted, validated report.

Verify real SSE decoding with a fixture, temporary progress isolation during
ledger switches, and the rendering of JSON split across chunks. Run the workspace
checks and install the macOS bundle.
