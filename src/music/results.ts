import type { Midi } from './pitch'

export type NoteVerdict = 'correct' | 'out-of-tune' | 'wrong-note' | 'missed'

/** How one written note went during a song attempt. */
export interface NoteResult {
  index: number
  expected: Midi
  /** What she actually played last for this note, if anything. */
  played: Midi | null
  cents: number | null
  verdict: NoteVerdict
  /** Wrong notes played while this note was the current target. */
  wrongTries: Midi[]
}

export type PracticeMode = 'wait' | 'loop' | 'play-through'
