import type { FingerSpot, SpotId, ViolinString } from '../music/violin'
import { FINGER_SPOTS, STRINGS } from '../music/violin'

/**
 * Distance from the nut toward the bridge, 0 to 1.
 * Even semitone steps hide the Suzuki tapes: low 2 and high 2 would sit
 * the same distance apart as every other step. These gaps pull low 2
 * against the 1 tape and high 2 against the 3 tape.
 */
const ALONG: Record<SpotId, number> = {
  open: 0,
  low1: 0.11,
  '1': 0.22,
  low2: 0.3,
  high2: 0.52,
  '3': 0.62,
  high3: 0.76,
  '4': 0.92,
}

const STRING_WIDTH: Record<ViolinString, number> = {
  G: 5,
  D: 4,
  A: 3,
  E: 2.5,
}

export const TAPE_SPOTS: readonly SpotId[] = ['1', 'high2', '3']

const SIZE = {
  md: { width: 280, height: 560, dot: 18 },
  lg: { width: 380, height: 760, dot: 26 },
} as const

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

export function layoutFingerboard(size: 'md' | 'lg'): FingerboardLayout {
  const spec = SIZE[size]
  const boardX = Math.round(spec.width * 0.14)
  const boardWidth = spec.width - boardX * 2
  const nutHeight = 14
  const nutY = Math.round(spec.height * 0.16)
  const boardTop = nutY - 6
  const boardBottom = spec.height - 52
  const board = {
    x: boardX,
    y: boardTop,
    width: boardWidth,
    height: boardBottom - boardTop,
    rx: 18,
  }
  const nut = {
    x: boardX - 6,
    y: nutY - nutHeight / 2,
    width: boardWidth + 12,
    height: nutHeight,
  }
  const travel = boardBottom - nutY - 28
  const spotY = (id: SpotId) => Math.round(nutY + ALONG[id] * travel)
  const inset = Math.round(boardWidth * 0.16)
  const left = boardX + inset
  const right = boardX + boardWidth - inset
  const strings: LaidString[] = STRINGS.map((id, index) => ({
    id,
    x: Math.round(left + ((right - left) * index) / (STRINGS.length - 1)),
    y1: nutY,
    y2: boardBottom - 8,
    width: STRING_WIDTH[id],
  }))
  const spots: LaidSpot[] = strings.flatMap((string) =>
    FINGER_SPOTS.map((spot) => ({
      string: string.id,
      spot,
      x: string.x,
      y: spotY(spot.id),
    })),
  )
  return {
    width: spec.width,
    height: spec.height,
    dotRadius: spec.dot,
    scroll: { cx: Math.round(spec.width / 2), cy: Math.round(nutY * 0.42), r: Math.round(spec.width * 0.09) },
    nut,
    board,
    strings,
    tapes: TAPE_SPOTS.map((spot) => ({
      spot,
      x1: boardX + 10,
      x2: boardX + boardWidth - 10,
      y: spotY(spot),
    })),
    spots,
    nameY: spec.height - 22,
  }
}
