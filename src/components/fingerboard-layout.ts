import type { FingerSpot, SpotId, ViolinString } from '../music/violin'
import { FINGER_SPOTS, STRINGS } from '../music/violin'

/**
 * Center-to-center distance, in dot diameters, from the nut toward the bridge.
 * Low 2 sits against the 1 tape and high 2 sits against the 3 tape.
 * The step between those two is longer, and still short enough to read as one finger.
 * Open–1 and 3–4 each leave a slot so low 1 or high 3 can appear without overlap.
 */
const TOUCH = 1.08
const MODEST = 1.72
const SLOT = 2.24

const ALONG: Record<SpotId, number> = {
  open: 0,
  low1: SLOT / 2,
  '1': SLOT,
  low2: SLOT + TOUCH,
  high2: SLOT + TOUCH + MODEST,
  '3': SLOT + TOUCH + MODEST + TOUCH,
  high3: SLOT + TOUCH + MODEST + TOUCH + SLOT / 2,
  '4': SLOT + TOUCH + MODEST + TOUCH + SLOT,
}

const STRING_WIDTH: Record<ViolinString, number> = {
  G: 5,
  D: 4,
  A: 3,
  E: 2.5,
}

const EXTRA_SPOTS: ReadonlySet<SpotId> = new Set(['low1', 'high3'])

export const TAPE_SPOTS: readonly SpotId[] = ['1', 'high2', '3']

const SIZE = {
  md: { width: 340, dot: 20 },
  lg: { width: 408, dot: 26 },
} as const

export interface FingerboardLayoutOptions {
  showAllSpots?: boolean
  reveal?: readonly SpotId[]
}

export interface LaidString {
  id: ViolinString
  x: number
  y1: number
  y2: number
  width: number
}

export interface LaidSpot {
  string: ViolinString
  spot: FingerSpot
  x: number
  y: number
}

export interface FingerboardLayout {
  width: number
  height: number
  dotRadius: number
  scroll: { cx: number; cy: number; r: number }
  nut: { x: number; y: number; width: number; height: number }
  board: { x: number; y: number; width: number; height: number; rx: number }
  strings: LaidString[]
  tapes: { spot: SpotId; x1: number; x2: number; y: number }[]
  spots: LaidSpot[]
  nameY: number
}

function shownSpots(options: FingerboardLayoutOptions | undefined): FingerSpot[] {
  const reveal = new Set(options?.reveal ?? [])
  return FINGER_SPOTS.filter((spot) => {
    if (!EXTRA_SPOTS.has(spot.id)) return true
    return options?.showAllSpots === true || reveal.has(spot.id)
  })
}

export function layoutFingerboard(size: 'md' | 'lg', options?: FingerboardLayoutOptions): FingerboardLayout {
  const spec = SIZE[size]
  const margin = 14
  const tagReserve = 42
  const boardX = margin
  const boardWidth = spec.width - margin * 2
  const nutHeight = 16
  const scrollR = Math.round(spec.dot * 1.05)
  const scrollCy = scrollR + 8
  const nutY = scrollCy + scrollR + Math.round(spec.dot * 0.85)
  const boardTop = nutY - 8
  const openY = nutY + nutHeight / 2
  const diameter = spec.dot * 2
  const yOf = (id: SpotId) => openY + Math.round(ALONG[id] * diameter)
  const lowest = yOf('4')
  const boardBottom = lowest + spec.dot + Math.round(spec.dot * 1.15)
  const board = {
    x: boardX,
    y: boardTop,
    width: boardWidth,
    height: boardBottom - boardTop,
    rx: 22,
  }
  const nut = {
    x: boardX - 4,
    y: nutY,
    width: boardWidth + 8,
    height: nutHeight,
  }
  const left = boardX + spec.dot + 10
  const right = boardX + boardWidth - spec.dot - tagReserve
  const strings: LaidString[] = STRINGS.map((id, index) => ({
    id,
    x: Math.round(left + ((right - left) * index) / (STRINGS.length - 1)),
    y1: openY,
    y2: boardBottom - 10,
    width: STRING_WIDTH[id],
  }))
  const visible = shownSpots(options)
  const spots: LaidSpot[] = strings.flatMap((string) =>
    visible.map((spot) => ({
      string: string.id,
      spot,
      x: string.x,
      y: yOf(spot.id),
    })),
  )
  const nameY = boardBottom + Math.round(spec.dot * 0.85)
  return {
    width: spec.width,
    height: nameY + Math.round(spec.dot * 0.65),
    dotRadius: spec.dot,
    scroll: { cx: Math.round(spec.width / 2), cy: scrollCy, r: scrollR },
    nut,
    board,
    strings,
    tapes: TAPE_SPOTS.map((spot) => ({
      spot,
      x1: boardX + 12,
      x2: boardX + boardWidth - 12,
      y: yOf(spot),
    })),
    spots,
    nameY,
  }
}
