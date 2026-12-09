# Cashflow Sankey Pixel Detail - Implementation Plan

- Date: 2026-12-05
- Related spec: Focused transaction-branch prototype and pixel light feedback

## Approach

Append dated branches for the selected category, leaving the surrounding chart
in place. Draw the branches at the existing monetary scale and reveal additional
records in batches. Keep the readable record list available on demand. Use
color variation for endpoints and clip pixel texture and entry motion to the
actual ribbons. Respect reduced motion.

## Verification

Exercise income and expense branch geometry, dense categories, amount masking,
and local desktop installation.
