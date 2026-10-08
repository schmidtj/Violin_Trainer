import { midiOf, type SpelledPitch } from '../music/pitch'
import type { NoteVerdict } from '../music/results'
import type { Measure, Song, SongNote } from '../music/song'
import { FINGER_SPOTS, primaryPlacement } from '../music/violin'

/** Larger than VexFlow's default so a child can read the staff on a laptop. */
export const STAFF_SCALE = 1.6

const LINE_CHROME_PX = 110
const MEASURE_PX = 300
const MAX_MEASURES_PER_LINE = 4

export const THEME_FALLBACK = {
  brand: '#7a4cc2',
  good: '#2e9d5b',
  warn: '#e0a100',
  oops: '#e2665a',
} as const

export type ThemeName = keyof typeof THEME_FALLBACK

/** Reads a theme variable off the page, with the palette from index.css as fallback. */
export function themeColor(host: HTMLElement, name: ThemeName): string {
  const value = getComputedStyle(host).getPropertyValue(`--${name}`).trim()
  return value || THEME_FALLBACK[name]
}

/** VexFlow key string, for example `c#/5` or `bb/3`. */
export function vexKey(pitch: SpelledPitch): string {
  const accidental = pitch.alter === 1 ? '#' : pitch.alter === -1 ? 'b' : ''
  return `${pitch.step.toLowerCase()}${accidental}/${pitch.octave}`
}

/**
 * How many measures fit on one line at the child-readable scale.
 * Width is the staff's pixel width.
 */
export function measuresPerLine(containerWidthPx: number): number {
  const room = Math.max(0, containerWidthPx - LINE_CHROME_PX)
  const count = Math.floor(room / MEASURE_PX)
  return Math.min(MAX_MEASURES_PER_LINE, Math.max(1, count))
}

/** Chunks `count` measures into lines of `perLine`. Indexes are into the rendered slice. */
export function lineMeasureIndexes(count: number, perLine: number): number[][] {
  const size = Math.max(1, perLine)
  const lines: number[][] = []
  for (let start = 0; start < count; start += size) {
    const line: number[] = []
    for (let index = start; index < Math.min(count, start + size); index += 1) line.push(index)
    lines.push(line)
  }
  return lines
}

/**
 * Playable index for each note, or null for a rest.
 * Walks in the same order as `playableNotes`, so indexes stay stable when a loop
 * renders only some measures.
 */
export function playableIndexGrid(measures: readonly Measure[]): (number | null)[][] {
  let next = 0
  return measures.map((measure) => measure.map((note) => (note.pitch ? next++ : null)))
}

/** Finger number printed above a note. Open strings are 0. Rests and unplayable pitches return undefined. */
export function fingeringNumber(note: SongNote): number | undefined {
  if (!note.pitch) return undefined
  if (note.fingering) {
    return FINGER_SPOTS.find((spot) => spot.id === note.fingering?.spot)?.finger
  }
  return primaryPlacement(midiOf(note.pitch))?.spot.finger
}

export type NotePaint = 'plain' | 'current' | NoteVerdict

/**
 * The current note stays brand purple even when it also has a verdict,
 * so the place to play does not disappear under a result color.
 */
export function notePaint(
  playableIndex: number | null,
  currentIndex: number | undefined,
  verdicts: Partial<Record<number, NoteVerdict>> | undefined,
): NotePaint {
  if (playableIndex == null) return 'plain'
  if (playableIndex === currentIndex) return 'current'
  return verdicts?.[playableIndex] ?? 'plain'
}

export type StaffSong = Pick<Song, 'key' | 'timeSignature' | 'measures'>

export interface StaffDrawInput {
  song: StaffSong
  measureRange?: readonly [number, number]
  currentIndex?: number
  verdicts?: Partial<Record<number, NoteVerdict>>
  showFingerings?: boolean
  showNoteNames?: boolean
}
