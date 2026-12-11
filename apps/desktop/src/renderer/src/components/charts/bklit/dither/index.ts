/**
 * @purpose Expose installed Bklit dither exports.
 * @role    Registry entry point for chart pattern fills.
 * @deps    Bklit dither core and chart geometry contexts.
 * @gotcha  Pattern IDs must be unique per chart instance.
 */

export {
  type AreaColumnPoint,
  areaDitherPath,
  type BarRect,
  barDitherPath,
  bayerMatrix,
  type DitherMatrixSize,
  type DitherOptions,
  ditherFieldPath,
  ditherThreshold,
} from "./dither-core"
export {
  type DitherDirection,
  DitherPattern,
  type DitherPatternKind,
  type DitherPatternProps,
} from "./dither-pattern"
