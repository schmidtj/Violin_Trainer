import { midiOf, type SpelledPitch } from '../music/pitch'
import type { NoteVerdict } from '../music/results'
import type { Measure, Song, SongNote } from '../music/song'
import { FINGER_SPOTS, primaryPlacement, type ViolinString } from '../music/violin'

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

export const STRING_COLOR_FALLBACK: Record<ViolinString, string> = {
  G: '#1d64d8',
  D: '#f5c400',
  A: '#18181b',
  E: '#168a44',
}

/** Reads a theme variable off the page, with the palette from index.css as fallback. */
export function themeColor(host: HTMLElement, name: ThemeName): string {
  const value = getComputedStyle(host).getPropertyValue(`--${name}`).trim()
  return value || THEME_FALLBACK[name]
}

/** Reads the color-coded string color off the page, with the palette from index.css as fallback. */
export function stringColor(host: HTMLElement, string: ViolinString): string {
  const value = getComputedStyle(host).getPropertyValue(`--string-${string.toLowerCase()}`).trim()
  return value || STRING_COLOR_FALLBACK[string]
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

export interface NoteFingering {
  string: ViolinString
  finger: number
}

/** String and finger number printed above a note. Open strings are 0. Rests and unplayable pitches return undefined. */
export function noteFingering(note: SongNote): NoteFingering | undefined {
  if (!note.pitch) return undefined
  if (note.fingering) {
    const finger = FINGER_SPOTS.find((spot) => spot.id === note.fingering?.spot)?.finger
    return finger == null ? undefined : { string: note.fingering.string, finger }
  }
  const placement = primaryPlacement(midiOf(note.pitch))
  return placement ? { string: placement.string, finger: placement.spot.finger } : undefined
}

/** Finger number printed above a note. Open strings are 0. Rests and unplayable pitches return undefined. */
export function fingeringNumber(note: SongNote): number | undefined {
  return noteFingering(note)?.finger
}

export type NotePaint = 'plain' | 'current' | 'outside' | NoteVerdict

/**
 * The current note stays brand purple even when it also has a verdict,
 * so the place to play does not disappear under a result color.
 * Notes outside an active `noteRange` render muted so mid-measure section boundaries stay clear.
 */
export function notePaint(
  playableIndex: number | null,
  currentIndex: number | undefined,
  verdicts: Partial<Record<number, NoteVerdict>> | undefined,
  noteRange?: readonly [number, number],
): NotePaint {
  if (playableIndex == null) return 'plain'
  if (noteRange && (playableIndex < noteRange[0] || playableIndex > noteRange[1])) return 'outside'
  if (playableIndex === currentIndex) return 'current'
  return verdicts?.[playableIndex] ?? 'plain'
}

export type StaffSong = Pick<Song, 'key' | 'timeSignature' | 'measures'>

export interface StaffDrawInput {
  song: StaffSong
  measureRange?: readonly [number, number]
  /** Optional inclusive playable-note index range; notes outside it render dimmed without labels. */
  noteRange?: readonly [number, number]
  currentIndex?: number
  verdicts?: Partial<Record<number, NoteVerdict>>
  showFingerings?: boolean
  showNoteNames?: boolean
}
