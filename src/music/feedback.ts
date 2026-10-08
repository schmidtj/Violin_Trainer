import { noteName, spell, type Midi } from './pitch'
import type { NoteResult } from './results'
import { accuracy } from './scoreFollower'
import type { PlayableNote } from './song'
import { primaryPlacement, type Finger, type FingerSpot, type Placement, type SpotId, type ViolinString } from './violin'

export interface WrongNoteHint {
  text: string
  expectedPlacement?: Placement
  playedPlacement?: Placement
}

const ORDINAL: Record<Exclude<Finger, 0>, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }

const SPOT_PREFIX: Record<SpotId, string> = {
  open: '',
  low1: 'low ',
  '1': '',
  low2: 'low ',
  high2: 'high ',
  '3': '',
  high3: 'high ',
  '4': '',
}

function fingerPhrase(spot: FingerSpot, string: ViolinString): string {
  if (spot.finger === 0) return `the open ${string} string`
  return `your ${SPOT_PREFIX[spot.id]}${ORDINAL[spot.finger]} finger`
}

export function wrongNoteHint(expected: Midi, played: Midi): WrongNoteHint {
  const expectedPlacement = primaryPlacement(expected)
  const playedPlacement = primaryPlacement(played)
  if (!expectedPlacement) {
    return { text: `Listen for ${noteName(spell(expected))} and try again.`, playedPlacement }
  }
  const target = expectedPlacement.spot
  const tryTarget = `Try ${fingerPhrase(target, expectedPlacement.string)}.`
  if (!playedPlacement) {
    return { text: `That was too ${played > expected ? 'high' : 'low'}. ${tryTarget}`, expectedPlacement }
  }
  const placements = { expectedPlacement, playedPlacement }
  if (playedPlacement.string !== expectedPlacement.string) {
    return {
      text: `That was the ${playedPlacement.string} string. This note is on the ${expectedPlacement.string} string.`,
      ...placements,
    }
  }
  const finger = playedPlacement.spot.finger
  if (finger !== 0 && finger === target.finger) {
    const tooHigh = played > expected
    const slide = tooHigh
      ? finger > 1
        ? `Slide it back next to ${finger - 1}.`
        : 'Slide it back toward the scroll.'
      : finger < 4
        ? `Slide it up next to ${finger + 1}.`
        : 'Slide it up toward the bridge.'
    return { text: `Your ${ORDINAL[finger]} finger was too ${tooHigh ? 'high' : 'low'}. ${slide}`, ...placements }
  }
  return { text: tryTarget, ...placements }
}

export function tuningHint(cents: number, tolerance: number): string | null {
  const off = Math.abs(cents)
  if (off <= tolerance) return null
  const amount = off <= tolerance * 2 ? 'A little' : 'Too'
  return cents > 0
    ? `${amount} high. Roll your finger back toward the scroll.`
    : `${amount} low. Roll your finger up toward the bridge.`
}

export interface TroubleMeasure {
  measureIndex: number
  problems: number
}

export interface TuningTendency {
  spot: SpotId
  string: ViolinString
  avgCents: number
  count: number
}

export interface AttemptSummary {
  accuracy: number
  stars: 0 | 1 | 2 | 3
  troubleMeasures: TroubleMeasure[]
  tuning: TuningTendency[]
  message: string
}

const TUNING_TENDENCY_CENTS = 10

export function starsFor(score: number): AttemptSummary['stars'] {
  if (score >= 0.9) return 3
  if (score >= 0.7) return 2
  if (score >= 0.4) return 1
  return 0
}

const CHEER: Record<AttemptSummary['stars'], string> = {
  3: 'Great job!',
  2: 'Nice work!',
  1: 'Good try!',
  0: 'Good start!',
}

function hadTrouble(r: NoteResult): boolean {
  return r.verdict !== 'correct' || r.wrongTries.length > 0
}

function troubleMeasures(notes: readonly PlayableNote[], results: readonly NoteResult[]): TroubleMeasure[] {
  const problems = new Map<number, number>()
  results.forEach((r, i) => {
    if (!hadTrouble(r)) return
    const m = notes[i].measureIndex
    problems.set(m, (problems.get(m) ?? 0) + 1)
  })
  return [...problems]
    .map(([measureIndex, count]) => ({ measureIndex, problems: count }))
    .sort((a, b) => b.problems - a.problems || a.measureIndex - b.measureIndex)
}

function tuningTendencies(notes: readonly PlayableNote[], results: readonly NoteResult[]): TuningTendency[] {
  const groups = new Map<string, { placement: Placement; cents: number[] }>()
  results.forEach((r, i) => {
    if (r.cents === null) return
    const placement = primaryPlacement(notes[i].midi)
    if (!placement) return
    const key = `${placement.string}:${placement.spot.id}`
    const group = groups.get(key) ?? { placement, cents: [] }
    group.cents.push(r.cents)
    groups.set(key, group)
  })
  return [...groups.values()]
    .map(({ placement, cents }) => ({
      spot: placement.spot.id,
      string: placement.string,
      avgCents: cents.reduce((a, b) => a + b, 0) / cents.length,
      count: cents.length,
    }))
    .filter((t) => Math.abs(t.avgCents) > TUNING_TENDENCY_CENTS)
    .sort((a, b) => Math.abs(b.avgCents) - Math.abs(a.avgCents))
}

/** `results[i]` is the result for `notes[i]`, as the score follower produces them. */
export function summarizeAttempt(notes: readonly PlayableNote[], results: readonly NoteResult[]): AttemptSummary {
  const score = accuracy({ results })
  const stars = starsFor(score)
  const trouble = troubleMeasures(notes, results)
  const worst = trouble[0]
  const message = worst
    ? `${CHEER[stars]} Measure ${worst.measureIndex + 1} was tricky. Let's play it slowly 3 times.`
    : 'Perfect! Every note was right and in tune.'
  return { accuracy: score, stars, troubleMeasures: trouble, tuning: tuningTendencies(notes, results), message }
}
