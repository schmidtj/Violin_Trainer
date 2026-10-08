import { midi, type Midi } from './pitch'

export type ViolinString = 'G' | 'D' | 'A' | 'E'

export const STRINGS: readonly ViolinString[] = ['G', 'D', 'A', 'E']

export const OPEN_STRING_MIDI: Record<ViolinString, Midi> = {
  G: midi(55),
  D: midi(62),
  A: midi(69),
  E: midi(76),
}

export type Finger = 0 | 1 | 2 | 3 | 4

export type SpotId = 'open' | 'low1' | '1' | 'low2' | 'high2' | '3' | 'high3' | '4'

export interface FingerSpot {
  id: SpotId
  finger: Finger
  /** Semitones above the open string in first position. */
  semitones: number
  label: string
}

/** First-position finger spots, ordered from the scroll toward the bridge. */
export const FINGER_SPOTS: readonly FingerSpot[] = [
  { id: 'open', finger: 0, semitones: 0, label: 'Open' },
  { id: 'low1', finger: 1, semitones: 1, label: 'Low 1' },
  { id: '1', finger: 1, semitones: 2, label: '1' },
  { id: 'low2', finger: 2, semitones: 3, label: 'Low 2' },
  { id: 'high2', finger: 2, semitones: 4, label: 'High 2' },
  { id: '3', finger: 3, semitones: 5, label: '3' },
  { id: 'high3', finger: 3, semitones: 6, label: 'High 3' },
  { id: '4', finger: 4, semitones: 7, label: '4' },
]

export interface Placement {
  string: ViolinString
  spot: FingerSpot
}

export const FIRST_POSITION_RANGE = {
  low: OPEN_STRING_MIDI.G,
  high: midi(OPEN_STRING_MIDI.E + 7),
} as const

export function placementMidi(p: Placement): Midi {
  return midi(OPEN_STRING_MIDI[p.string] + p.spot.semitones)
}

/** Every first-position way to play `m`, lowest string first. */
export function placementsFor(m: Midi): Placement[] {
  return STRINGS.flatMap((string) =>
    FINGER_SPOTS.filter((spot) => OPEN_STRING_MIDI[string] + spot.semitones === m).map((spot) => ({
      string,
      spot,
    })),
  )
}

/**
 * The fingering a Suzuki Book 1 student is taught: an open string over a fourth
 * finger, otherwise the only first-position option.
 */
export function primaryPlacement(m: Midi): Placement | undefined {
  const options = placementsFor(m)
  return options.find((p) => p.spot.id === 'open') ?? options[0]
}
