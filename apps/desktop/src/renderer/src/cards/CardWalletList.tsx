/**
 * @purpose Render the wallet as bank card holders ("卡包"), one frosted sleeve per bank.
 * @role    Third view of the card wallet column, next to the flat list and the card piles.
 * @deps    useCardScan, the shared card face bits, `.bubo-wallet` in primitives.css, and the fan
 *          geometry in `walletFan.ts`.
 * @gotcha  The sleeve is pure geometry, not state: closed, each card behind the front one sits
 *          STACK_STEP higher and slightly narrower so a pocket reads as N cards; open, every card
 *          rises by `rise + index · fanGap`, which is what gives each one a reachable strip of its
 *          own instead of a shared wedge. Ordering comes from `frontFirst` (same rule as the pile),
 *          so the selected card is always the one at the front of the sleeve instead of a second
 *          ordering kept in state. The stage reserves the whole open fan up front — a sleeve that
 *          grew on open would shove the rail under the pointer. While open, pointer input is read
 *          by one angular field above the cards (`__fan-hit`): the cards overlap by design, so DOM
 *          hit testing would hand every press to the topmost one. The pocket (z-index 20) stays
 *          above both on purpose.
 */

import { useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react"
import type { CardSummary } from "@bubo/shared/contracts"
import { CardFacePlaceholder, cardFaceBackground } from "./CardVisual"
import { useCardScan } from "./useCardScan"
import {
  WALLET_GEOMETRY,
  cardAngle,
  cardRise,
  fanGap,
  fanOverflow,
  hitCardIndex,
  stageHeight,
} from "./walletFan"

/** Closed hover: the tops lift out of the rim, the sleeve's "breath". */
const HOVER_LIFT = 7
/** Closed: every card behind the front one rises this much, the "N cards in here" read. */
const STACK_STEP = 5
const STACK_SCALE = 0.02
/** Open: how far a highlighted card lifts above its slot — small enough not to move the fan. */
const HOVER_PICK_LIFT = 2

const { sleeveWidth, sleeveHeight, cardWidth, cardHeight, cardTop, rise, pocketHeight } =
  WALLET_GEOMETRY

interface CardWalletListProps {
  /** Bank name → its cards, already ordered by the page. */
  groups: Array<[string, CardSummary[]]>
  selectedId: string | null
  onSelect: (card: CardSummary) => void
}

export function CardWalletList({ groups, selectedId, onSelect }: CardWalletListProps) {
  return (
    <div className="flex flex-col items-center gap-4 px-3 pb-6 pt-1">
      {groups.map(([bank, bankCards]) => (
        <WalletSleeve
          key={bank}
          bank={bank}
          cards={frontFirst(bankCards, selectedId)}
          selectedId={selectedId}
          onSelect={onSelect}
        />
      ))}
    </div>
  )
}

/** Selected card first (it owns the front of the sleeve), the rest keep page order. */
function frontFirst(cards: CardSummary[], selectedId: string | null): CardSummary[] {
  const index = cards.findIndex((card) => String(card.id) === selectedId)
  if (index <= 0) return cards
  return [cards[index]!, ...cards.filter((_, i) => i !== index)]
}

/**
 * One bank's holder. Hovering lifts the card tops out of the rim; pressing the pocket opens it
 * and fans the cards up, pressing the pocket again tucks them back in. While open, moving the
 * pointer across the fan highlights the card a press would select.
 */
function WalletSleeve({
  bank,
  cards,
  selectedId,
  onSelect,
}: {
  bank: string
  cards: CardSummary[]
  selectedId: string | null
  onSelect: (card: CardSummary) => void
}) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const count = cards.length
  const gap = fanGap(count)
  const overflow = fanOverflow(count)
  const lift = hovered && !open ? -HOVER_LIFT : 0
  // `frontFirst` puts the selected card at the front, so its extra lift is always on index 0.
  const selectedIndex = cards.length > 0 && String(cards[0]!.id) === selectedId ? 0 : -1

  /** The stage is the anchor the fan mapping is written against, independent of scroll. */
  function cardIndexAt(clientX: number, clientY: number): number | null {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return null
    return hitCardIndex({ x: clientX - rect.left, y: clientY - rect.top }, count, selectedIndex)
  }

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    // Touch has no hover phase: the press itself resolves the card.
    if (event.pointerType !== "mouse") return
    setHoverIndex(cardIndexAt(event.clientX, event.clientY))
  }

  function handlePick(event: MouseEvent<HTMLDivElement>) {
    const index = cardIndexAt(event.clientX, event.clientY)
    if (index == null) return
    const card = cards[index]
    if (card) onSelect(card)
  }

  function toggle() {
    setOpen((value) => {
      if (value) setHoverIndex(null)
      return !value
    })
  }

  return (
    <div
      ref={stageRef}
      className="bubo-wallet"
      data-open={open}
      style={{ width: sleeveWidth, height: stageHeight(count) }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div className="bubo-wallet__sleeve" style={{ width: sleeveWidth, height: sleeveHeight }}>
        {cards.map((card, index) => {
          const selected = String(card.id) === selectedId
          const highlighted = open && hoverIndex === index
          const transform = open
            ? `translate(-50%, ${-(cardRise(count, index, selected) + (highlighted ? HOVER_PICK_LIFT : 0))}px) rotate(${cardAngle(count, index)}deg)`
            : `translate(-50%, ${lift - STACK_STEP * index}px) scale(${1 - STACK_SCALE * index})`
          return (
            <button
              key={String(card.id)}
              type="button"
              onClick={() => {
                // The fan field owns the pointer while open (the cards sit underneath it), so this
                // stays the keyboard path: Enter on a focused card always selects it.
                onSelect(card)
                setOpen(true)
              }}
              aria-selected={selected}
              aria-label={`${card.bank} ${card.name}${card.numberLast4 ? ` •••• ${card.numberLast4}` : ""}`}
              data-hover={highlighted ? "true" : undefined}
              className="bubo-wallet__card"
              style={
                {
                  top: cardTop,
                  // Every card stays below the fan field (19) and below the pocket (20): the field
                  // must keep receiving pointer moves even while one card is highlighted, or the
                  // highlight freezes as soon as the pointer crosses it. The highlighted card only
                  // needs to clear its neighbours (17 down to 1).
                  zIndex: highlighted ? 18 : Math.max(1, 17 - index),
                  width: cardWidth,
                  height: cardHeight,
                  transform,
                  "--wallet-delay": `${index * 40}ms`,
                } as CSSProperties
              }
            >
              <span
                className="relative block h-full w-full overflow-hidden rounded-[7px]"
                style={{
                  boxShadow:
                    selected && open
                      ? "0 0 0 1.5px var(--accent), 0 12px 24px rgba(16, 24, 20, 0.24)"
                      : highlighted
                        ? "0 0 0 1.5px var(--accent), 0 14px 26px rgba(16, 24, 20, 0.22)"
                        : "0 0 0 1px var(--hair-3), 0 8px 18px rgba(16, 24, 20, 0.16)",
                }}
              >
                <WalletCardFace card={card} />
                {highlighted && (
                  <span className="bubo-wallet__label" aria-hidden="true">
                    {card.name}
                    {card.numberLast4 ? ` •••• ${card.numberLast4}` : ""}
                  </span>
                )}
              </span>
            </button>
          )
        })}

        {open && (
          // The fan above the pocket. Pointer surface only: every card stays a real button for
          // keyboard and assistive tech, so this layer is hidden from both.
          <div
            className="bubo-wallet__fan-hit"
            aria-hidden="true"
            style={{
              top: -(rise + (count - 1) * gap + overflow),
              height: rise + (count - 1) * gap + overflow + (sleeveHeight - pocketHeight),
            }}
            onPointerMove={handleMove}
            onPointerLeave={() => setHoverIndex(null)}
            onClick={handlePick}
          />
        )}

        <button
          type="button"
          className="bubo-wallet__pocket"
          aria-expanded={open}
          aria-label={`${open ? "收起" : "打开"} ${bank} 卡包`}
          onClick={toggle}
        >
          <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold">{bank}</span>
          <span className="shrink-0 text-[10px] tabular-nums text-[var(--ink-3)]">{count} 张</span>
          <span className="bubo-wallet__mark" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

/** One face: the front scan when it exists, else the same compact placeholder the pile uses. */
function WalletCardFace({ card }: { card: CardSummary }) {
  const front = useCardScan(card, "front")
  if (front.data) {
    return <img src={front.data} alt="" className="h-full w-full object-cover" draggable={false} />
  }
  return (
    <span className="block h-full w-full" style={{ background: cardFaceBackground(card) }}>
      <CardFacePlaceholder card={card} side="front" compact />
    </span>
  )
}
