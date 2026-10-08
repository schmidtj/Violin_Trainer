const SCALE = 2
const SPACING = 10
/** VexFlow's default space above the top line, in staff spaces. */
const HEADROOM = 4
const STAFF_SPACES = 4
/**
 * The treble clef is taller than B5, which sits about two spaces above the staff.
 * G3 needs three ledger lines below the staff. The larger side is used on both
 * ends so the five lines stay in the middle of the card.
 */
const ABOVE_SPACES = 5.6
const BELOW_SPACES = 3.8

export interface FlashcardMetrics {
  scale: number
  staveX: number
  staveY: number
  staveWidth: number
  logicalWidth: number
  logicalHeight: number
  topLine: number
  bottomLine: number
}

export function flashcardMetrics(staveWidth = 250): FlashcardMetrics {
  const side = Math.max(ABOVE_SPACES, BELOW_SPACES) * SPACING
  const staveX = 12
  const staveY = side - HEADROOM * SPACING
  const topLine = staveY + HEADROOM * SPACING
  const bottomLine = topLine + STAFF_SPACES * SPACING
  return {
    scale: SCALE,
    staveX,
    staveY,
    staveWidth,
    logicalWidth: staveX + staveWidth + 18,
    logicalHeight: bottomLine + side,
    topLine,
    bottomLine,
  }
}
