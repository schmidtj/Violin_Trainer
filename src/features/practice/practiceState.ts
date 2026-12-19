import { summarizeAttempt, type AttemptSummary } from '../../music/feedback'
import type { NoteResult, PracticeMode } from '../../music/results'
import { accuracy, followerReducer, initFollower, type FollowerEvent, type FollowerState } from '../../music/scoreFollower'
import { SECTION_REPS, type SongPlan, type SongSection, type SongStage } from '../../music/sections'
import type { PlayableNote, SongId } from '../../music/song'
import type { SongAttempt } from '../../store/db'

export type Setup =
  | { mode: 'guided'; stageIndex: number; sectionIndex: number }
  | { mode: 'play-through' }

export interface Practice {
  allNotes: readonly PlayableNote[]
  plan: SongPlan
  setup: Setup
  follower: FollowerState
}

export type PracticeAction = FollowerEvent | { type: 'setup'; setup: Setup }

export const LOOP_REPS = SECTION_REPS

/** Fewer judged notes than this and a stopped attempt is a false start, not practice. */
export const MIN_JUDGED_NOTES = 3

/** Minimum smoothness score (0..1) for a completed section rep to count toward unlocking the next section. */
export const CLEAN_REP_THRESHOLD = 0.7

export function activeStage(plan: SongPlan, setup: Setup): SongStage | undefined {
  if (setup.mode !== 'guided') return undefined
  return plan.stages[setup.stageIndex]
}

export function activeSection(plan: SongPlan, setup: Setup): SongSection | undefined {
  if (setup.mode !== 'guided') return undefined
  return plan.stages[setup.stageIndex]?.sections[setup.sectionIndex]
}

export function practiceNotes(allNotes: readonly PlayableNote[], plan: SongPlan, setup: Setup): PlayableNote[] {
  const section = activeSection(plan, setup)
  if (!section) return [...allNotes]
  return allNotes.slice(section.startIndex, section.endIndex + 1)
}

function followerModeFor(plan: SongPlan, setup: Setup): PracticeMode {
  if (setup.mode === 'play-through') return 'play-through'
  const stage = activeStage(plan, setup)
  return stage && stage.sections.length > 1 ? 'loop' : 'wait'
}

export function initPractice(
  allNotes: readonly PlayableNote[],
  plan: SongPlan,
  setup: Setup,
  centsTolerance: number,
): Practice {
  return {
    allNotes,
    plan,
    setup,
    follower: initFollower(practiceNotes(allNotes, plan, setup), {
      mode: followerModeFor(plan, setup),
      centsTolerance,
    }),
  }
}

export function practiceReducer(state: Practice, action: PracticeAction): Practice {
  if (action.type === 'setup') {
    return initPractice(state.allNotes, state.plan, action.setup, state.follower.centsTolerance)
  }
  const follower = followerReducer(state.follower, action)
  return follower === state.follower ? state : { ...state, follower }
}

/**
 * Smoothness score for a completed section repetition:
 * - First-try in-tune note: 1
 * - Out-of-tune note or right note after a wrong try: 0.5
 * - Wrong or missed note: 0
 */
export function cleanRepScore(results: readonly NoteResult[]): number {
  if (results.length === 0) return 0
  let points = 0
  for (const r of results) {
    if (r.verdict === 'correct' && r.wrongTries.length === 0) points += 1
    else if (r.verdict === 'correct' || r.verdict === 'out-of-tune') points += 0.5
  }
  return points / results.length
}

export function isCleanRep(results: readonly NoteResult[]): boolean {
  return cleanRepScore(results) >= CLEAN_REP_THRESHOLD
}

export type Stars = AttemptSummary['stars']

export interface RepNote {
  tone: 'good' | 'retry'
  text: string
}

export type ResultCard =
  | {
      kind: 'section-done'
      stageIndex: number
      stageTitle: string
      sectionIndex: number
      sectionLabel: string
      totalSections: number
      nextSectionIndex: number
      nextSectionLabel: string
      repsRequired: number
      stars: Stars
    }
  | {
      kind: 'stage-done'
      completedStageIndex: number
      completedStageTitle: string
      nextStageIndex: number
      nextStageTitle: string
      nextStageSectionCount: number
      stars: Stars
    }
  | {
      kind: 'section-paused'
      stageIndex: number
      stageTitle: string
      sectionIndex: number
      sectionLabel: string
      repsDone: number
      repsRequired: number
    }
  | {
      kind: 'song'
      summary: AttemptSummary
      partial: boolean
      finishedLadder?: boolean
    }

export type MicTrouble = 'denied' | 'error'

export type Phase =
  | { name: 'idle'; trouble?: MicTrouble }
  | {
      name: 'listening'
      repStartedAt: number
      repsDone: number
      repsRequired: number
      repNote: RepNote | null
    }
  | { name: 'demo'; index: number | null }
  | { name: 'results'; card: ResultCard }

export type PhaseEvent =
  | { type: 'listen'; at: number; repsDone: number; repsRequired: number }
  | { type: 'mic-failed'; trouble: MicTrouble }
  | { type: 'rep-progress'; repsDone: number; repNote: RepNote; at: number }
  | { type: 'finished'; card: ResultCard }
  | { type: 'demo-start' }
  | { type: 'demo-note'; index: number }
  | { type: 'stop' }

export function phaseReducer(phase: Phase, event: PhaseEvent): Phase {
  switch (event.type) {
    case 'listen':
      return {
        name: 'listening',
        repStartedAt: event.at,
        repsDone: event.repsDone,
        repsRequired: event.repsRequired,
        repNote: null,
      }
    case 'mic-failed':
      return phase.name === 'listening' ? { name: 'idle', trouble: event.trouble } : phase
    case 'rep-progress':
      return phase.name === 'listening'
        ? {
            ...phase,
            repStartedAt: event.at,
            repsDone: event.repsDone,
            repNote: event.repNote,
          }
        : phase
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

export function repMilestoneText(repsDone: number, repsRequired: number): string {
  const remaining = repsRequired - repsDone
  if (remaining === 1) return `Awesome! ${repsDone} of ${repsRequired} — one more time!`
  return `Nice! ${repsDone} of ${repsRequired} — play it again!`
}

/** The attempt worth saving from where the follower stands now, or null for a false start. */
export function attemptFrom(
  practice: Practice,
  songId: SongId,
  startedAt: number,
  endedAt: number,
): { attempt: SongAttempt; summary: AttemptSummary } | null {
  const { follower, setup, plan } = practice
  const finished = follower.status === 'finished'
  const results = finished ? follower.results : follower.results.slice(0, follower.position)
  if (results.length === 0 || (!finished && results.length < MIN_JUDGED_NOTES)) return null
  const notes = follower.notes.slice(0, results.length)
  const stage = activeStage(plan, setup)
  const section = activeSection(plan, setup)
  const isPartialSection = setup.mode === 'guided' && stage !== undefined && stage.sections.length > 1
  const measures: SongAttempt['measures'] = isPartialSection && section
    ? section.measureRange
    : finished
      ? undefined
      : [notes[0].measureIndex, notes[notes.length - 1].measureIndex]
  return {
    attempt: {
      songId,
      startedAt,
      durationMs: endedAt - startedAt,
      mode: follower.mode,
      measures,
      results,
      accuracy: accuracy({ results }),
    },
    summary: summarizeAttempt(notes, results),
  }
}
