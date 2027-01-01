import { useLiveQuery } from 'dexie-react-hooks'
import type { SongPlan } from '../music/sections'
import type { SongId } from '../music/song'
import type { PolishRound, PolishStep, PolishStepKind } from '../music/songAnalysis'
import { db, type SongProgress, type ViolinDb } from './db'

export type AdvanceOutcome =
  | { kind: 'rep'; progress: SongProgress; repsDone: number; repsRequired: number }
  | { kind: 'section-done'; progress: SongProgress; nextSectionIndex: number }
  | { kind: 'stage-done'; progress: SongProgress; nextStageIndex: number }
  | { kind: 'song-done'; progress: SongProgress }

export function initialSongProgress(songId: SongId, plan: SongPlan, now = 0): SongProgress {
  return {
    songId,
    structureKey: plan.structureKey,
    stageIndex: 0,
    sectionIndex: 0,
    repsDone: 0,
    completed: false,
    updatedAt: now,
  }
}

const POLISH_STEP_KINDS = new Set<PolishStepKind>(['isolate', 'stitch', 'full-song'])

function isValidPolishStepShape(step: PolishStep, plan: SongPlan): boolean {
  if (!step || typeof step !== 'object') return false
  if (!POLISH_STEP_KINDS.has(step.kind)) return false
  if (!Number.isInteger(step.stageIndex) || step.stageIndex < 0 || step.stageIndex >= plan.stages.length) {
    return false
  }
  const stage = plan.stages[step.stageIndex]
  if (!Number.isInteger(step.sectionIndex) || step.sectionIndex < 0 || step.sectionIndex >= stage.sections.length) {
    return false
  }
  if (typeof step.repsRequired !== 'number' || !Number.isFinite(step.repsRequired) || step.repsRequired < 1) {
    return false
  }
  if (typeof step.repsDone !== 'number' || !Number.isFinite(step.repsDone)) {
    return false
  }
  return true
}

function normalizePolishRound(round: PolishRound | undefined, plan: SongPlan): PolishRound | undefined {
  if (!round || typeof round !== 'object') return undefined
  if (plan.stages.length <= 1) return undefined
  if (!Array.isArray(round.steps) || round.steps.length === 0) return undefined
  if (round.sourceMode !== 'wait' && round.sourceMode !== 'play-through') return undefined
  if (typeof round.currentStepIndex !== 'number' || !Number.isFinite(round.currentStepIndex)) return undefined

  const steps: PolishStep[] = []
  for (const step of round.steps) {
    if (!isValidPolishStepShape(step, plan)) return undefined
    const repsDone = Math.max(0, Math.min(Math.floor(step.repsDone), step.repsRequired))
    steps.push({ ...step, repsDone })
  }

  const currentStepIndex = Math.max(0, Math.min(Math.floor(round.currentStepIndex), steps.length - 1))
  return {
    ...round,
    steps,
    currentStepIndex,
  }
}

/** Ensures stored progress still matches the song's current note structure and stage bounds. */
export function normalizeSongProgress(
  stored: SongProgress | undefined,
  songId: SongId,
  plan: SongPlan,
): SongProgress {
  if (!stored || stored.structureKey !== plan.structureKey || plan.stages.length === 0) {
    return initialSongProgress(songId, plan)
  }
  const stageIndex = Math.max(0, Math.min(stored.stageIndex, plan.stages.length - 1))
  const stage = plan.stages[stageIndex]
  const sectionIndex = Math.max(0, Math.min(stored.sectionIndex, stage.sections.length - 1))
  const repsDone = Math.max(0, Math.min(stored.repsDone, stage.repsRequired))
  const { polishRound: rawPolishRound, ...rest } = stored
  const polishRound = normalizePolishRound(rawPolishRound, plan)
  return {
    ...rest,
    stageIndex,
    sectionIndex,
    repsDone,
    ...(polishRound !== undefined ? { polishRound } : {}),
  }
}

/** Clears the active or completed Polish Round without touching the section ladder frontier. */
export function dismissPolishRound(progress: SongProgress, now: number): SongProgress {
  const { polishRound: _dismissed, ...rest } = progress
  return { ...rest, updatedAt: now }
}

export type SectionStatus = 'done' | 'current' | 'locked'

export function sectionStatus(
  progress: SongProgress,
  stageIndex: number,
  sectionIndex: number,
): SectionStatus {
  if (progress.completed) return 'done'
  if (stageIndex < progress.stageIndex) return 'done'
  if (stageIndex > progress.stageIndex) return 'locked'
  if (sectionIndex < progress.sectionIndex) return 'done'
  if (sectionIndex === progress.sectionIndex) return 'current'
  return 'locked'
}

export function stageStatus(progress: SongProgress, stageIndex: number): SectionStatus {
  if (progress.completed) return 'done'
  if (stageIndex < progress.stageIndex) return 'done'
  if (stageIndex === progress.stageIndex) return 'current'
  return 'locked'
}

/**
 * Pure transition when the learner completes a good repetition on `(stageIndex, sectionIndex)`.
 * Only advances the saved frontier when practicing the current frontier section; revisiting
 * an already-completed section leaves the frontier untouched.
 */
export function advanceSongProgress(
  progress: SongProgress,
  plan: SongPlan,
  stageIndex: number,
  sectionIndex: number,
  now: number,
): AdvanceOutcome {
  const stage = plan.stages[stageIndex]
  if (!stage) {
    return { kind: 'song-done', progress }
  }

  const isFrontier =
    !progress.completed &&
    stageIndex === progress.stageIndex &&
    sectionIndex === progress.sectionIndex

  if (!isFrontier) {
    // Replaying a previously completed section or stage: report completion without rewinding frontier.
    if (stageIndex === plan.stages.length - 1) {
      return { kind: 'song-done', progress }
    }
    const nextSection = sectionIndex + 1
    if (nextSection < stage.sections.length) {
      return { kind: 'section-done', progress, nextSectionIndex: nextSection }
    }
    return { kind: 'stage-done', progress, nextStageIndex: stageIndex + 1 }
  }

  const nextReps = progress.repsDone + 1
  if (nextReps < stage.repsRequired) {
    const updated: SongProgress = { ...progress, repsDone: nextReps, updatedAt: now }
    return { kind: 'rep', progress: updated, repsDone: nextReps, repsRequired: stage.repsRequired }
  }

  // Section completed! Move to next section, next stage, or finish the song.
  if (sectionIndex + 1 < stage.sections.length) {
    const updated: SongProgress = {
      ...progress,
      sectionIndex: sectionIndex + 1,
      repsDone: 0,
      updatedAt: now,
    }
    return { kind: 'section-done', progress: updated, nextSectionIndex: sectionIndex + 1 }
  }

  if (stageIndex + 1 < plan.stages.length) {
    const updated: SongProgress = {
      ...progress,
      stageIndex: stageIndex + 1,
      sectionIndex: 0,
      repsDone: 0,
      updatedAt: now,
    }
    return { kind: 'stage-done', progress: updated, nextStageIndex: stageIndex + 1 }
  }

  const updated: SongProgress = {
    ...progress,
    repsDone: stage.repsRequired,
    completed: true,
    updatedAt: now,
  }
  return { kind: 'song-done', progress: updated }
}

/** Fraction (0..1) of total section-units completed across the whole song ladder. */
export function overallProgressFraction(progress: SongProgress, plan: SongPlan): number {
  const totalSections = plan.stages.reduce((sum, s) => sum + s.sections.length, 0)
  if (totalSections === 0) return 0
  if (progress.completed) return 1
  let done = 0
  for (const stage of plan.stages) {
    if (stage.index < progress.stageIndex) {
      done += stage.sections.length
    } else if (stage.index === progress.stageIndex) {
      done += progress.sectionIndex
      done += stage.repsRequired > 0 ? Math.min(1, progress.repsDone / stage.repsRequired) : 0
    }
  }
  return Math.min(1, done / totalSections)
}

export async function loadSongProgress(
  songId: SongId,
  plan: SongPlan,
  database: ViolinDb = db,
): Promise<SongProgress> {
  const stored = await database.songProgress.get(songId)
  return normalizeSongProgress(stored, songId, plan)
}

export async function saveSongProgress(
  progress: SongProgress,
  database: ViolinDb = db,
): Promise<void> {
  await database.songProgress.put(progress)
}

export async function resetSongProgress(
  songId: SongId,
  plan: SongPlan,
  now = Date.now(),
  database: ViolinDb = db,
): Promise<SongProgress> {
  const fresh = initialSongProgress(songId, plan, now)
  await database.songProgress.put(fresh)
  return fresh
}

export function useSongProgress(songId: SongId, plan: SongPlan): SongProgress | undefined {
  return useLiveQuery(async () => {
    const stored = await db.songProgress.get(songId)
    return normalizeSongProgress(stored, songId, plan)
  }, [songId, plan.structureKey])
}
