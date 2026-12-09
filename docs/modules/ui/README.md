# UI Package

## Responsibility

`packages/ui` owns reusable UI primitives, shared component helpers, and global styles that can be used by the desktop renderer.

## Key Files

- `packages/ui/src/components/ui/` - reusable primitives and shared control wrappers.
- `packages/ui/src/lib/utils.ts` - UI utility helpers.
- `packages/ui/src/styles/globals.css` - entry stylesheet: the bundled `@fontsource` font faces (Latin subsets of IBM Plex Sans/Mono — never a `fonts.googleapis.com` import, the desktop app must render offline and must not call out on launch), base layer, and the `@import` of the token and primitive sheets.
- `packages/ui/src/styles/tokens.css` - the four style × mode token blocks (`[data-style="bubo"|"lumno"]` × light/dark) plus the compatibility aliases (`--surface-1/2/3`, `--hair*`, `--bg`, `--mono`, `--popover-shadow`).
- `packages/ui/src/styles/primitives.css` - hand-drawn component forms, every one branched on `[data-style]`.
- `packages/ui/components.json` - shadcn-style component configuration.

## Primitive Map

- `button.tsx` / `card.tsx` / `label.tsx` - layout and action primitives; the form (square vs pill, flat vs gradient, radius, press feedback) comes from CSS keyed on the active style.
- `input.tsx` / `select.tsx` / `combobox.tsx` / `checkbox.tsx` / `switch.tsx` / `segmented.tsx` - form controls, replacing the previous component-library versions. `Combobox` filters by option `label` plus optional `keywords` (aliases such as 农行), and `allowCustom` turns it into a searchable free-text field by appending a "使用「…」" row and committing the typed text on blur; `invalid` draws the danger border while the caller owns the message.
- `modal.tsx` / `drawer.tsx` / `menu.tsx` / `notice.tsx` - overlay surfaces with portal, focus trap, and the style's own elevation and easing. `Modal` renders its portal in the same commit as `open` (a deferred mount costs a render pass and reads as "the first click did nothing" in this shell), ignores backdrop presses for the first 250ms so the gesture that opened it cannot close it, and moves focus into the panel on open and back to the trigger on close.
- `spinner.tsx` / `icons.tsx` - loading state and the hand-drawn glyphs used inside primitives.
- `app-icon.tsx` - the only icon surface product code should use: `AppIcon` maps semantic names
  (`dashboard`, `voice`, `eyeOff`, `income`…) onto QingIcon glyphs (Apache-2.0, `qingicon-react`),
  inherits `currentColor`, defaults to `1em`, and stays `aria-hidden` unless a `label` is passed.
  Adding an icon is a registry entry here, never a direct glyph import at a call site, so stroke,
  optical size, and accessibility stay consistent across both visual styles.
- `command.tsx` - command palette primitives based on `cmdk`.
- `kbd.tsx` - keyboard hint display.
- `scroll-area.tsx` - shared scroll area primitive.
- `simple-toast.tsx` - lightweight toast surface (Sonner, bottom-right). `notify` exposes `success`/`error`/`message`/`loading`/`dismiss` plus `action(title, { id, actionLabel, onAction })` for persistent toasts with a button.
- `lib/utils.ts` - class-name merging helper.
- `styles/*.css` - the token contract and the per-style primitive forms. Tokens cover surfaces, ink, brand and semantic colors, shape, elevation, inset highlights, and motion durations/easings. The `html` background paint prevents a first-frame flash, and a zero-specificity `:where(...):focus-visible` outline styles raw interactive elements without overriding a primitive's own focus treatment. Desktop window dragging is declared explicitly by the Tauri title-bar component rather than by global runtime-specific selectors.

## Save Feedback

Two shapes, one rule: the surface that saved owns the receipt, and nothing else celebrates with it.

**Dialogs drain into a black hole.** `components/layout/ParticleDissolve.tsx` is mounted as the last
child of a form dialog while it saves (记一笔, the batch window, the card form). It hides the host's
children with `visibility` only — the layout must stay intact, because the field is measured from it —
makes the plate transparent (`.bubo-dissolve` in `styles/primitives.css`), and turns the window into
sand that drains through an hourglass throat into a singularity under the panel. `onDone` closes the
dialog once the throat collapses.

The window is rebuilt, not screenshotted: WKWebView does not rasterise a DOM snapshot through SVG
`foreignObject`, so the dialog is repainted into an offscreen canvas — plates and hairlines as rects,
real glyphs through `fillText`, images through `drawImage` — and the grains are sampled from those
pixels, so sand and surface always agree. Two things make a hundred thousand one-pixel grains
affordable: grains are written straight into a `Uint32Array` view of an `ImageData` (one store per
pixel, no canvas call per grain), and the filled buffer is blitted once with smoothing off. The
pitch widens automatically if a panel would exceed `maxGrains`.

Four properties carry the animation, all taken from the reference demo at its strongest settings.
**The release wave is the hourglass**: `start` grows with height from the base and with lateral
distance from the centre, so the bottom-middle drains first and the top corners go last. **The width
pinches as `(1 − p)^funnelPower`** toward the throat, which is what produces the cone rather than a
column. **Hybrid scatter** keeps the upper column tight and only loosens near the throat, so the
block reads as tipping into a funnel instead of puffing out. **The throat is drawn, not implied**:
lensing halo, accretion arcs, orbiting sparks, a pitch-black horizon with a photon ring, a core
repainted over the sand so grains visibly vanish into it, and a last pinpoint flash.

The sand is warm, not the window's own colour: each grain takes only the _luminance_ of its pixel
and looks that up on a five-stop ramp (`SAND_STOPS`, shadow → sunlit quartz), with roughly one grain
in seven pushed towards the shadow end for depth. The scrim fades on the drain's clock so the page
behind sharpens while sand is still on screen; `prefers-reduced-motion` skips the run entirely.

**Page-wide sweeps stay CSS.** `SaveGlow` covers the page for saves with no dialog of their own and
uses the `bubo-save-glow*` classes: four layers carry a literal spectrum rather than semantic tokens,
because this is decorative light, not a product colour: `__wave` is a 220vw rounded sheet whose curved
crest sweeps the window bottom-to-top and leaves colour behind; `__bloom` trails it with soft
multi-hue light; `__flare` is the thin bright front line; `__wash` is a vignette that holds colour on
the edges while the centre clears. Only `opacity` and `transform` animate and every blur is static, so
the effect stays on the compositor, and `prefers-reduced-motion` disables all four animation names.

Playback is deferred ~260ms so the closing dialog never sits on top of the wave; `lib/saveGlow.ts`
owns that rule, is called by the global mutation cache for record-creating tRPC paths, coalesces
within 700ms so a voice batch flashes once instead of once per row, and skips the paths whose dialog
dissolves itself (`cashflow.create`, `cashflow.update`, `cards.create`, `cards.update`) so one save is
never celebrated twice.

Two constraints are load-bearing in WebKit: no `mix-blend-mode` (blend over `filter: blur()` can drop
the layer) and no `contain: strict` on the full-viewport host (size containment collapses it).

## Date Surfaces

- `DateInput.tsx` is the only single-date control: it wraps HeroUI `DatePicker`/`Calendar`, stores
  `YYYY-MM-DD` strings, and takes its Chinese headings (`2026年11月`) and Monday week start from the
  `zh-CN` `I18nProvider` mounted in the renderer entry. Never re-declare those labels locally.
- `DateRangeField.tsx` is the only range control. The field itself is editable; the chevron next to
  it opens the shared quick ranges (本周 / 本月 / 上个月 / 最近一个季度 / 上个季度 / 半年 / 全年 /
  自定义) and `自定义` simply moves focus into the start segments. Shortcuts live in a `Dropdown`
  because HeroUI owns the calendar popover's open state — an outside pointer event would also close
  the surrounding modal.
- Both are style-agnostic: the popover chrome comes from HeroUI + our tokens, so bubo and Lumno
  differ only in surrounding primitives.

## Style Contract

`<html>` carries `data-style` (`bubo` = green brand, tight radius, flat hairline forms; `lumno` = blue brand, gray canvas with white cards, pill and gradient forms) and `data-theme` (`light`/`dark`). Components never branch on the style in TypeScript; only CSS does. A primitive that defines one branch renders unstyled in the other, so both branches plus the dark branch are mandatory. See [ADR 0019](../../decisions/0019-dual-visual-languages-and-drawn-primitives.md).

`data-font` (`default` / `plex` / `mono`) is the typography preference from 设置 → 外观.
`default` leaves each style's own face alone; `plex` and `mono` override both `--font-sans`
(what HeroUI/Tailwind body copy resolves to) and `--font-ui` (the style token) in
`globals.css`, because overriding only one leaves half the surfaces on the old face. Figures
keep `--font-mono` in all three so amount columns stay aligned.

## Shared State And Numeric Utilities

- `.bubo-row` is the one interactive-row treatment: hover uses `--row-hover`, `aria-selected="true"`
  uses `--row-selected` plus an inset accent bar, and `:focus-visible` draws an inset outline.
  Both tokens exist in all four style × mode blocks; rows supply their own height and divider.
- `.bubo-num` sets tabular figures (and `--font-mono` via `.bubo-num--mono`) so amounts keep
  their column width as digits change. Amounts also use the `--font-mono` alias rather than a
  literal font stack.
- Motion comes from `--dur-*` / `--ease-*`: `.bubo-route-enter` replays a 6px page entrance on
  navigation, `.bubo-rec-dot` / `.bubo-busy-dot` animate live capture states, and the
  `prefers-reduced-motion` block at the end of `primitives.css` disables all of them.

## Card Surfaces

- `.bubo-flipcard` / `.bubo-flipcard__inner` / `.bubo-flipcard__face` in `primitives.css`
  render the physical card used by the wallet: two faces on one 3D plane, rotated by
  `[data-flipped]`. Face radius and elevation branch per visual style (bubo 4px flat,
  Lumno 18px with a soft shadow) and the flip is disabled under `prefers-reduced-motion`.
- Do not stack two images to fake a card. The flip is the interaction, and each face must
  still read as a card (bank, last four, brand) when no scan has been uploaded.
- `.bubo-flipcard--gilt` adds the detail card's gold edge: a 1.5px metal-gradient ring drawn by a
  masked `::after` on each face, alternating champagne highlights with bronze shadows so it reads
  as foil rather than a yellow border. It is a pseudo-element, not a `border`, so it never shrinks
  the scan and never fights the per-brand gradient; keep it at hairline weight — thicker or with a
  glow it stops looking like a card edge.
- `.bubo-pile__layer` / `.bubo-pile__soft` own the motion and defocus of the wallet's pile view
  (top/scale per layer stay app-side, since they derive from depth). The spring plus the
  per-layer `--pile-delay` makes a selection ripple down the stack; `__soft` is the blurred twin
  of a face, oversized so its blur never exposes an edge. It is listed in the
  `prefers-reduced-motion` block too.
- `.bubo-wallet` / `.bubo-wallet__pocket` / `.bubo-wallet__card` are the 卡包 view: the pocket is
  the frosted glass (mixed from `--surface` plus the hairline scale so both themes stay glassy),
  it folds down on `[data-open="true"]`, and `__mark` turns its plus into a close mark. Card
  transforms stay app-side like the pile, and the trio is in the `prefers-reduced-motion` block.
  `__fan-hit` is the open sleeve's single pointer surface (z 19, above every card, below the
  pocket) and `__label` is the name chip the hovered card shows; a `[data-hover]` card swaps its
  480ms spring for a 160ms follow so the highlight tracks the pointer instead of trailing it.

## Data Flow

The renderer imports primitives from `@bubo/ui` and composes them into product-specific pages and panels under `apps/desktop/src/renderer/src`.

## Interfaces

Consumers import from `@bubo/ui`.

## Watchouts

- Keep product-specific finance logic out of this package.
- Match the surrounding renderer style and the token contract below before adding new primitives.
- Do not create duplicate primitives when an existing component can be extended safely.
- Shared UI source files carry AI headers; keep header `@gotcha` notes about package-level reuse, not one-off page behavior.
