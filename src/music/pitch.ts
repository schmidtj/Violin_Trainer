export type Step = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B'
export type Alter = -1 | 0 | 1

export interface SpelledPitch {
  step: Step
  alter: Alter
  octave: number
}

export type Midi = number & { readonly __brand: 'Midi' }

export const STEPS: readonly Step[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B']

const STEP_SEMITONES: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

const SHARP_SPELLINGS: readonly [Step, Alter][] = [
  ['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0],
  ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0],
]

const FLAT_SPELLINGS: readonly [Step, Alter][] = [
  ['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0],
  ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0],
]

export const A4_HZ = 440

export function midi(n: number): Midi {
  return n as Midi
}

export function midiOf(p: SpelledPitch): Midi {
  return midi((p.octave + 1) * 12 + STEP_SEMITONES[p.step] + p.alter)
}

export function spell(m: Midi, preferFlats = false): SpelledPitch {
  const [step, alter] = (preferFlats ? FLAT_SPELLINGS : SHARP_SPELLINGS)[((m % 12) + 12) % 12]
  return { step, alter, octave: Math.floor((m - alter) / 12) - 1 }
}

const PITCH_RE = /^([A-G])(#|b)?(-?\d)$/

/** Parses scientific pitch notation such as `C#5`, `Bb3`, or `A4`. */
export function parsePitch(text: string): SpelledPitch {
  const match = PITCH_RE.exec(text)
  if (!match) throw new Error(`Invalid pitch: ${text}`)
  const alter: Alter = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0
  return { step: match[1] as Step, alter, octave: Number(match[3]) }
}

export function pitchText(p: SpelledPitch): string {
  return `${p.step}${p.alter === 1 ? '#' : p.alter === -1 ? 'b' : ''}${p.octave}`
}

/** Letter name with an accidental symbol, without octave, for kid-facing labels. */
export function noteName(p: SpelledPitch): string {
  return `${p.step}${p.alter === 1 ? '♯' : p.alter === -1 ? '♭' : ''}`
}

export function midiToHz(m: number): number {
  return A4_HZ * 2 ** ((m - 69) / 12)
}

export function hzToMidiFloat(hz: number): number {
  return 69 + 12 * Math.log2(hz / A4_HZ)
}

/** Nearest semitone and how far `hz` sits from it, in cents (-50..50). */
export function nearestNote(hz: number): { midi: Midi; cents: number } {
  const exact = hzToMidiFloat(hz)
  const nearest = Math.round(exact)
  return { midi: midi(nearest), cents: (exact - nearest) * 100 }
}

export function centsBetween(hz: number, target: Midi): number {
  return (hzToMidiFloat(hz) - target) * 100
}
