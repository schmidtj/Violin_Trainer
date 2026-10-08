import type { FingerMark, FingerTone } from '../../components/Fingerboard'
import { centsBetween, midiOf, noteName, parsePitch, spell, type Midi, type SpelledPitch } from '../../music/pitch'
import { notesForSkills, type SkillId } from '../../music/skills'
import {
  FIRST_POSITION_RANGE,
  OPEN_STRING_MIDI,
  STRINGS,
  placementsFor,
  primaryPlacement,
  type ViolinString,
} from '../../music/violin'

export type ExplorerMode = 'explore' | 'tune'

/** A note the screen is showing, whether the bow is still on the string or not. */
export interface Sounding {
  midi: Midi
  hz: number
  /** Cents from `midi`, as the segmenter measured them. */
  cents: number
}

export interface MeterReading {
  cents: number | null
  /** Fine-tuner sentence in tune mode. Null when the meter's own words are enough. */
  advice: string | null
}

export const TRAIL_LIMIT = 8
export const NOTE_LINGER_MS = 8000
export const SESSION_MIN_MS = 30_000
/** Past the meter's 50 cent window she is on a different note, not a flat open string. */
const ON_STRING_CENTS = 50

const OPEN_STRING_BY_MIDI = new Map<Midi, ViolinString>(STRINGS.map((string) => [OPEN_STRING_MIDI[string], string]))

export function spellingFor(m: Midi, unlocked: readonly SkillId[]): SpelledPitch {
  for (const text of notesForSkills(unlocked)) {
    const pitch = parsePitch(text)
    if (midiOf(pitch) === m) return pitch
  }
  return spell(m)
}

export function labelFor(m: Midi, unlocked: readonly SkillId[]): string {
  return noteName(spellingFor(m, unlocked))
}

export function inFirstPosition(m: Midi): boolean {
  return m >= FIRST_POSITION_RANGE.low && m <= FIRST_POSITION_RANGE.high
}

export function openStringOf(m: Midi): ViolinString | undefined {
  return OPEN_STRING_BY_MIDI.get(m)
}

export function exploreMarks(m: Midi): FingerMark[] {
  const primary = primaryPlacement(m)
  if (!primary) return []
  return placementsFor(m).map((placement) => ({
    string: placement.string,
    spot: placement.spot.id,
    tone: placement.string === primary.string && placement.spot.id === primary.spot.id ? 'played' : 'hint',
  }))
}

export function tuneMarks(string: ViolinString, tone: FingerTone): FingerMark[] {
  return [{ string, spot: 'open', tone }]
}

export function pushTrail(trail: readonly Midi[], next: Midi): Midi[] {
  const start = Math.max(0, trail.length + 1 - TRAIL_LIMIT)
  return [...trail.slice(start), next]
}

export function shouldRecordSession(elapsedMs: number): boolean {
  return elapsedMs >= SESSION_MIN_MS
}

/**
 * Explore cents are measured from the note on the staff.
 * Tune cents are measured from the open string she picked, even when another note is closer.
 */
export function meterReading(input: {
  mode: ExplorerMode
  target: ViolinString | null
  frameHz: number | null
  note: Sounding | null
  sounding: boolean
  tolerance: number
}): MeterReading {
  if (input.mode === 'tune') {
    if (!input.target) return { cents: null, advice: null }
    const targetMidi = OPEN_STRING_MIDI[input.target]
    const cents = clean(tuneCents(input, targetMidi))
    return { cents, advice: tuneAdvice(cents, input.tolerance, input.note, targetMidi) }
  }
  return { cents: clean(exploreCents(input)), advice: null }
}

function tuneCents(
  input: { frameHz: number | null; note: Sounding | null; sounding: boolean },
  target: Midi,
): number | null {
  if (input.sounding && input.frameHz != null) return centsBetween(input.frameHz, target)
  if (input.note) return centsBetween(input.note.hz, target)
  return null
}

function exploreCents(input: { frameHz: number | null; note: Sounding | null; sounding: boolean }): number | null {
  if (input.sounding && input.frameHz != null && input.note) return centsBetween(input.frameHz, input.note.midi)
  if (input.note) return input.note.cents
  return null
}

function tuneAdvice(
  cents: number | null,
  tolerance: number,
  note: Sounding | null,
  target: Midi,
): string | null {
  if (cents == null) return null
  const aiming = note?.midi === target || Math.abs(cents) <= ON_STRING_CENTS
  if (!aiming) return 'Play the open string.'
  if (Math.abs(cents) <= tolerance) return null
  return cents < 0
    ? 'a little low (tighten / ask a grown-up to turn the fine tuner)'
    : 'a little high (loosen / ask a grown-up to turn the fine tuner)'
}

function clean(cents: number | null): number | null {
  if (cents == null || Number.isNaN(cents)) return null
  return cents
}
