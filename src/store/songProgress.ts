import { useLiveQuery } from 'dexie-react-hooks'
import type {
  MasteryPlan,
  MasteryStep,
  MasteryStepKind,
  MasteryTier,
  SectionDiagnosis,
} from '../music/masteryAnalysis'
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
const MASTERY_STEP_KINDS = new Set<MasteryStepKind>([
  'isolate',
  'stitch',
  'transition',
  'tuning-focus',
  'reinforce',
  'full-song',
])
const SECTION_DIAGNOSES = new Set<SectionDiagnosis>([
  'mastered',
  'wrong-notes',
  'transition',
  'intonation',
  'reinforce',
])
const MASTERY_TIERS = new Set<MasteryTier>(['mastered', 'growing', 'shaky', 'needs-work'])

function isValidStepBounds(
  stageIndex: number,
  sectionIndex: number,
  repsRequired: number,
  repsDone: number,
  plan: SongPlan,
): boolean {
  if (!Number.isInteger(stageIndex) || stageIndex < 0 || stageIndex >= plan.stages.length) {
    return false
  }
  const stage = plan.stages[stageIndex]
  if (!Number.isInteger(sectionIndex) || sectionIndex < 0 || sectionIndex >= stage.sections.length) {
    return false
  }
  if (typeof repsRequired !== 'number' || !Number.isFinite(repsRequired) || repsRequired < 1) {
    return false
  }
  if (typeof repsDone !== 'number' || !Number.isFinite(repsDone)) {
    return false
  }
  return true
}

function isValidPolishStepShape(step: PolishStep, plan: SongPlan): boolean {
  if (!step || typeof step !== 'object') return false
  if (!POLISH_STEP_KINDS.has(step.kind)) return false
  return isValidStepBounds(step.stageIndex, step.sectionIndex, step.repsRequired, step.repsDone, plan)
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

function isValidBaselineTiers(tiers: Record<number, MasteryTier>): boolean {
  if (!tiers || typeof tiers !== 'object' || Array.isArray(tiers)) return false
  for (const [key, tier] of Object.entries(tiers)) {
    const idx = Number(key)
    if (!Number.isInteger(idx) || idx < 0 || String(idx) !== key) return false
    if (!MASTERY_TIERS.has(tier)) return false
  }
  return true
}

function isValidMasteryStepShape(step: MasteryStep, plan: SongPlan): boolean {
  if (!step || typeof step !== 'object') return false
  if (!MASTERY_STEP_KINDS.has(step.kind)) return false
  if (!SECTION_DIAGNOSES.has(step.diagnosis)) return false
  if (!isValidStepBounds(step.stageIndex, step.sectionIndex, step.repsRequired, step.repsDone, plan)) {
    return false
  }
  const stage0Sections = plan.stages[0]?.sections.length ?? 0
  if (
    !Array.isArray(step.targetSectionIndices) ||
    step.targetSectionIndices.some((idx) => !Number.isInteger(idx) || idx < 0 || idx >= stage0Sections)
  ) {
    return false
  }
  if (step.groupId !== undefined && (!Number.isInteger(step.groupId) || step.groupId < 0)) {
    return false
  }
  if (step.suggestSlow !== undefined && typeof step.suggestSlow !== 'boolean') return false
  if (step.tuningCue !== undefined && typeof step.tuningCue !== 'string') return false
  if (typeof step.completed !== 'boolean' || typeof step.reason !== 'string') return false
  return true
}

function normalizeMasteryPlan(
  masteryPlan: MasteryPlan | undefined,
  plan: SongPlan,
): MasteryPlan | undefined {
  if (!masteryPlan || typeof masteryPlan !== 'object') return undefined
  if (plan.stages.length <= 1) return undefined
  if (!Array.isArray(masteryPlan.steps) || masteryPlan.steps.length === 0) return undefined
  if (masteryPlan.sourceMode !== 'wait' && masteryPlan.sourceMode !== 'play-through') return undefined
  if (typeof masteryPlan.currentStepIndex !== 'number' || !Number.isFinite(masteryPlan.currentStepIndex)) {
    return undefined
  }
  if (
    typeof masteryPlan.generatedAt !== 'number' ||
    !Number.isFinite(masteryPlan.generatedAt) ||
    typeof masteryPlan.basedOnLatestAttemptAt !== 'number' ||
    !Number.isFinite(masteryPlan.basedOnLatestAttemptAt) ||
    typeof masteryPlan.updatedAt !== 'number' ||
    !Number.isFinite(masteryPlan.updatedAt) ||
    typeof masteryPlan.isMaintenance !== 'boolean' ||
    typeof masteryPlan.completed !== 'boolean'
  ) {
    return undefined
  }
  if (!isValidBaselineTiers(masteryPlan.baselineTiers)) return undefined

  const steps: MasteryStep[] = []
  for (const step of masteryPlan.steps) {
    if (!isValidMasteryStepShape(step, plan)) return undefined
    const repsDone = Math.max(0, Math.min(Math.floor(step.repsDone), step.repsRequired))
    steps.push({ ...step, repsDone })
  }

  const currentStepIndex = Math.max(
    0,
    Math.min(Math.floor(masteryPlan.currentStepIndex), steps.length - 1),
  )
  return {
    ...masteryPlan,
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
  const { polishRound: rawPolishRound, masteryPlan: rawMasteryPlan, ...rest } = stored
  const polishRound = normalizePolishRound(rawPolishRound, plan)
  const masteryPlan = normalizeMasteryPlan(rawMasteryPlan, plan)
  return {
    ...rest,
    stageIndex,
    sectionIndex,
    repsDone,
    ...(polishRound !== undefined ? { polishRound } : {}),
    ...(masteryPlan !== undefined ? { masteryPlan } : {}),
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
