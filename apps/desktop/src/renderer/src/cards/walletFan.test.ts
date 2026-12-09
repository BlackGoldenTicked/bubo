/**
 * @purpose Cover the wallet fan's area budget and the pointer-to-card mapping.
 * @role    Unit tests for `walletFan.ts`; no DOM, all coordinates are stage pixels.
 * @deps    Vitest and the fan geometry module.
 * @gotcha  Two properties matter and both are asserted here. The area one: `w · gap + ½R²Δθ` must
 *          clear 44×44 for every card count, otherwise the vertical spacing has drifted from its
 *          formula and the fan is unclickable again. The mapping one: a press on a visible strip
 *          must resolve to the card the eye sees, while a press in the empty wedge between faces
 *          still has to answer — that fallback is what makes the splay forgiving.
 */

import { describe, expect, it } from "vitest"
import {
  WALLET_GEOMETRY,
  cardAngle,
  cardRise,
  fanGap,
  fanOverflow,
  fanStep,
  hitCardIndex,
  sectorArea,
  sleeveTop,
  stageHeight,
  type Point,
} from "./walletFan"

const { cardWidth, cardHeight, cardTop, sleeveWidth, minTargetArea, originY } = WALLET_GEOMETRY

/** The centre of the strip card `index` shows above its neighbour, in stage coordinates. */
function stripeCenter(count: number, index: number, selected = false): Point {
  const top = sleeveTop(count) + cardTop - cardRise(count, index, selected)
  const originX = sleeveWidth / 2
  const originYPoint = top + cardHeight * originY
  const angle = (cardAngle(count, index) * Math.PI) / 180
  // `gap / 2` below the card's own top edge, on its centre line.
  const ly = -cardHeight * originY + fanGap(count) / 2
  return {
    x: originX - ly * Math.sin(angle),
    y: originYPoint + ly * Math.cos(angle),
  }
}

/** Where the fan's angles are measured from, in stage coordinates. */
function pivot(count: number): Point {
  return {
    x: sleeveWidth / 2,
    y:
      sleeveTop(count) +
      cardTop -
      fanGap(count) * ((count - 1) / 2) +
      cardHeight * originY -
      WALLET_GEOMETRY.rise,
  }
}

describe("fanGap", () => {
  it("stays zero for a sleeve that holds one card", () => {
    expect(fanGap(0)).toBe(0)
    expect(fanGap(1)).toBe(0)
  })

  it("gives every card the 44x44 target no matter how full the bank is", () => {
    for (let count = 2; count <= 12; count += 1) {
      const area = cardWidth * fanGap(count) + sectorArea(count)
      // Rounding to 0.1px is the only slack allowed here.
      expect(area).toBeGreaterThan(minTargetArea - 0.2)
    }
  })

  it("never exceeds the height at which the vertical strip alone would be enough", () => {
    const ceiling = minTargetArea / cardWidth
    for (let count = 2; count <= 40; count += 1) {
      expect(fanGap(count)).toBeLessThanOrEqual(ceiling + 0.1)
    }
  })

  it("grows with the card count, then settles", () => {
    expect(fanGap(2)).toBeLessThanOrEqual(fanGap(5))
    expect(fanGap(5)).toBeLessThanOrEqual(fanGap(8))
    expect(fanGap(8)).toBeLessThanOrEqual(fanGap(12))
  })
})

describe("stage geometry", () => {
  it("reserves exactly the room the open fan occupies", () => {
    expect(stageHeight(1)).toBe(WALLET_GEOMETRY.sleeveHeight + WALLET_GEOMETRY.rise)
    expect(stageHeight(6) - stageHeight(1)).toBeCloseTo(5 * fanGap(6) + fanOverflow(6), 5)
  })

  it("reserves the corner the outermost rotation throws above the sleeve", () => {
    expect(fanOverflow(1)).toBe(0)
    expect(fanOverflow(2)).toBeGreaterThan(0)
    // A wider arc lifts a corner higher; the stage must follow it rather than clip the fan.
    expect(fanOverflow(9)).toBeGreaterThan(fanOverflow(3))
  })

  it("keeps the fan symmetric around the middle card", () => {
    const count = 7
    const angles = Array.from({ length: count }, (_, index) => cardAngle(count, index))
    expect(angles.reduce((sum, angle) => sum + angle, 0)).toBeCloseTo(0, 6)
    expect(angles[0]).toBeCloseTo(-angles[count - 1]!, 6)
  })

  it("caps the step so a two-card sleeve does not splay", () => {
    expect(fanStep(2)).toBe(WALLET_GEOMETRY.stepMax)
    expect(fanStep(1)).toBe(0)
  })
})

describe("hitCardIndex", () => {
  it("resolves a single card without geometry", () => {
    expect(hitCardIndex({ x: 0, y: 0 }, 1)).toBe(0)
    expect(hitCardIndex({ x: 500, y: 500 }, 1)).toBe(0)
  })

  it("gives every visible strip to the card that owns it", () => {
    for (const count of [2, 3, 5, 6, 9]) {
      for (let index = 0; index < count; index += 1) {
        expect(hitCardIndex(stripeCenter(count, index), count)).toBe(index)
      }
    }
  })

  it("follows the selection lift, so the raised card keeps its own strip", () => {
    const count = 6
    const raised = stripeCenter(count, 0, true)
    expect(hitCardIndex(raised, count, 0)).toBe(0)
  })

  it("still answers in the empty wedge above the fan, by angle", () => {
    const count = 5
    const point = pivot(count)
    // Well above every card: nothing is under the pointer here.
    expect(hitCardIndex({ x: point.x, y: point.y - 220 }, count)).toBe(2)
  })

  it("clamps presses outside the arc to the nearest outer card", () => {
    const count = 5
    const point = pivot(count)
    const right = hitCardIndex({ x: point.x + 150, y: point.y - 150 }, count)
    const left = hitCardIndex({ x: point.x - 150, y: point.y - 150 }, count)
    expect(right).toBe(count - 1)
    expect(left).toBe(0)
  })

  it("never routes a press away from the face under it", () => {
    // The strip of card 3 sits above card 4 but below card 2; the topmost face wins.
    const count = 7
    const point = stripeCenter(count, 3)
    expect(hitCardIndex(point, count)).toBe(3)
  })
})
