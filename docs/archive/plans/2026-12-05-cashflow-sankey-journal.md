# Cashflow Sankey Journal - Implementation Plan

- Date: 2026-12-05
- Related spec: Cashflow Sankey feedback and reference image

## Approach

Keep one currency per graph and preserve all categories and their source records.
Use a wider chart with four stages: income sources, period cashflow, spending and
net, and spending categories. Reserve the same monetary scale for every ribbon.
Reveal the stages in sequence on entry. Show exact category amounts and dated
records on selection, and allow dense charts to expand vertically.

## Files And Modules

- `apps/desktop/src/renderer/src/imports/` - Sankey model, layout, dialog, and tests.
- `docs/modules/desktop/README.md` and `docs/topics/renderer-surfaces.md` - behavior.

## Tasks

1. [x] Preserve full category and transaction detail across currencies.
2. [x] Build the staged chart and keyboard-accessible record view.
3. [ ] Verify on a populated fixture, then build and launch the macOS bundle.

## Risks

Category totals must match the displayed rows. Time filters and amount masking
must apply to both the graph and its record list. Long category tails need
room without producing a dense unreadable initial frame.

## Verification

Run the Sankey tests, workspace type and documentation checks, and rendered
acceptance with many categories, including a keyboard-opened record panel.
