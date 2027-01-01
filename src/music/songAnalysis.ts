import type { NoteResult } from './results'
import { accuracy } from './scoreFollower'
import type { SongPlan } from './sections'
import { playableNotes, type Song } from './song'

export const MAX_POLISH_SPOTS = 3
export const POLISH_ISOLATE_REPS = 3
export const POLISH_STITCH_REPS = 2
export const POLISH_FULL_SONG_REPS = 1
export const POLISH_CLEAN_THRESHOLD = 0.85

export type SectionIssueReason = 'wrong-notes' | 'hesitations' | 'intonation' | 'clean'

export interface SectionAnalysis {
  sectionIndex: number
  measureRange: readonly [number, number]
  judgedNotes: number
  issueScore: number
  wrongOrMissedCount: number
  hesitationCount: number
  outOfTuneCount: number
  accuracy: number
  troubleMeasures: number[]
  primaryReason: SectionIssueReason
}

export type PolishStepKind = 'isolate' | 'stitch' | 'full-song'

export interface PolishStep {
  kind: PolishStepKind
  stageIndex: number
  sectionIndex: number
  groupId?: number
  repsRequired: number
  repsDone: number
  completed: boolean
  troubleMeasures: number[]
  reason: string
}

export interface PolishRound {
  sourceAttemptAt: number
  sourceMode: 'wait' | 'play-through'
  sourceRoughCount: number
  previousRoughCount?: number
  roundNumber: number
  steps: PolishStep[]
  currentStepIndex: number
  completed: boolean
  updatedAt: number
}

export interface BuildPolishRoundOptions {
  now: number
  sourceMode: 'wait' | 'play-through'
  previousRoughCount?: number
  previousRoundNumber?: number
}

export type PolishRepCheck = { passed: boolean; reason: 'ok' | 'wrong-note' | 'smoothness' }

export type PolishAdvanceOutcome =
  | { kind: 'rep'; round: PolishRound; repsDone: number; repsRequired: number }
  | { kind: 'step-done'; round: PolishRound; completedStepIndex: number; nextStepIndex: number }
  | { kind: 'round-done'; round: PolishRound }

/** Severity weight of one judged note for ranking rough song sections. */
export function noteIssueWeight(r: NoteResult): number {
  if (r.verdict === 'wrong-note' || r.verdict === 'missed') return 3
  const intonationPenalty = r.verdict === 'out-of-tune' ? 1 : 0
  const retryPenalty = r.wrongTries.length > 0 ? 2 : 0
  return intonationPenalty + retryPenalty
}

/**
 * Smoothness score for a completed section repetition:
 * - First-try in-tune note: 1
 * - Out-of-tune note or right note after a wrong try: 0.5
 * - Wrong or missed note: 0
 */
export function smoothnessScore(results: readonly NoteResult[]): number {
  if (results.length === 0) return 0
  let points = 0
  for (const r of results) {
    if (r.verdict === 'correct' && r.wrongTries.length === 0) points += 1
    else if (r.verdict === 'correct' || r.verdict === 'out-of-tune') points += 0.5
  }
  return points / results.length
}

function classifyReason(
  issueScore: number,
  wrongOrMissedCount: number,
  hesitationCount: number,
  outOfTuneCount: number,
): SectionIssueReason {
  if (issueScore === 0) return 'clean'
  const wrongWeight = wrongOrMissedCount * 3
  const hesitationWeight = hesitationCount * 2
  const intonationWeight = outOfTuneCount
  if (wrongWeight >= hesitationWeight && wrongWeight >= intonationWeight && wrongOrMissedCount > 0) {
    return 'wrong-notes'
  }
  if (hesitationWeight >= intonationWeight && hesitationCount > 0) {
    return 'hesitations'
  }
  return 'intonation'
}

/** Scores each Stage 0 section that has at least one judged note in `results`. */
export function analyzeRunBySection(
  song: Song,
  plan: SongPlan,
  results: readonly NoteResult[],
): SectionAnalysis[] {
  const stage0 = plan.stages[0]
  if (!stage0 || results.length === 0) return []

  const notes = playableNotes(song)
  const analyses: SectionAnalysis[] = []

  for (const section of stage0.sections) {
    if (section.startIndex >= results.length) continue
    const endExclusive = Math.min(section.endIndex + 1, results.length)
    const sectionResults = results.slice(section.startIndex, endExclusive)
    if (sectionResults.length === 0) continue

    let issueScore = 0
    let wrongOrMissedCount = 0
    let hesitationCount = 0
    let outOfTuneCount = 0
    const troubleMeasureCounts = new Map<number, number>()

    for (let offset = 0; offset < sectionResults.length; offset += 1) {
      const r = sectionResults[offset]
      const weight = noteIssueWeight(r)
      issueScore += weight
      if (r.verdict === 'wrong-note' || r.verdict === 'missed') {
        wrongOrMissedCount += 1
      } else {
        if (r.wrongTries.length > 0) hesitationCount += 1
        if (r.verdict === 'out-of-tune') outOfTuneCount += 1
      }
      if (weight > 0) {
        const note = notes[section.startIndex + offset]
        if (note) {
          troubleMeasureCounts.set(note.measureIndex, (troubleMeasureCounts.get(note.measureIndex) ?? 0) + 1)
        }
      }
    }

    analyses.push({
      sectionIndex: section.index,
      measureRange: section.measureRange,
      judgedNotes: sectionResults.length,
      issueScore,
      wrongOrMissedCount,
      hesitationCount,
      outOfTuneCount,
      accuracy: accuracy({ results: sectionResults }),
      troubleMeasures: [...troubleMeasureCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .map(([measureIndex]) => measureIndex),
      primaryReason: classifyReason(issueScore, wrongOrMissedCount, hesitationCount, outOfTuneCount),
    })
  }

  return analyses
}

function formatMeasureSpan(measures: readonly number[], fallbackRange: readonly [number, number]): string {
  if (measures.length === 0) {
    const [from, to] = fallbackRange
    return from === to ? `Measure ${from + 1}` : `Measures ${from + 1}–${to + 1}`
  }
  if (measures.length === 1) return `Measure ${measures[0] + 1}`
  return `Measures ${Math.min(...measures) + 1}–${Math.max(...measures) + 1}`
}

function formatIsolateReason(spot: SectionAnalysis): string {
  const where = formatMeasureSpan(spot.troubleMeasures, spot.measureRange)
  if (spot.primaryReason === 'intonation') return `${where} · tuning`
  if (spot.primaryReason === 'hesitations') {
    const n = spot.hesitationCount
    return `${where} · ${n} ${n === 1 ? 'hesitation' : 'hesitations'}`
  }
  const n = spot.wrongOrMissedCount + spot.hesitationCount
  return `${where} · ${n} tricky ${n === 1 ? 'note' : 'notes'}`
}

function formatStitchReason(group: readonly SectionAnalysis[]): string {
  if (group.length === 1) return `Put Part ${group[0].sectionIndex + 1} back in context`
  const parts = group.map((g) => g.sectionIndex + 1)
  if (parts.length === 2) return `Put Parts ${parts[0]} & ${parts[1]} together`
  return `Put Parts ${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]} together`
}

function makeIsolateStep(spot: SectionAnalysis, groupId?: number): PolishStep {
  return {
    kind: 'isolate',
    stageIndex: 0,
    sectionIndex: spot.sectionIndex,
    ...(groupId !== undefined ? { groupId } : {}),
    repsRequired: POLISH_ISOLATE_REPS,
    repsDone: 0,
    completed: false,
    troubleMeasures: spot.troubleMeasures,
    reason: formatIsolateReason(spot),
  }
}

function mergeTroubleMeasures(spots: readonly SectionAnalysis[]): number[] {
  return [...new Set(spots.flatMap((s) => s.troubleMeasures))].sort((a, b) => a - b)
}

/**
 * Builds a Suzuki-style Polish Round (`isolate` 3× -> `stitch` 2× -> `full-song` 1×)
 * from a completed song run. Returns `null` if the run is clean or the song has only 1 stage.
 */
export function buildPolishRound(
  song: Song,
  plan: SongPlan,
  results: readonly NoteResult[],
  opts: BuildPolishRoundOptions,
): PolishRound | null {
  if (plan.stages.length <= 1) return null

  const rough = analyzeRunBySection(song, plan, results).filter((a) => a.issueScore > 0)
  if (rough.length === 0) return null

  const selected = [...rough]
    .sort(
      (a, b) =>
        b.issueScore - a.issueScore ||
        (b.wrongOrMissedCount + b.hesitationCount) - (a.wrongOrMissedCount + a.hesitationCount) ||
        a.sectionIndex - b.sectionIndex,
    )
    .slice(0, MAX_POLISH_SPOTS)

  const steps: PolishStep[] = []

  if (plan.stages.length >= 3) {
    const stage0 = plan.stages[0]
    const stage1 = plan.stages[1]
    const groups = new Map<number, SectionAnalysis[]>()

    for (const spot of selected) {
      const sec = stage0.sections[spot.sectionIndex]
      const parentIndex = sec
        ? stage1.sections.findIndex((s) => sec.startIndex >= s.startIndex && sec.endIndex <= s.endIndex)
        : -1
      const groupKey = parentIndex >= 0 ? parentIndex : spot.sectionIndex
      const list = groups.get(groupKey) ?? []
      list.push(spot)
      groups.set(groupKey, list)
    }

    const sortedGroups = [...groups.entries()].sort((a, b) => {
      const maxA = Math.max(...a[1].map((g) => g.issueScore))
      const maxB = Math.max(...b[1].map((g) => g.issueScore))
      return maxB - maxA || a[0] - b[0]
    })

    for (const [parentIndex, group] of sortedGroups) {
      const inSongOrder = [...group].sort((a, b) => a.sectionIndex - b.sectionIndex)
      for (const spot of inSongOrder) {
        steps.push(makeIsolateStep(spot, parentIndex))
      }
      steps.push({
        kind: 'stitch',
        stageIndex: 1,
        sectionIndex: parentIndex,
        groupId: parentIndex,
        repsRequired: POLISH_STITCH_REPS,
        repsDone: 0,
        completed: false,
        troubleMeasures: mergeTroubleMeasures(inSongOrder),
        reason: formatStitchReason(inSongOrder),
      })
    }
  } else {
    for (const spot of selected) {
      steps.push(makeIsolateStep(spot))
    }
  }

  steps.push({
    kind: 'full-song',
    stageIndex: plan.stages.length - 1,
    sectionIndex: 0,
    repsRequired: POLISH_FULL_SONG_REPS,
    repsDone: 0,
    completed: false,
    troubleMeasures: mergeTroubleMeasures(selected),
    reason: 'Play the full song to check your progress',
  })

  return {
    sourceAttemptAt: opts.now,
    sourceMode: opts.sourceMode,
    sourceRoughCount: rough.length,
    ...(opts.previousRoughCount !== undefined ? { previousRoughCount: opts.previousRoughCount } : {}),
    roundNumber: (opts.previousRoundNumber ?? 0) + 1,
    steps,
    currentStepIndex: 0,
    completed: false,
    updatedAt: opts.now,
  }
}

/**
 * Option A rep gating:
 * - `isolate`: zero wrong notes / missed notes / wrong tries AND smoothness >= 0.85
 * - `stitch`: smoothness >= 0.85
 */
export function checkPolishRep(kind: 'isolate' | 'stitch', results: readonly NoteResult[]): PolishRepCheck {
  if (results.length === 0) return { passed: false, reason: 'smoothness' }
  if (kind === 'isolate') {
    const hasWrongNote = results.some(
      (r) => r.verdict === 'wrong-note' || r.verdict === 'missed' || r.wrongTries.length > 0,
    )
    if (hasWrongNote) return { passed: false, reason: 'wrong-note' }
  }
  if (smoothnessScore(results) < POLISH_CLEAN_THRESHOLD) {
    return { passed: false, reason: 'smoothness' }
  }
  return { passed: true, reason: 'ok' }
}

/**
 * Returns whether `stepIndex` is unlocked:
 * - `isolate`: always unlocked
 * - `stitch`: unlocked once every `isolate` step in its `groupId` is completed
 * - `full-song`: unlocked once all `isolate` and `stitch` steps are completed
 */
export function isPolishStepUnlocked(round: PolishRound, stepIndex: number): boolean {
  const step = round.steps[stepIndex]
  if (!step) return false
  if (step.kind === 'isolate') return true
  if (step.kind === 'stitch') {
    return round.steps
      .filter((s) => s.kind === 'isolate' && s.groupId === step.groupId)
      .every((s) => s.completed)
  }
  return round.steps.filter((s) => s.kind !== 'full-song').every((s) => s.completed)
}

function pickNextStepIndex(round: PolishRound, completedStep: PolishStep, fallbackIndex: number): number {
  if (completedStep.kind === 'isolate' && completedStep.groupId !== undefined) {
    const stitchIndex = round.steps.findIndex(
      (s, i) =>
        s.kind === 'stitch' &&
        s.groupId === completedStep.groupId &&
        !s.completed &&
        isPolishStepUnlocked(round, i),
    )
    if (stitchIndex !== -1) return stitchIndex
  }
  const firstAvailable = round.steps.findIndex((s, i) => !s.completed && isPolishStepUnlocked(round, i))
  return firstAvailable !== -1 ? firstAvailable : fallbackIndex
}

/** Advances one successful repetition on `stepIndex` and computes the next step focus. */
export function advancePolishRep(round: PolishRound, stepIndex: number, now: number): PolishAdvanceOutcome {
  const step = round.steps[stepIndex]
  if (!step) {
    return {
      kind: 'step-done',
      round: { ...round, updatedAt: now },
      completedStepIndex: stepIndex,
      nextStepIndex: round.currentStepIndex,
    }
  }

  if (step.completed) {
    const preserved: PolishRound = { ...round, updatedAt: now }
    if (step.kind === 'full-song') {
      return { kind: 'round-done', round: preserved }
    }
    return {
      kind: 'step-done',
      round: preserved,
      completedStepIndex: stepIndex,
      nextStepIndex: round.currentStepIndex,
    }
  }

  const nextRepsDone = step.repsDone + 1
  if (nextRepsDone < step.repsRequired) {
    const steps = round.steps.map((s, i) => (i === stepIndex ? { ...s, repsDone: nextRepsDone } : s))
    return {
      kind: 'rep',
      round: { ...round, steps, currentStepIndex: stepIndex, updatedAt: now },
      repsDone: nextRepsDone,
      repsRequired: step.repsRequired,
    }
  }

  const steps = round.steps.map((s, i) =>
    i === stepIndex ? { ...s, repsDone: s.repsRequired, completed: true } : s,
  )

  if (step.kind === 'full-song') {
    const completedRound: PolishRound = {
      ...round,
      steps,
      currentStepIndex: stepIndex,
      completed: true,
      updatedAt: now,
    }
    return { kind: 'round-done', round: completedRound }
  }

  const updatedRound: PolishRound = { ...round, steps, updatedAt: now }
  const nextStepIndex = pickNextStepIndex(updatedRound, step, stepIndex)
  return {
    kind: 'step-done',
    round: { ...updatedRound, currentStepIndex: nextStepIndex },
    completedStepIndex: stepIndex,
    nextStepIndex,
  }
}

/** Saves partial reps on an incomplete step, clamped to `0..repsRequired - 1`. */
export function savePolishPartialReps(
  round: PolishRound,
  stepIndex: number,
  repsDone: number,
  now: number,
): PolishRound {
  const step = round.steps[stepIndex]
  if (!step || step.completed) return round

  const clamped = Math.max(0, Math.min(step.repsRequired - 1, Math.floor(repsDone)))
  const steps = round.steps.map((s, i) => (i === stepIndex ? { ...s, repsDone: clamped } : s))
  return { ...round, steps, currentStepIndex: stepIndex, updatedAt: now }
}

/** Overall completion fraction across all reps in the Polish Round (0..1). */
export function polishProgressFraction(round: PolishRound): number {
  if (round.completed) return 1
  let total = 0
  let done = 0
  for (const step of round.steps) {
    total += step.repsRequired
    done += step.completed ? step.repsRequired : Math.min(step.repsDone, step.repsRequired)
  }
  if (total === 0) return 0
  return Math.min(1, Math.max(0, done / total))
}

/** Count of incomplete drill steps (`isolate` and `stitch`) remaining before the full song check. */
export function remainingPolishDrillSteps(round: PolishRound): number {
  return round.steps.filter((s) => s.kind !== 'full-song' && !s.completed).length
}

/** Finds the matching `isolate` step index for a 0-based `measureIndex`, or `null`. */
export function findPolishStepForMeasure(
  round: PolishRound,
  plan: SongPlan,
  measureIndex: number,
): number | null {
  let rangeMatch: number | null = null
  for (let i = 0; i < round.steps.length; i += 1) {
    const step = round.steps[i]
    if (step.kind !== 'isolate') continue
    if (step.troubleMeasures.includes(measureIndex)) return i
    const section = plan.stages[step.stageIndex]?.sections[step.sectionIndex]
    if (section && measureIndex >= section.measureRange[0] && measureIndex <= section.measureRange[1]) {
      if (rangeMatch === null) rangeMatch = i
    }
  }
  return rangeMatch
}

/** Kid-friendly label for a Polish step based on the song's section plan. */
export function polishStepLabel(step: PolishStep, plan: SongPlan): string {
  if (step.kind === 'full-song') return 'Full song'
  const section = plan.stages[step.stageIndex]?.sections[step.sectionIndex]
  if (!section) {
    return step.kind === 'stitch' ? `Longer Part ${step.sectionIndex + 1}` : `Part ${step.sectionIndex + 1}`
  }
  if (step.kind === 'stitch') {
    return section.label.startsWith('Part ') ? `Longer ${section.label}` : section.label
  }
  return section.label
}
