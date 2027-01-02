import { summarizeAttempt, type AttemptSummary } from '../../music/feedback'
import type {
  MasteryLevelUp,
  MasteryPlan,
  MasteryStep,
  MasteryStepKind,
} from '../../music/masteryAnalysis'
import type { NoteResult, PracticeMode } from '../../music/results'
import { accuracy, followerReducer, initFollower, type FollowerEvent, type FollowerState } from '../../music/scoreFollower'
import { SECTION_REPS, type SongPlan, type SongSection, type SongStage } from '../../music/sections'
import type { PlayableNote, SongId } from '../../music/song'
import {
  smoothnessScore,
  type PolishRound,
  type PolishStep,
  type PolishStepKind,
} from '../../music/songAnalysis'
import type { SongAttempt } from '../../store/db'

export type Setup =
  | { mode: 'guided'; stageIndex: number; sectionIndex: number }
  | { mode: 'polish'; stepIndex: number }
  | { mode: 'mastery'; stepIndex: number }
  | { mode: 'play-through' }

export interface Practice {
  allNotes: readonly PlayableNote[]
  plan: SongPlan
  setup: Setup
  polishRound?: PolishRound
  masteryPlan?: MasteryPlan
  follower: FollowerState
}

export type PracticeAction =
  | FollowerEvent
  | { type: 'setup'; setup: Setup; polishRound?: PolishRound; masteryPlan?: MasteryPlan }

export const LOOP_REPS = SECTION_REPS

/** Fewer judged notes than this and a stopped attempt is a false start, not practice. */
export const MIN_JUDGED_NOTES = 3

/** Minimum smoothness score (0..1) for a completed section rep to count toward unlocking the next section. */
export const CLEAN_REP_THRESHOLD = 0.7

export function activePolishStep(polishRound: PolishRound | undefined, setup: Setup): PolishStep | undefined {
  if (setup.mode !== 'polish' || !polishRound) return undefined
  return polishRound.steps[setup.stepIndex]
}

export function activeMasteryStep(masteryPlan: MasteryPlan | undefined, setup: Setup): MasteryStep | undefined {
  if (setup.mode !== 'mastery' || !masteryPlan) return undefined
  return masteryPlan.steps[setup.stepIndex]
}

function activeStepTarget(
  setup: Setup,
  polishRound?: PolishRound,
  masteryPlan?: MasteryPlan,
): { stageIndex: number; sectionIndex: number } | undefined {
  if (setup.mode === 'guided') return setup
  if (setup.mode === 'polish') return activePolishStep(polishRound, setup)
  if (setup.mode === 'mastery') return activeMasteryStep(masteryPlan, setup)
  return undefined
}

export function activeStage(
  plan: SongPlan,
  setup: Setup,
  polishRound?: PolishRound,
  masteryPlan?: MasteryPlan,
): SongStage | undefined {
  const target = activeStepTarget(setup, polishRound, masteryPlan)
  return target ? plan.stages[target.stageIndex] : undefined
}

export function activeSection(
  plan: SongPlan,
  setup: Setup,
  polishRound?: PolishRound,
  masteryPlan?: MasteryPlan,
): SongSection | undefined {
  const target = activeStepTarget(setup, polishRound, masteryPlan)
  return target ? plan.stages[target.stageIndex]?.sections[target.sectionIndex] : undefined
}

export function practiceNotes(
  allNotes: readonly PlayableNote[],
  plan: SongPlan,
  setup: Setup,
  polishRound?: PolishRound,
  masteryPlan?: MasteryPlan,
): PlayableNote[] {
  const section = activeSection(plan, setup, polishRound, masteryPlan)
  if (!section) return [...allNotes]
  return allNotes.slice(section.startIndex, section.endIndex + 1)
}

function followerModeFor(
  plan: SongPlan,
  setup: Setup,
  polishRound?: PolishRound,
  masteryPlan?: MasteryPlan,
): PracticeMode {
  if (setup.mode === 'play-through') return 'play-through'
  if (setup.mode === 'polish') {
    const step = activePolishStep(polishRound, setup)
    return step?.kind === 'full-song' ? (polishRound?.sourceMode ?? 'wait') : 'loop'
  }
  if (setup.mode === 'mastery') {
    const step = activeMasteryStep(masteryPlan, setup)
    return step?.kind === 'full-song' ? (masteryPlan?.sourceMode ?? 'wait') : 'loop'
  }
  const stage = activeStage(plan, setup)
  return stage && stage.sections.length > 1 ? 'loop' : 'wait'
}

export function initPractice(
  allNotes: readonly PlayableNote[],
  plan: SongPlan,
  setup: Setup,
  centsTolerance: number,
  polishRound?: PolishRound,
  masteryPlan?: MasteryPlan,
): Practice {
  return {
    allNotes,
    plan,
    setup,
    ...(polishRound ? { polishRound } : {}),
    ...(masteryPlan ? { masteryPlan } : {}),
    follower: initFollower(practiceNotes(allNotes, plan, setup, polishRound, masteryPlan), {
      mode: followerModeFor(plan, setup, polishRound, masteryPlan),
      centsTolerance,
    }),
  }
}

export function practiceReducer(state: Practice, action: PracticeAction): Practice {
  if (action.type === 'setup') {
    const polishRound = 'polishRound' in action ? action.polishRound : state.polishRound
    const masteryPlan = 'masteryPlan' in action ? action.masteryPlan : state.masteryPlan
    return initPractice(
      state.allNotes,
      state.plan,
      action.setup,
      state.follower.centsTolerance,
      polishRound,
      masteryPlan,
    )
  }
  const follower = followerReducer(state.follower, action)
  return follower === state.follower ? state : { ...state, follower }
}

/** Smoothness score (0..1) for a completed section repetition. */
export function cleanRepScore(results: readonly NoteResult[]): number {
  return smoothnessScore(results)
}

export function isCleanRep(results: readonly NoteResult[]): boolean {
  return cleanRepScore(results) >= CLEAN_REP_THRESHOLD
}

export type Stars = AttemptSummary['stars']

export interface RepNote {
  tone: 'good' | 'retry'
  text: string
}

export type PolishOfferSpot = {
  stepIndex: number
  label: string
  measure: number
}

export type PolishOffer = {
  roundNumber: number
  spotCount: number
  totalRoughCount: number
  previousRoughCount?: number
  spots: readonly PolishOfferSpot[]
}

export type MasteryCheckinResult = {
  masteredCount: number
  totalSections: number
  allMastered: boolean
  levelUps: readonly MasteryLevelUp[]
  nextStepCount: number
  hasRoughPolishSpots: boolean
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
      kind: 'polish-step-done'
      stepIndex: number
      stepKind: 'isolate' | 'stitch'
      stepLabel: string
      nextStepIndex: number
      nextStepLabel: string
      nextStepKind: PolishStepKind
      repsRequired: number
      stars: Stars
    }
  | {
      kind: 'polish-paused'
      stepIndex: number
      stepLabel: string
      repsDone: number
      repsRequired: number
      replaying?: boolean
    }
  | {
      kind: 'mastery-step-done'
      stepIndex: number
      stepKind: Exclude<MasteryStepKind, 'full-song'>
      stepLabel: string
      nextStepIndex: number
      nextStepLabel: string
      nextStepKind: MasteryStepKind
      repsRequired: number
      stars: Stars
    }
  | {
      kind: 'mastery-paused'
      stepIndex: number
      stepLabel: string
      repsDone: number
      repsRequired: number
      replaying?: boolean
    }
  | {
      kind: 'song'
      summary: AttemptSummary
      partial: boolean
      finishedLadder?: boolean
      polishOffer?: PolishOffer
      polishedClean?: { previousRoughCount: number }
      masteryResult?: MasteryCheckinResult
      canOpenMastery?: boolean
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
  const { follower, setup, plan, polishRound, masteryPlan } = practice
  const finished = follower.status === 'finished'
  const results = finished ? follower.results : follower.results.slice(0, follower.position)
  if (results.length === 0 || (!finished && results.length < MIN_JUDGED_NOTES)) return null
  const notes = follower.notes.slice(0, results.length)
  const stage = activeStage(plan, setup, polishRound, masteryPlan)
  const section = activeSection(plan, setup, polishRound, masteryPlan)
  const polishStep = activePolishStep(polishRound, setup)
  const masteryStep = activeMasteryStep(masteryPlan, setup)
  const isPartialSection =
    (setup.mode === 'guided' && stage !== undefined && stage.sections.length > 1) ||
    (setup.mode === 'polish' && polishStep !== undefined && polishStep.kind !== 'full-song') ||
    (setup.mode === 'mastery' && masteryStep !== undefined && masteryStep.kind !== 'full-song')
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
