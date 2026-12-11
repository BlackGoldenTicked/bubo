/**
 * @purpose Define renderer UI state atoms shared across pages.
 * @role    Client-side state module for view preferences and transient UI state.
 * @deps    Jotai atoms and local renderer state types.
 * @gotcha  Keep persisted finance data in the API/database layer, not UI atoms.
 */

import { atom } from "jotai"
import { atomWithStorage } from "jotai/utils"

/** Persisted theme choice; "system" follows the OS appearance. */
export type ThemePreference = "light" | "dark" | "system"

/** Concrete theme actually applied to the document and the native window. */
export type ResolvedTheme = "light" | "dark"

/**
 * Visual language applied to the document. "bubo" is the original flat green skin;
 * "lumno" is the crx-ui skin (gray page, white cards, pill controls, blue brand).
 * The two are independent: each ships its own light and dark token block.
 */
export type ThemeStyle = "bubo" | "lumno"

/**
 * Typography preference for the whole UI. "default" keeps whatever face the active
 * style ships; "plex" pins the bundled IBM Plex Sans; "mono" pins IBM Plex Mono so
 * every label aligns on the figure grid. Figures keep the mono stack in all three.
 */
export type FontFamily = "default" | "plex" | "mono"

/**
 * Color palette applied to all Bklit charts via `data-chart-palette` on `<html>`.
 * "bubo" tracks the active app skin; the rest are Bklit's curated multi-hue palettes.
 */
export type ChartPalette =
  | "bubo"
  | "primary"
  | "ocean"
  | "sunset"
  | "grove"
  | "vivid"
  | "monochrome"

/**
 * Visual style applied to Bklit charts via `data-chart-style` and `useChartTheme()`.
 * Controls fill richness, grid visibility, stroke weight, and bar rounding.
 */
export type ChartStyle = "rich" | "classic" | "minimal"

/** When true, every money amount renders masked (for demos, screenshots, or onlookers). */
export const amountsHiddenAtom = atomWithStorage<boolean>("bubo.amountsHidden", false)

/** Bumped by `playSaveGlow()` to replay the save glow; 0 means "never played". */
export const saveGlowNonceAtom = atom<number>(0)

/** Global voice capture overlay; transient, so it is a plain in-memory atom. */
export const voiceCaptureOpenAtom = atom<boolean>(false)

/** Theme preference applied by `useThemeEffect`; also read by the boot script in index.html. */
export const themePreferenceAtom = atomWithStorage<ThemePreference>("bubo.theme", "system")

/** Style preference applied by `useThemeEffect`; also read by the boot script in index.html. */
export const themeStyleAtom = atomWithStorage<ThemeStyle>("bubo.style", "bubo")

/** Typography preference applied by `useThemeEffect` as the `data-font` attribute. */
export const fontFamilyAtom = atomWithStorage<FontFamily>("bubo.font", "default")

/** Chart color palette applied by `useThemeEffect` as `data-chart-palette`. */
export const chartPaletteAtom = atomWithStorage<ChartPalette>("bubo.chartPalette", "primary")

/** Chart visual style applied by `useThemeEffect` as `data-chart-style`. */
export const chartStyleAtom = atomWithStorage<ChartStyle>("bubo.chartStyle", "rich")

/** Closing animation played after saving a modal form or voice batch. */
export type SaveAnimation = "owl" | "pixel-sand" | "none"

/** Persisted save animation choice read by `ParticleDissolve` and configured in Settings. */
export const saveAnimationAtom = atomWithStorage<SaveAnimation>("bubo.saveAnimation", "owl")

/** Polar chart treatments are independent of the palette and Cartesian drawing style. */
export type DonutStyle = "solid" | "patterned" | "ticks"
export type ProgressRingStyle = "solid" | "comet"

export const donutStyleAtom = atomWithStorage<DonutStyle>("bubo.donutStyle", "solid")
export const progressRingStyleAtom = atomWithStorage<ProgressRingStyle>(
  "bubo.progressRingStyle",
  "solid",
)

export type CartesianTreatment = "solid" | "patterned" | "ticks" | "comet"

export const barTreatmentAtom = atomWithStorage<CartesianTreatment>("bubo.barTreatment", "solid")
export const trendTreatmentAtom = atomWithStorage<CartesianTreatment>(
  "bubo.trendTreatment",
  "solid",
)
