/**
 * @purpose Own the wallet fan geometry: card angles, the vertical spacing that keeps every card
 *          hittable, and the pointer-to-card mapping.
 * @role    Pure functions shared by `CardWalletList` and its unit tests; no DOM, no React.
 * @deps    Nothing.
 * @gotcha  The cards rotate around one centre but each also rises by its own `gap`, so the fan is
 *          a stack of rotated rectangles, not a true circular sector. A press first follows the
 *          pixels: whichever card covers it wins, highest z first, which is exactly what the eye
 *          sees. Only a press in the empty wedges *between* cards falls back to the angular owner —
 *          that fallback is what makes the fan forgiving without ever re-routing a press that
 *          landed on a visible face. `gap` is derived from the 44x44 target area, never chosen by
 *          eye: tall enough that a card is reachable, small enough that a short bank keeps the
 *          sleeve's original height.
 */

export const WALLET_GEOMETRY = {
  sleeveWidth: 200,
  sleeveHeight: 126,
  /** Must match `.bubo-wallet__pocket` in primitives.css: the fan's hit field stops above it. */
  pocketHeight: 96,
  cardWidth: 168,
  /** Real bank cards are 86 x 54 mm. */
  cardHeight: Math.round(168 / (86 / 54)),
  /** Where the card's top edge rests while the sleeve is closed. */
  cardTop: 8,
  /** Open: how far the first card rises out of the sleeve. */
  rise: 66,
  /** Open: the whole fan spans at most this arc. */
  arc: 42,
  stepMax: 13,
  /** Open: the selected card lifts clear of the fan so a click has a visible result. */
  selectedLift: 10,
  /** CSS `transform-origin: 50% 80%`. */
  originY: 0.8,
  /** 44 x 44 CSS px, the smallest target that stays comfortable. */
  minTargetArea: 1936,
} as const

export interface Point {
  x: number
  y: number
}

/** Degrees between neighbouring cards. */
export function fanStep(count: number): number {
  if (count < 2) return 0
  return Math.min(WALLET_GEOMETRY.stepMax, WALLET_GEOMETRY.arc / (count - 1))
}

/** Area the angular split already grants one card: `½R²Δθ`, with R measured from the pivot up. */
export function sectorArea(count: number): number {
  const radius = WALLET_GEOMETRY.cardHeight * WALLET_GEOMETRY.originY
  const stepRad = (fanStep(count) * Math.PI) / 180
  return 0.5 * radius * radius * stepRad
}

/**
 * Vertical spacing between neighbouring cards, solved from the target area rather than hard-coded:
 * `(A_min − ½R²Δθ) / w`, clamped at zero. It grows with the card count, is bounded by
 * `A_min / w`, and stays zero for a short bank where the fan already has area to spare.
 */
export function fanGap(count: number): number {
  if (count < 2) return 0
  const { cardWidth, minTargetArea } = WALLET_GEOMETRY
  const shortfall = minTargetArea - sectorArea(count)
  if (shortfall <= 0) return 0
  // Rounded up, never down: the target is a floor, and 0.1px of slack here is a few px² there.
  return Math.ceil((shortfall / cardWidth) * 10) / 10
}

/**
 * How far the outermost card's rotated corner reaches above its resting top edge:
 * `hw·sinθ + oy·cosθ − oy`. The stage has to include it, or a full sleeve paints over the bank
 * above it — the rotation, not the rise, is what makes the fan taller than its spacing suggests.
 */
export function fanOverflow(count: number): number {
  const { cardWidth, cardHeight, originY } = WALLET_GEOMETRY
  const halfWidth = cardWidth / 2
  const up = cardHeight * originY
  const maxAngle = (Math.abs(cardAngle(count, Math.max(0, count - 1))) * Math.PI) / 180
  return Math.max(0, halfWidth * Math.sin(maxAngle) + up * Math.cos(maxAngle) - up)
}

/** Total height of the sleeve stage, including the room the fan needs when open. */
export function stageHeight(count: number): number {
  const { sleeveHeight, rise } = WALLET_GEOMETRY
  return sleeveHeight + rise + Math.max(0, count - 1) * fanGap(count) + fanOverflow(count)
}

/** Height of the stage that is the sleeve itself, i.e. where the fan's coordinates start. */
export function sleeveTop(count: number): number {
  return stageHeight(count) - WALLET_GEOMETRY.sleeveHeight
}

/** Rotation of one card, in degrees, positive clockwise. */
export function cardAngle(count: number, index: number): number {
  return (index - (count - 1) / 2) * fanStep(count)
}

/** Open-state vertical offset of one card, relative to its resting top edge. */
export function cardRise(count: number, index: number, selected: boolean): number {
  const { rise, selectedLift } = WALLET_GEOMETRY
  return rise + index * fanGap(count) + (selected ? selectedLift : 0)
}

/**
 * Whether a point lands on one card's rotated rectangle. `cardRise` is taken without the
 * selection lift, so callers that know which card is selected must pass its index.
 */
function coversCard(point: Point, count: number, index: number, selectedIndex: number): boolean {
  const { cardWidth, cardHeight, cardTop, originY, sleeveWidth } = WALLET_GEOMETRY
  const top = sleeveTop(count) + cardTop - cardRise(count, index, index === selectedIndex)
  const originX = sleeveWidth / 2
  const originYPoint = top + cardHeight * originY
  const angle = (cardAngle(count, index) * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)

  const px = point.x - originX
  const py = point.y - originYPoint
  // Undo the rotation so the card is axis-aligned again.
  const lx = px * cos + py * sin
  const ly = -px * sin + py * cos

  const halfWidth = cardWidth / 2
  const topEdge = -cardHeight * originY
  const bottomEdge = cardHeight * (1 - originY)
  return Math.abs(lx) <= halfWidth && ly >= topEdge && ly <= bottomEdge
}

/**
 * Which card a press at `point` belongs to, or `null` inside the collapsed root.
 * The point is in stage coordinates: (0, 0) is the sleeve container's top-left.
 * `selectedIndex` is the card that carries the selection lift, if the caller knows it.
 */
export function hitCardIndex(point: Point, count: number, selectedIndex = -1): number | null {
  if (count <= 0) return null
  if (count === 1) return 0

  // Pixels first: the highest card covering the point is the one the eye sees there. Ordered by
  // z (smallest index on top), so the first match is the visible face.
  for (let index = 0; index < count; index += 1) {
    if (coversCard(point, count, index, selectedIndex)) return index
  }

  // Nothing under the pointer: this is the wedge between two faces, and the fan still has to
  // answer — ownership by angle keeps the whole splay reachable instead of only the exact pixels.
  const { cardTop, cardHeight, originY, rise, sleeveWidth } = WALLET_GEOMETRY
  const center = (count - 1) / 2
  const pivotX = sleeveWidth / 2
  const pivotY = sleeveTop(count) + cardTop - rise - center * fanGap(count) + cardHeight * originY

  const dx = point.x - pivotX
  const dy = pivotY - point.y
  const stepRad = (fanStep(count) * Math.PI) / 180
  if (stepRad <= 0) return 0
  const raw = Math.round(Math.atan2(dx, dy) / stepRad + center)
  return Math.min(count - 1, Math.max(0, raw))
}
