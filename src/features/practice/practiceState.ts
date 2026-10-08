import { summarizeAttempt, type AttemptSummary } from '../../music/feedback'
import { accuracy, followerReducer, initFollower, type FollowerEvent, type FollowerState } from '../../music/scoreFollower'
import type { PlayableNote, SongId } from '../../music/song'
import type { SongAttempt } from '../../store/db'

export type Setup = { mode: 'wait' } | { mode: 'play-through' } | { mode: 'loop'; measure: number }

export interface Practice {
  allNotes: readonly PlayableNote[]
  setup: Setup
  follower: FollowerState
}

export type PracticeAction = FollowerEvent | { type: 'setup'; setup: Setup }

export function practiceNotes(allNotes: readonly PlayableNote[], setup: Setup): PlayableNote[] {
  return setup.mode === 'loop' ? allNotes.filter((n) => n.measureIndex === setup.measure) : [...allNotes]
}

export function initPractice(allNotes: readonly PlayableNote[], setup: Setup, centsTolerance: number): Practice {
  return {
    allNotes,
    setup,
    follower: initFollower(practiceNotes(allNotes, setup), { mode: setup.mode, centsTolerance }),
  }
}

export function practiceReducer(state: Practice, action: PracticeAction): Practice {
  if (action.type === 'setup') return initPractice(state.allNotes, action.setup, state.follower.centsTolerance)
  const follower = followerReducer(state.follower, action)
  return follower === state.follower ? state : { ...state, follower }
}

/** Measures that have at least one sounding note, so a loop never lands on an all-rest measure. */
export function playableMeasures(allNotes: readonly PlayableNote[]): number[] {
  return [...new Set(allNotes.map((n) => n.measureIndex))]
}

export type Stars = AttemptSummary['stars']

export const LOOP_REPS = 3

/** Fewer judged notes than this and a stopped attempt is a false start, not practice. */
export const MIN_JUDGED_NOTES = 3

export type ResultCard =
  | { kind: 'song'; summary: AttemptSummary; partial: boolean }
  | { kind: 'loop'; measure: number; reps: readonly Stars[] }

export type MicTrouble = 'denied' | 'error'

export type Phase =
  | { name: 'idle'; trouble?: MicTrouble }
  | { name: 'listening'; repStartedAt: number; reps: readonly Stars[] }
  | { name: 'demo'; index: number | null }
  | { name: 'results'; card: ResultCard }

export type PhaseEvent =
  | { type: 'listen'; at: number }
  | { type: 'mic-failed'; trouble: MicTrouble }
  | { type: 'rep-done'; stars: Stars; measure: number; at: number }
  | { type: 'finished'; card: ResultCard }
  | { type: 'demo-start' }
  | { type: 'demo-note'; index: number }
  | { type: 'stop' }

export function phaseReducer(phase: Phase, event: PhaseEvent): Phase {
  switch (event.type) {
    case 'listen':
      return { name: 'listening', repStartedAt: event.at, reps: [] }
    case 'mic-failed':
      return phase.name === 'listening' ? { name: 'idle', trouble: event.trouble } : phase
    case 'rep-done': {
      if (phase.name !== 'listening') return phase
      const reps = [...phase.reps, event.stars]
      return reps.length >= LOOP_REPS
        ? { name: 'results', card: { kind: 'loop', measure: event.measure, reps } }
        : { name: 'listening', repStartedAt: event.at, reps }
    }
    case 'finished':
      return phase.name === 'listening' ? { name: 'results', card: event.card } : phase
    case 'demo-start':
      return { name: 'demo', index: null }
    case 'demo-note':
      return phase.name === 'demo' ? { name: 'demo', index: event.index } : phase
    case 'stop':
      return { name: 'idle' }
  }
}

/** The attempt worth saving from where the follower stands now, or null for a false start. */
export function attemptFrom(
  practice: Practice,
  songId: SongId,
  startedAt: number,
  endedAt: number,
): { attempt: SongAttempt; summary: AttemptSummary } | null {
  const { follower, setup } = practice
  const finished = follower.status === 'finished'
  const results = finished ? follower.results : follower.results.slice(0, follower.position)
  if (results.length === 0 || (!finished && results.length < MIN_JUDGED_NOTES)) return null
  const notes = follower.notes.slice(0, results.length)
  const measures: SongAttempt['measures'] =
    setup.mode === 'loop'
      ? [setup.measure, setup.measure]
      : finished
        ? undefined
        : [notes[0].measureIndex, notes[notes.length - 1].measureIndex]
  return {
    attempt: {
      songId,
      startedAt,
      durationMs: endedAt - startedAt,
      mode: setup.mode,
      measures,
      results,
      accuracy: accuracy({ results }),
    },
    summary: summarizeAttempt(notes, results),
  }
}
