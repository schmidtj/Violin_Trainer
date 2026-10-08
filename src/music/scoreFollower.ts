import type { DetectedNote } from '../audio/types'
import type { Midi } from './pitch'
import type { NoteResult, NoteVerdict, PracticeMode } from './results'
import type { PlayableNote } from './song'

export interface FollowerOptions {
  mode: PracticeMode
  centsTolerance: number
}

/**
 * Notes before `position` are judged. Notes at or after it are pending, and keep
 * the default `missed` verdict (or `wrong-note` once she has tried and missed it)
 * until she reaches them.
 */
export interface FollowerState extends FollowerOptions {
  notes: readonly PlayableNote[]
  position: number
  results: NoteResult[]
  status: 'playing' | 'finished'
  /** The note whose result changed most recently, for flashing feedback. */
  lastJudged: number | null
  /** The matched note still sounding, whose cents settle on its note-end. */
  sounding: { index: number; startTime: number } | null
}

export type FollowerEvent =
  | { type: 'note-start'; note: DetectedNote }
  | { type: 'note-end'; note: DetectedNote }
  | { type: 'restart' }

const LOOKAHEAD: Record<PracticeMode, number> = { wait: 1, loop: 1, 'play-through': 2 }

const ADVANCES_ON_WRONG_NOTE: Record<PracticeMode, boolean> = {
  wait: false,
  loop: false,
  'play-through': true,
}

export function initFollower(notes: readonly PlayableNote[], opts: FollowerOptions): FollowerState {
  return {
    mode: opts.mode,
    centsTolerance: opts.centsTolerance,
    notes,
    position: 0,
    results: notes.map((n) => ({
      index: n.index,
      expected: n.midi,
      played: null,
      cents: null,
      verdict: 'missed',
      wrongTries: [],
    })),
    status: notes.length === 0 ? 'finished' : 'playing',
    lastJudged: null,
    sounding: null,
  }
}

export function followerReducer(state: FollowerState, event: FollowerEvent): FollowerState {
  switch (event.type) {
    case 'restart':
      return initFollower(state.notes, state)
    case 'note-start':
      return state.status === 'finished' ? state : noteStart(state, event.note)
    case 'note-end':
      return noteEnd(state, event.note)
  }
}

/** Correct counts 1, out of tune counts half, wrong and missed count 0. */
export function accuracy(state: { results: readonly NoteResult[] }): number {
  const { results } = state
  if (results.length === 0) return 0
  const points = results.reduce((sum, r) => sum + VERDICT_POINTS[r.verdict], 0)
  return points / results.length
}

const VERDICT_POINTS: Record<NoteVerdict, number> = {
  correct: 1,
  'out-of-tune': 0.5,
  'wrong-note': 0,
  missed: 0,
}

/** Pitch detectors jump an octave, and a first-position beginner never really does. */
function sameNote(played: Midi, expected: Midi): boolean {
  const diff = Math.abs(played - expected)
  return diff === 0 || diff === 12
}

function tuneVerdict(cents: number, tolerance: number): NoteVerdict {
  return Math.abs(cents) <= tolerance ? 'correct' : 'out-of-tune'
}

function isRight(verdict: NoteVerdict): boolean {
  return verdict === 'correct' || verdict === 'out-of-tune'
}

function noteStart(state: FollowerState, note: DetectedNote): FollowerState {
  const { position, notes, results, mode } = state
  const ahead = notes
    .slice(position, position + 1 + LOOKAHEAD[mode])
    .findIndex((n) => sameNote(note.midi, n.midi))
  if (ahead === 0) return judgeMatch(state, position, note)

  // Checked before lookahead so restarting a phrase can't jump to a later copy of the same note.
  const previous = results[position - 1]
  if (previous && isRight(previous.verdict) && sameNote(note.midi, previous.expected)) return state

  if (ahead > 0) return judgeMatch(state, position + ahead, note)
  return judgeWrongNote(state, note)
}

function judgeMatch(state: FollowerState, index: number, note: DetectedNote): FollowerState {
  const results = state.results.map((r, i) =>
    i === index
      ? { ...r, played: r.expected, cents: note.cents, verdict: tuneVerdict(note.cents, state.centsTolerance) }
      : r,
  )
  return {
    ...moveTo(state, index + 1),
    results,
    lastJudged: index,
    sounding: { index, startTime: note.startTime },
  }
}

function judgeWrongNote(state: FollowerState, note: DetectedNote): FollowerState {
  const { position } = state
  const results = state.results.map((r, i): NoteResult =>
    i === position
      ? { ...r, played: note.midi, cents: null, verdict: 'wrong-note', wrongTries: [...r.wrongTries, note.midi] }
      : r,
  )
  const next = ADVANCES_ON_WRONG_NOTE[state.mode] ? moveTo(state, position + 1) : state
  return { ...next, results, lastJudged: position, sounding: null }
}

function noteEnd(state: FollowerState, note: DetectedNote): FollowerState {
  const { sounding } = state
  if (!sounding || sounding.startTime !== note.startTime) return state
  const results = state.results.map((r, i) =>
    i === sounding.index
      ? { ...r, cents: note.cents, verdict: tuneVerdict(note.cents, state.centsTolerance) }
      : r,
  )
  return { ...state, results, sounding: null }
}

function moveTo(state: FollowerState, position: number): FollowerState {
  return { ...state, position, status: position >= state.notes.length ? 'finished' : 'playing' }
}
