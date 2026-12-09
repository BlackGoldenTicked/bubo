# Conventions

## Naming

- Directories and files: follow the surrounding package style. Renderer feature folders use domain names such as `assets`, `budget`, `imports`, `investments`, `loans`, and `subscriptions`.
- Variables and functions: `camelCase`.
- Types, React components, and classes: `PascalCase`.
- Constants: use `UPPER_SNAKE_CASE` only for true constants; otherwise prefer named `const` values.

## Formatting And Linting

- Use Oxfmt for formatting and Oxlint for JavaScript/TypeScript linting.
- Run `pnpm format:check` before broad verification; use `pnpm format` only when you intend to write formatting changes.
- Run `pnpm lint` after tooling, shared code, or cross-package TypeScript changes.

## Architecture Boundaries

- Renderer code must not import Node-sidecar or Rust persistence implementations, or open SQLite directly.
- `window.bubo` is the renderer boundary. Keep its contract typed in `apps/desktop/src/renderer/src/env.d.ts`; expose narrow native operations through Tauri commands and product data through the private sidecar tRPC router.
- Product-facing data access belongs in `packages/api`; schema and migrations belong in `packages/db`.
- `packages/shared` must stay platform-light and reusable. Do not put Tauri, DOM, or database concerns there.
- `packages/ui` owns reusable primitives and styles, not product-specific finance workflows.

## Renderer UI Rules

- Shared controls come from `packages/ui/src/components/ui/*`. These primitives
  render stable semantic classes whose form is CSS-driven by
  `[data-style="bubo"]` / `[data-style="lumno"]`; a new primitive must define
  both style branches and a dark branch, or it renders unstyled in the other
  style. Do not add a component-library dependency for a control. See
  [ADR 0019](decisions/0019-dual-visual-languages-and-drawn-primitives.md).
- Never override primitive appearance at the call site, for example inline
  `borderRadius`, hardcoded pill radius, or a literal white face. Radius,
  elevation, borders, and motion are style tokens.
- Prefer Tailwind `className` utilities for renderer layout, spacing,
  typography, borders, radius, shadows, and token colors.
- Use inline `style` only for values that are genuinely dynamic at runtime,
  chart-library object props, or CSS values that Tailwind cannot express
  cleanly. Do not use inline styles as the default way to design new UI.
- When touching an old component with nearby inline styles, avoid expanding that
  pattern. New UI in the same file should still follow the primitives and
  Tailwind first.

## Visual Effects

Written after a dissolve shipped three times wrong: once as a grey radial puff,
once as a ball where a column was asked for, before the reference demo made the
same model land in one pass. The failure was never the maths.

- **A look-driven change starts from a reference, not from an implementation.**
  Before writing an effect whose acceptance criterion is "it looks like X", get a
  screenshot, a demo, or one sentence naming the target feel. Mechanism can be
  reconstructed from code in one reading; feel cannot, and guessing it costs
  several rounds of the wrong animation.
- **Locally correct rules compose into a global shape you cannot derive.** A
  grain's fall and a card's transform can each be right while the field is wrong:
  releasing the header before the base made every grain's travel cancel into one
  ball, and giving each grain its own band phase made every grain converge on its
  own band, which is no band at all. Judge the composition, not the rule.
- **Render one still frame before building the whole animation.** Drive the
  effect from a normalised progress value and capture a frame at 0.3 and 0.6. A
  wrong silhouette is obvious in one image and invisible in a code review.
- **Do not optimise a measurable proxy.** Grain counts, covered area, and "the
  formulas check out" are the things that can be measured; "reads as sand" is
  not. When the numbers are green and the picture is wrong, the model is wrong —
  changing a coefficient will not fix it.
- **One named constant per perceptual knob** (speed, pinch, scatter, grain size)
  and an override object on the component, so a look is retuned by value instead
  of by rewriting geometry.
- **Verify by progress, not by wall clock.** Capture stage frames by waiting on
  the animation's own progress value; a frame taken after a fixed delay lands on
  an arbitrary stage and misleads the next decision.

## Renderer States, Failures, And Copy

See [ADR 0017](decisions/0017-unify-renderer-states-failures-and-copy-language.md).

- Queries render through `QueryState` so loading, failure, and empty are
  distinguishable. Do not fall back to `data ?? []`, which turns a dead sidecar
  into a plausible-looking zero.
- Mutations report failures through the global `MutationCache.onError` path
  (`reportActionError`). A new mutation must not swallow its error, and a
  confirm dialog must not close as if the action succeeded.
- Keyboard focus must stay visible: the zero-specificity global `:focus-visible`
  ring is the only focus treatment to rely on. Do not add `outline: none`
  without an equivalent replacement.
- User-facing copy is inline Chinese. The i18n layer was removed; do not
  reintroduce i18next without a new decision.

## Shared Contract Changes

`packages/shared` interfaces are also constructed as object literals outside the
API/mapper path: test fixtures in `apps/desktop/**/__tests__` and API tests.
Adding or tightening a field on a contract breaks those literals with "missing
properties" only at full type check time.

- After changing a contract interface, search for its distinctive field names,
  not just the type name, and fix every literal construction site.
- Run `pnpm check-types` across the workspace before considering the change done.

## Database Rules

- Use Drizzle query builder against the exported `@bubo/db` schema.
- Do not use raw SQL strings or `db.$client` from product code.
- `sql\`...\`` fragments are allowed for expressions Drizzle cannot represent directly, such as aggregate expressions or window functions.
- Imported cashflow, asset snapshots, and future obligations are separate domain layers; do not create implicit reconciliation logic.

## File Headers

Handwritten source files should carry a compact AI header near the top:

```ts
/**
 * @purpose What this file is responsible for.
 * @role    How it participates in the module.
 * @deps    Important local dependencies or runtime boundaries.
 * @gotcha  Constraints future agents must not miss.
 */
```

Do not duplicate function signatures or implementation details in headers.

Generated files and ambient tool declarations should be excluded in `check-docs.config.json` instead of edited. Current examples are `apps/desktop/src/renderer/src/routeTree.gen.ts` and `apps/desktop/src/renderer/src/vite-env.d.ts`.

## Errors And User Data

- Prefer explicit errors at process boundaries and clear UI error states in the renderer.
- Do not log secrets, raw financial files, or unnecessary personally identifiable data.
- Treat the SQLite file as user data. Avoid destructive writes unless the feature explicitly calls for them.

## Commits

- Use Conventional Commit style: `type(scope): subject`.
- Keep commits focused. Document durable architectural changes in [decisions](decisions/) as well as code.

## Review Checklist

- [ ] The change respects the asymmetric finance model.
- [ ] Tauri command, Node sidecar, and renderer boundaries remain intact.
- [ ] SQLite access goes through the Drizzle-backed API layer.
- [ ] Shared contract changes also fixed every literal construction site
      (tests, API tests).
- [ ] Relevant module docs and file headers are updated.
- [ ] Tests or manual verification cover the changed behavior.
- [ ] A look-driven change was checked against a still frame at two progress
      points, not only against its own formulas.
- [ ] `pnpm check-docs` has no hard failures.
