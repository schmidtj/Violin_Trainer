import type { NoteResult, PracticeMode } from './results'
import type { SongPlan, SongSection } from './sections'
import { playableNotes, type PlayableNote, type Song } from './song'
import { noteIssueWeight, POLISH_CLEAN_THRESHOLD, smoothnessScore } from './songAnalysis'
import { FINGER_SPOTS, primaryPlacement, type SpotId, type ViolinString } from './violin'

export const MASTERY_MIN_FULL_RUNS = 2
export const MASTERY_FULL_RUN_WINDOW = 8
export const MASTERY_RECENCY_DECAY = 0.72
export const MASTERY_DRILL_WINDOW = 6
export const MASTERY_TUNING_FULL_RUN_WINDOW = 4
export const MASTERY_TUNING_MIN_SAMPLES = 3
export const MASTERY_TUNING_CENTS = 10
export const MASTERY_TUNING_LATEST_CENTS = 8
export const MASTERY_MAX_PRIORITY_SPOTS = 3
export const MASTERY_TUNING_THRESHOLD = 0.9
export const MASTERY_COACH_NOTE_MAX_LEN = 140

export const MASTERY_ISOLATE_REPS = 3
export const MASTERY_STITCH_REPS = 2
export const MASTERY_TRANSITION_REPS = 3
export const MASTERY_TUNING_REPS = 3
export const MASTERY_REINFORCE_REPS = 2
export const MASTERY_FULL_SONG_REPS = 1

const TREND_DELTA = 0.05
const MIN_COVERAGE_RATIO = 0.8

export interface AttemptRecord {
  startedAt: number
  mode: PracticeMode
  measures?: readonly [number, number]
  results: readonly NoteResult[]
  accuracy: number
}

export type MasteryTier = 'mastered' | 'growing' | 'shaky' | 'needs-work'
export type SectionDiagnosis = 'mastered' | 'wrong-notes' | 'transition' | 'intonation' | 'reinforce'
export type MasteryTrend = 'improving' | 'slipping' | 'steady' | 'new'
export type ParentStrategyOverride = 'auto' | 'wrong-notes' | 'transition' | 'intonation' | 'reinforce'

export const MASTERY_TIER_LABEL: Record<MasteryTier, string> = {
  mastered: 'Mastered',
  growing: 'Growing',
  shaky: 'Shaky',
  'needs-work': 'Needs work',
}

export interface ParentSectionPin {
  sectionIndex: number
  strategy: ParentStrategyOverride
}

export interface ParentFocus {
  /** Up to MASTERY_MAX_PRIORITY_SPOTS (3) distinct Stage 0 section pins in parent priority order. */
  pinnedSections: ParentSectionPin[]
  /** Optional 1-line weekly teacher/coach reminder shown on MasteryJourneyCard (max 140 chars). */
  coachNote?: string
  updatedAt: number
}

export interface SectionTuningHabit {
  string: ViolinString
  spot: Exclude<SpotId, 'open'>
  avgCents: number
  count: number
}

export interface SectionMastery {
  sectionIndex: number
  label: string
  measureRange: readonly [number, number]
  fullSongRuns: number
  fullSongHealth: number
  latestFullSongSmoothness: number | null
  latestHadWrongOrHesitation: boolean
  recentWrongRuns: number
  recentOutOfTuneRuns: number
  drillRuns: number
  drillHealth: number | null
  trend: MasteryTrend
  tuningHabit: SectionTuningHabit | null
  troubleMeasures: number[]
  tier: MasteryTier
  diagnosis: SectionDiagnosis
  priorityScore: number
  summary: string
}

export interface SongMasteryAnalysis {
  fullSongRunCount: number
  unlocked: boolean
  masteredCount: number
  totalSections: number
  allMastered: boolean
  overallHealth: number
  sections: SectionMastery[]
  latestAttemptAt: number
  attemptCount: number
}

export type MasteryStepKind =
  | 'isolate'
  | 'stitch'
  | 'transition'
  | 'tuning-focus'
  | 'reinforce'
  | 'full-song'

export interface MasteryStep {
  kind: MasteryStepKind
  stageIndex: number
  sectionIndex: number
  groupId?: number
  targetSectionIndices: number[]
  diagnosis: SectionDiagnosis
  repsRequired: number
  repsDone: number
  completed: boolean
  suggestSlow?: boolean
  tuningCue?: string
  pinned?: boolean
  reason: string
}

export interface MasteryPlan {
  generatedAt: number
  basedOnLatestAttemptAt: number
  sourceMode: 'wait' | 'play-through'
  isMaintenance: boolean
  baselineTiers: Record<number, MasteryTier>
  steps: MasteryStep[]
  currentStepIndex: number
  completed: boolean
  updatedAt: number
}

export interface BuildMasteryPlanOptions {
  now: number
  sourceMode: 'wait' | 'play-through'
  parentFocus?: ParentFocus
}

/** Returns true when `parentFocus` contains at least one pinned Stage 0 section. */
export function hasActiveParentPins(parentFocus: ParentFocus | undefined): boolean {
  return Boolean(parentFocus && parentFocus.pinnedSections.length > 0)
}

export type MasteryRepCheck = { passed: boolean; reason: 'ok' | 'wrong-note' | 'tuning' | 'smoothness' }

export type MasteryAdvanceOutcome =
  | { kind: 'rep'; plan: MasteryPlan; repsDone: number; repsRequired: number }
  | { kind: 'step-done'; plan: MasteryPlan; completedStepIndex: number; nextStepIndex: number }
  | { kind: 'plan-done'; plan: MasteryPlan }

export interface MasteryLevelUp {
  sectionIndex: number
  label: string
  fromTier: MasteryTier
  toTier: MasteryTier
}

interface AlignedAttempt {
  attempt: AttemptRecord
  byIndex: Map<number, NoteResult>
}

interface SectionRun {
  attempt: AttemptRecord
  matched: NoteResult[]
  smoothness: number
}

const TIER_RANK: Record<MasteryTier, number> = {
  'needs-work': 0,
  shaky: 1,
  growing: 2,
  mastered: 3,
}

const TIER_URGENCY: Record<MasteryTier, number> = {
  mastered: 0,
  growing: 25,
  shaky: 60,
  'needs-work': 100,
}

const FINGER_SPOT_TEXT: Record<Exclude<SpotId, 'open'>, string> = {
  low1: 'Low 1st finger',
  '1': '1st finger',
  low2: 'Low 2nd finger',
  high2: 'High 2nd finger',
  '3': '3rd finger',
  high3: 'High 3rd finger',
  '4': '4th finger',
}

function alignAttempt(
  attempt: AttemptRecord,
  notes: readonly PlayableNote[],
): AlignedAttempt | null {
  if (attempt.results.length === 0) return null
  const byIndex = new Map<number, NoteResult>()
  for (const r of attempt.results) {
    const note = notes[r.index]
    if (!note || note.midi !== r.expected) return null
    byIndex.set(r.index, r)
  }
  return { attempt, byIndex }
}

/**
 * Returns true when `attempt` has at least one note result and every result aligns
 * with `playableNotes(song)` by index and expected MIDI (custom-song edit safety).
 */
export function isAlignedAttempt(song: Song, attempt: AttemptRecord): boolean {
  return alignAttempt(attempt, playableNotes(song)) !== null
}

function matchedForSection(
  aligned: AlignedAttempt,
  section: SongSection,
): NoteResult[] | null {
  const matched: NoteResult[] = []
  for (let i = section.startIndex; i <= section.endIndex; i += 1) {
    const r = aligned.byIndex.get(i)
    if (r) matched.push(r)
  }
  if (matched.length < Math.ceil(section.noteCount * MIN_COVERAGE_RATIO)) return null
  return matched
}

function weightedAverage(values: readonly number[]): number {
  if (values.length === 0) return 0
  let sum = 0
  let totalWeight = 0
  const n = values.length
  for (let i = 0; i < n; i += 1) {
    const age = n - 1 - i
    const w = MASTERY_RECENCY_DECAY ** age
    sum += values[i] * w
    totalWeight += w
  }
  return totalWeight === 0 ? 0 : sum / totalWeight
}

function mean(values: readonly number[]): number {
  return values.reduce((acc, v) => acc + v, 0) / values.length
}

function computeTrend(smoothnesses: readonly number[]): MasteryTrend {
  if (smoothnesses.length < 2) return 'new'
  const mid = Math.floor(smoothnesses.length / 2)
  const delta = mean(smoothnesses.slice(mid)) - mean(smoothnesses.slice(0, mid))
  if (delta >= TREND_DELTA) return 'improving'
  if (delta <= -TREND_DELTA) return 'slipping'
  return 'steady'
}

function hasWrongOrHesitation(results: readonly NoteResult[]): boolean {
  return results.some(
    (r) => r.verdict === 'wrong-note' || r.verdict === 'missed' || r.wrongTries.length > 0,
  )
}

function placementForNote(
  song: Song,
  note: PlayableNote,
): { string: ViolinString; spot: SpotId } | undefined {
  const raw = song.measures[note.measureIndex]?.[note.noteIndex]
  if (raw?.fingering) return raw.fingering
  const primary = primaryPlacement(note.midi)
  if (!primary) return undefined
  return { string: primary.string, spot: primary.spot.id }
}

function detectTuningHabit(
  song: Song,
  notes: readonly PlayableNote[],
  pool: readonly SectionRun[],
): SectionTuningHabit | null {
  if (pool.length === 0) return null

  const spotStats = new Map<
    string,
    {
      string: ViolinString
      spot: Exclude<SpotId, 'open'>
      weightedSum: number
      weightTotal: number
      count: number
      latestAvg: number
    }
  >()

  for (let i = 0; i < pool.length; i += 1) {
    const age = pool.length - 1 - i
    const w = MASTERY_RECENCY_DECAY ** age
    const attemptSamples = new Map<
      string,
      { string: ViolinString; spot: Exclude<SpotId, 'open'>; values: number[] }
    >()

    for (const r of pool[i].matched) {
      if (r.cents === null) continue
      const note = notes[r.index]
      if (!note) continue
      const placement = placementForNote(song, note)
      if (!placement || placement.spot === 'open') continue

      const key = `${placement.string}:${placement.spot}`
      const sampleGroup = attemptSamples.get(key) ?? {
        string: placement.string,
        spot: placement.spot,
        values: [],
      }
      sampleGroup.values.push(r.cents)
      attemptSamples.set(key, sampleGroup)
    }

    for (const [key, group] of attemptSamples) {
      const existing = spotStats.get(key) ?? {
        string: group.string,
        spot: group.spot,
        weightedSum: 0,
        weightTotal: 0,
        count: 0,
        latestAvg: 0,
      }
      for (const cents of group.values) {
        existing.weightedSum += cents * w
        existing.weightTotal += w
        existing.count += 1
      }
      existing.latestAvg = mean(group.values)
      spotStats.set(key, existing)
    }
  }

  let best: (SectionTuningHabit & { key: string }) | null = null
  for (const [key, stat] of spotStats) {
    if (stat.count < MASTERY_TUNING_MIN_SAMPLES || stat.weightTotal === 0) continue
    const avgCents = stat.weightedSum / stat.weightTotal
    if (Math.abs(avgCents) < MASTERY_TUNING_CENTS) continue
    if (Math.abs(stat.latestAvg) < MASTERY_TUNING_LATEST_CENTS) continue
    if (Math.sign(stat.latestAvg) !== Math.sign(avgCents)) continue

    if (
      !best ||
      Math.abs(avgCents) > Math.abs(best.avgCents) ||
      (Math.abs(avgCents) === Math.abs(best.avgCents) &&
        (stat.count > best.count || (stat.count === best.count && key < best.key)))
    ) {
      best = {
        key,
        string: stat.string,
        spot: stat.spot,
        avgCents,
        count: stat.count,
      }
    }
  }

  if (!best) return null
  return {
    string: best.string,
    spot: best.spot,
    avgCents: best.avgCents,
    count: best.count,
  }
}

function classifyTier(params: {
  fullSongRuns: number
  fullSongHealth: number
  latestHadWrongOrHesitation: boolean
  recentWrongRuns: number
  trend: MasteryTrend
  tuningHabit: SectionTuningHabit | null
}): MasteryTier {
  const {
    fullSongRuns,
    fullSongHealth,
    latestHadWrongOrHesitation,
    recentWrongRuns,
    trend,
    tuningHabit,
  } = params

  if (
    fullSongRuns >= MASTERY_MIN_FULL_RUNS &&
    fullSongHealth >= 0.9 &&
    !latestHadWrongOrHesitation &&
    trend !== 'slipping' &&
    tuningHabit === null
  ) {
    return 'mastered'
  }
  if (fullSongHealth < 0.55 || (recentWrongRuns >= 2 && fullSongHealth < 0.85)) {
    return 'needs-work'
  }
  if (
    fullSongHealth < 0.75 ||
    recentWrongRuns >= 2 ||
    latestHadWrongOrHesitation ||
    tuningHabit !== null ||
    trend === 'slipping'
  ) {
    return 'shaky'
  }
  return 'growing'
}

function classifyDiagnosis(params: {
  tier: MasteryTier
  stageCount: number
  drillRuns: number
  drillHealth: number | null
  recentWrongRuns: number
  recentOutOfTuneRuns: number
  fullSongHealth: number
  tuningHabit: SectionTuningHabit | null
}): SectionDiagnosis {
  if (params.tier === 'mastered') return 'mastered'
  if (
    params.stageCount >= 3 &&
    params.drillRuns >= 2 &&
    params.drillHealth !== null &&
    params.drillHealth >= POLISH_CLEAN_THRESHOLD &&
    (params.recentWrongRuns >= 1 || params.fullSongHealth < 0.8)
  ) {
    return 'transition'
  }
  if (params.recentWrongRuns >= 1 || params.fullSongHealth < 0.75) {
    return 'wrong-notes'
  }
  if (params.tuningHabit !== null || params.recentOutOfTuneRuns >= 2) {
    return 'intonation'
  }
  return 'reinforce'
}

function spotLabel(spot: Exclude<SpotId, 'open'>): string {
  return FINGER_SPOT_TEXT[spot] ?? FINGER_SPOTS.find((f) => f.id === spot)?.label ?? spot
}

function formatTuningCue(habit: SectionTuningHabit | null): string {
  if (!habit) {
    return 'Listen carefully to pitch and ring every note cleanly'
  }
  const dir = habit.avgCents > 0 ? 'sharp' : 'flat'
  const fix = habit.avgCents > 0 ? 'roll back toward the scroll' : 'reach toward the bridge'
  const centsText = `${habit.avgCents > 0 ? '+' : '-'}${Math.round(Math.abs(habit.avgCents))}¢`
  return `${spotLabel(habit.spot)} on ${habit.string} string tends ${dir} (${centsText}) — ${fix}`
}

function formatSectionSummary(params: {
  diagnosis: SectionDiagnosis
  trend: MasteryTrend
  tuningHabit: SectionTuningHabit | null
}): string {
  switch (params.diagnosis) {
    case 'mastered':
      return 'Solid and steady across recent runs'
    case 'transition':
      return 'Clean in short drills, stumbles in full-song flow'
    case 'wrong-notes':
      return 'Recurring wrong notes or hesitations need slow isolation'
    case 'intonation':
      if (params.tuningHabit) {
        const dir = params.tuningHabit.avgCents > 0 ? 'sharp' : 'flat'
        return `${spotLabel(params.tuningHabit.spot)} on ${params.tuningHabit.string} string tends ${dir} (${Math.round(Math.abs(params.tuningHabit.avgCents))}¢)`
      }
      return 'Repeated out-of-tune notes need focused listening'
    case 'reinforce':
      return params.trend === 'slipping'
        ? 'Slipping slightly — a quick context run will lock it in'
        : 'Almost mastered — a bit more repetition to lock it in'
  }
}

/**
 * Analyzes multi-run song attempt history per Stage 0 section, returning a live
 * Section Health Map and diagnostic classifications reusable across Practice & Parent views.
 */
export function analyzeSongHistory(
  song: Song,
  plan: SongPlan,
  attempts: readonly AttemptRecord[],
): SongMasteryAnalysis {
  const stage0 = plan.stages[0]
  const notes = playableNotes(song)
  if (!stage0 || stage0.sections.length === 0 || notes.length === 0) {
    return {
      fullSongRunCount: 0,
      unlocked: false,
      masteredCount: 0,
      totalSections: 0,
      allMastered: false,
      overallHealth: 0,
      sections: [],
      latestAttemptAt: 0,
      attemptCount: 0,
    }
  }

  const orderedAligned = attempts
    .map((attempt, index) => ({ attempt, index, aligned: alignAttempt(attempt, notes) }))
    .filter((row): row is { attempt: AttemptRecord; index: number; aligned: AlignedAttempt } => {
      if (!row.aligned) return false
      return stage0.sections.some((sec) => matchedForSection(row.aligned!, sec) !== null)
    })
    .sort((a, b) => a.attempt.startedAt - b.attempt.startedAt || a.index - b.index)
    .map((row) => row.aligned)

  const minFullMatched = Math.ceil(notes.length * MIN_COVERAGE_RATIO)
  const validFullRuns = orderedAligned.filter(
    (a) => a.attempt.measures === undefined && a.byIndex.size >= minFullMatched,
  )
  const windowFullRuns = validFullRuns.slice(-MASTERY_FULL_RUN_WINDOW)
  const oldestWindowStart = windowFullRuns[0]?.attempt.startedAt ?? 0

  const tuningFullRuns = validFullRuns.slice(-MASTERY_TUNING_FULL_RUN_WINDOW)
  const oldestTuningStart = tuningFullRuns[0]?.attempt.startedAt ?? 0

  const validDrills = orderedAligned.filter((a) => a.attempt.measures !== undefined)

  const sections: SectionMastery[] = stage0.sections.map((sec) => {
    const secFullRuns: SectionRun[] = []
    for (const run of windowFullRuns) {
      const matched = matchedForSection(run, sec)
      if (matched) {
        secFullRuns.push({ attempt: run.attempt, matched, smoothness: smoothnessScore(matched) })
      }
    }

    const fullSongRuns = secFullRuns.length
    const smoothnesses = secFullRuns.map((r) => r.smoothness)
    const fullSongHealth = weightedAverage(smoothnesses)
    const latestFullRun = secFullRuns[fullSongRuns - 1]
    const latestFullSongSmoothness = latestFullRun ? latestFullRun.smoothness : null
    const latestHadWrongOrHesitation = latestFullRun ? hasWrongOrHesitation(latestFullRun.matched) : false

    const last3Full = secFullRuns.slice(-3)
    const recentWrongRuns = last3Full.filter((r) => hasWrongOrHesitation(r.matched)).length
    const recentOutOfTuneRuns = last3Full.filter((r) =>
      r.matched.some((n) => n.verdict === 'out-of-tune'),
    ).length

    const secDrills: SectionRun[] = []
    for (const drill of validDrills) {
      if (drill.attempt.startedAt < oldestWindowStart) continue
      const matched = matchedForSection(drill, sec)
      if (matched) {
        secDrills.push({ attempt: drill.attempt, matched, smoothness: smoothnessScore(matched) })
      }
    }
    const windowedDrills = secDrills.slice(-MASTERY_DRILL_WINDOW)
    const drillRuns = windowedDrills.length
    const drillHealth =
      drillRuns > 0 ? weightedAverage(windowedDrills.map((d) => d.smoothness)) : null

    const trend = computeTrend(smoothnesses)

    const tuningPool: SectionRun[] = []
    for (const run of tuningFullRuns) {
      const matched = matchedForSection(run, sec)
      if (matched) {
        tuningPool.push({ attempt: run.attempt, matched, smoothness: smoothnessScore(matched) })
      }
    }
    for (const drill of validDrills) {
      if (drill.attempt.startedAt < oldestTuningStart) continue
      const matched = matchedForSection(drill, sec)
      if (matched) {
        tuningPool.push({ attempt: drill.attempt, matched, smoothness: smoothnessScore(matched) })
      }
    }
    tuningPool.sort((a, b) => a.attempt.startedAt - b.attempt.startedAt)
    const tuningHabit = detectTuningHabit(song, notes, tuningPool)

    const troubleMeasureWeights = new Map<number, number>()
    for (const run of secFullRuns) {
      for (const r of run.matched) {
        const w = noteIssueWeight(r)
        if (w <= 0) continue
        const note = notes[r.index]
        if (!note) continue
        troubleMeasureWeights.set(
          note.measureIndex,
          (troubleMeasureWeights.get(note.measureIndex) ?? 0) + w,
        )
      }
    }
    const troubleMeasures = [...troubleMeasureWeights.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([measureIndex]) => measureIndex)

    const tier = classifyTier({
      fullSongRuns,
      fullSongHealth,
      latestHadWrongOrHesitation,
      recentWrongRuns,
      trend,
      tuningHabit,
    })

    const diagnosis = classifyDiagnosis({
      tier,
      stageCount: plan.stages.length,
      drillRuns,
      drillHealth,
      recentWrongRuns,
      recentOutOfTuneRuns,
      fullSongHealth,
      tuningHabit,
    })

    const priorityScore =
      tier === 'mastered'
        ? 0
        : TIER_URGENCY[tier] +
          (1 - fullSongHealth) * 40 +
          (trend === 'slipping' ? 15 : 0) +
          recentWrongRuns * 10

    const summary = formatSectionSummary({ diagnosis, trend, tuningHabit })

    return {
      sectionIndex: sec.index,
      label: sec.label,
      measureRange: sec.measureRange,
      fullSongRuns,
      fullSongHealth,
      latestFullSongSmoothness,
      latestHadWrongOrHesitation,
      recentWrongRuns,
      recentOutOfTuneRuns,
      drillRuns,
      drillHealth,
      trend,
      tuningHabit,
      troubleMeasures,
      tier,
      diagnosis,
      priorityScore,
      summary,
    }
  })

  const fullSongRunCount = validFullRuns.length
  const masteredCount = sections.filter((s) => s.tier === 'mastered').length
  const totalSections = sections.length
  const allMastered = totalSections > 0 && masteredCount === totalSections
  const overallHealth =
    totalSections > 0
      ? sections.reduce((sum, s) => sum + s.fullSongHealth, 0) / totalSections
      : 0
  const latestAttemptAt =
    orderedAligned.length > 0 ? orderedAligned[orderedAligned.length - 1].attempt.startedAt : 0

  return {
    fullSongRunCount,
    unlocked: fullSongRunCount >= MASTERY_MIN_FULL_RUNS,
    masteredCount,
    totalSections,
    allMastered,
    overallHealth,
    sections,
    latestAttemptAt,
    attemptCount: orderedAligned.length,
  }
}

function formatMeasureSpan(
  measures: readonly number[],
  fallbackRange: readonly [number, number],
): string {
  if (measures.length === 0) {
    const [from, to] = fallbackRange
    return from === to ? `Measure ${from + 1}` : `Measures ${from + 1}–${to + 1}`
  }
  if (measures.length === 1) return `Measure ${measures[0] + 1}`
  return `Measures ${Math.min(...measures) + 1}–${Math.max(...measures) + 1}`
}

function formatPartList(sectionIndices: readonly number[]): string {
  const parts = sectionIndices.map((idx) => idx + 1)
  if (parts.length === 1) return `Part ${parts[0]}`
  if (parts.length === 2) return `Parts ${parts[0]} & ${parts[1]}`
  return `Parts ${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]}`
}

interface PlannedSpot {
  section: SectionMastery
  diagnosis: SectionDiagnosis
  pinned: boolean
  pinRank?: number
}

function makeIsolateStep(spot: PlannedSpot, groupId?: number): MasteryStep {
  const sec = spot.section
  return {
    kind: 'isolate',
    stageIndex: 0,
    sectionIndex: sec.sectionIndex,
    ...(groupId !== undefined ? { groupId } : {}),
    targetSectionIndices: [sec.sectionIndex],
    diagnosis: 'wrong-notes',
    repsRequired: MASTERY_ISOLATE_REPS,
    repsDone: 0,
    completed: false,
    suggestSlow: true,
    ...(spot.pinned ? { pinned: true } : {}),
    reason: `${formatMeasureSpan(sec.troubleMeasures, sec.measureRange)} · slow clean reps`,
  }
}

function makeTuningFocusStep(spot: PlannedSpot): MasteryStep {
  const sec = spot.section
  return {
    kind: 'tuning-focus',
    stageIndex: 0,
    sectionIndex: sec.sectionIndex,
    targetSectionIndices: [sec.sectionIndex],
    diagnosis: 'intonation',
    repsRequired: MASTERY_TUNING_REPS,
    repsDone: 0,
    completed: false,
    suggestSlow: true,
    tuningCue: formatTuningCue(sec.tuningHabit),
    ...(spot.pinned ? { pinned: true } : {}),
    reason: `${formatMeasureSpan(sec.troubleMeasures, sec.measureRange)} · center pitch`,
  }
}

interface EmittedUnit {
  minPinRank: number
  maxPriority: number
  minSection: number
  steps: MasteryStep[]
}

function buildMultiStageUnits(
  plan: SongPlan,
  selected: readonly PlannedSpot[],
): EmittedUnit[] {
  const stage0 = plan.stages[0]
  const stage1 = plan.stages[1]
  const units: EmittedUnit[] = []
  const phraseGroups = new Map<number, PlannedSpot[]>()

  for (const spot of selected) {
    if (spot.diagnosis === 'intonation') {
      units.push({
        minPinRank: spot.pinRank ?? Infinity,
        maxPriority: spot.section.priorityScore,
        minSection: spot.section.sectionIndex,
        steps: [makeTuningFocusStep(spot)],
      })
      continue
    }

    const sec = stage0.sections[spot.section.sectionIndex]
    const parentIndex = sec
      ? stage1.sections.findIndex((s) => sec.startIndex >= s.startIndex && sec.endIndex <= s.endIndex)
      : -1
    const groupKey = parentIndex >= 0 ? parentIndex : spot.section.sectionIndex
    const list = phraseGroups.get(groupKey) ?? []
    list.push(spot)
    phraseGroups.set(groupKey, list)
  }

  for (const [parentIndex, group] of phraseGroups) {
    const inSongOrder = [...group].sort((a, b) => a.section.sectionIndex - b.section.sectionIndex)
    const targetSectionIndices = inSongOrder.map((s) => s.section.sectionIndex)
    const wrongSpots = inSongOrder.filter((s) => s.diagnosis === 'wrong-notes')
    const hasTransition = inSongOrder.some((s) => s.diagnosis === 'transition')
    const groupPinned = inSongOrder.some((s) => s.pinned)
    const minPinRank = Math.min(...inSongOrder.map((g) => g.pinRank ?? Infinity))
    const steps: MasteryStep[] = []

    if (wrongSpots.length > 0) {
      for (const spot of wrongSpots) {
        steps.push(makeIsolateStep(spot, parentIndex))
      }
      if (hasTransition) {
        steps.push({
          kind: 'transition',
          stageIndex: 1,
          sectionIndex: parentIndex,
          groupId: parentIndex,
          targetSectionIndices,
          diagnosis: 'transition',
          repsRequired: MASTERY_TRANSITION_REPS,
          repsDone: 0,
          completed: false,
          ...(groupPinned ? { pinned: true } : {}),
          reason: `Connect ${formatPartList(targetSectionIndices)} smoothly in phrase flow`,
        })
      } else {
        steps.push({
          kind: 'stitch',
          stageIndex: 1,
          sectionIndex: parentIndex,
          groupId: parentIndex,
          targetSectionIndices,
          diagnosis: 'wrong-notes',
          repsRequired: MASTERY_STITCH_REPS,
          repsDone: 0,
          completed: false,
          ...(groupPinned ? { pinned: true } : {}),
          reason:
            targetSectionIndices.length === 1
              ? `Put ${formatPartList(targetSectionIndices)} back in context`
              : `Put ${formatPartList(targetSectionIndices)} together`,
        })
      }
    } else if (hasTransition) {
      steps.push({
        kind: 'transition',
        stageIndex: 1,
        sectionIndex: parentIndex,
        groupId: parentIndex,
        targetSectionIndices,
        diagnosis: 'transition',
        repsRequired: MASTERY_TRANSITION_REPS,
        repsDone: 0,
        completed: false,
        ...(groupPinned ? { pinned: true } : {}),
        reason: `Bridge ${formatPartList(targetSectionIndices)} cleanly in phrase flow`,
      })
    } else {
      steps.push({
        kind: 'reinforce',
        stageIndex: 1,
        sectionIndex: parentIndex,
        groupId: parentIndex,
        targetSectionIndices,
        diagnosis: 'reinforce',
        repsRequired: MASTERY_REINFORCE_REPS,
        repsDone: 0,
        completed: false,
        ...(groupPinned ? { pinned: true } : {}),
        reason: `Lock in ${formatPartList(targetSectionIndices)} in context`,
      })
    }

    units.push({
      minPinRank,
      maxPriority: Math.max(...group.map((g) => g.section.priorityScore)),
      minSection: inSongOrder[0].section.sectionIndex,
      steps,
    })
  }

  return units.sort((a, b) => {
    if (a.minPinRank !== b.minPinRank) return a.minPinRank - b.minPinRank
    return b.maxPriority - a.maxPriority || a.minSection - b.minSection
  })
}

function buildTwoStageSteps(selected: readonly PlannedSpot[]): MasteryStep[] {
  const steps: MasteryStep[] = []
  for (const spot of selected) {
    if (spot.diagnosis === 'intonation') {
      steps.push(makeTuningFocusStep(spot))
    } else if (spot.diagnosis === 'wrong-notes') {
      steps.push(makeIsolateStep(spot))
    } else {
      steps.push({
        kind: 'reinforce',
        stageIndex: 0,
        sectionIndex: spot.section.sectionIndex,
        targetSectionIndices: [spot.section.sectionIndex],
        diagnosis: 'reinforce',
        repsRequired: MASTERY_REINFORCE_REPS,
        repsDone: 0,
        completed: false,
        ...(spot.pinned ? { pinned: true } : {}),
        reason: `Lock in ${spot.section.label} with steady reps`,
      })
    }
  }
  return steps
}

function resolvePinnedDiagnosis(
  sec: SectionMastery,
  strategy: ParentStrategyOverride,
  stageCount: number,
): SectionDiagnosis {
  const resolved: SectionDiagnosis =
    strategy !== 'auto'
      ? strategy
      : sec.fullSongRuns === 0
        ? 'wrong-notes'
        : sec.diagnosis === 'mastered'
          ? 'reinforce'
          : sec.diagnosis
  if (stageCount < 3 && resolved === 'transition') {
    return 'wrong-notes'
  }
  return resolved
}

function collectPinnedSpots(
  analysis: SongMasteryAnalysis,
  parentFocus: ParentFocus | undefined,
  stageCount: number,
): PlannedSpot[] {
  if (!parentFocus || parentFocus.pinnedSections.length === 0) return []
  const byIndex = new Map(analysis.sections.map((s) => [s.sectionIndex, s]))
  const seen = new Set<number>()
  const spots: PlannedSpot[] = []
  for (const pin of parentFocus.pinnedSections) {
    if (!Number.isInteger(pin.sectionIndex) || seen.has(pin.sectionIndex)) continue
    const sec = byIndex.get(pin.sectionIndex)
    if (!sec) continue
    seen.add(pin.sectionIndex)
    spots.push({
      section: sec,
      diagnosis: resolvePinnedDiagnosis(sec, pin.strategy, stageCount),
      pinned: true,
      pinRank: spots.length,
    })
    if (spots.length >= MASTERY_MAX_PRIORITY_SPOTS) break
  }
  return spots
}

/**
 * Generates a diagnostic Suzuki MasteryPlan from live `SongMasteryAnalysis` and optional `parentFocus`.
 * Returns `null` if the song has <= 1 stage, or if Mastery is locked without valid parent pins.
 */
export function buildMasteryPlan(
  _song: Song,
  plan: SongPlan,
  analysis: SongMasteryAnalysis,
  opts: BuildMasteryPlanOptions,
): MasteryPlan | null {
  if (plan.stages.length <= 1) return null

  const pinnedSpots = collectPinnedSpots(analysis, opts.parentFocus, plan.stages.length)
  if (!analysis.unlocked && pinnedSpots.length === 0) return null

  const baselineTiers: Record<number, MasteryTier> = {}
  for (const sec of analysis.sections) {
    if (sec.fullSongRuns > 0) {
      baselineTiers[sec.sectionIndex] = sec.tier
    }
  }

  if (pinnedSpots.length === 0 && analysis.allMastered) {
    return {
      generatedAt: opts.now,
      basedOnLatestAttemptAt: analysis.latestAttemptAt,
      sourceMode: opts.sourceMode,
      isMaintenance: true,
      baselineTiers,
      steps: [
        {
          kind: 'full-song',
          stageIndex: plan.stages.length - 1,
          sectionIndex: 0,
          targetSectionIndices: analysis.sections.map((s) => s.sectionIndex),
          diagnosis: 'mastered',
          repsRequired: MASTERY_FULL_SONG_REPS,
          repsDone: 0,
          completed: false,
          reason: 'Play the full song to keep all parts mastered',
        },
      ],
      currentStepIndex: 0,
      completed: false,
      updatedAt: opts.now,
    }
  }

  const pinnedIndices = new Set(pinnedSpots.map((p) => p.section.sectionIndex))
  const remainingSlots = Math.max(0, MASTERY_MAX_PRIORITY_SPOTS - pinnedSpots.length)
  const autoFilledSpots: PlannedSpot[] =
    analysis.unlocked && remainingSlots > 0
      ? analysis.sections
          .filter((s) => s.tier !== 'mastered' && !pinnedIndices.has(s.sectionIndex))
          .sort((a, b) => b.priorityScore - a.priorityScore || a.sectionIndex - b.sectionIndex)
          .slice(0, remainingSlots)
          .map((section) => ({
            section,
            diagnosis: section.diagnosis,
            pinned: false,
          }))
      : []

  const selected = [...pinnedSpots, ...autoFilledSpots]

  const drillSteps =
    plan.stages.length >= 3
      ? buildMultiStageUnits(plan, selected).flatMap((u) => u.steps)
      : buildTwoStageSteps(selected)

  const steps: MasteryStep[] = [
    ...drillSteps,
    {
      kind: 'full-song',
      stageIndex: plan.stages.length - 1,
      sectionIndex: 0,
      targetSectionIndices: selected.map((s) => s.section.sectionIndex).sort((a, b) => a - b),
      diagnosis: 'reinforce',
      repsRequired: MASTERY_FULL_SONG_REPS,
      repsDone: 0,
      completed: false,
      reason: 'Play the full song to check your progress',
    },
  ]

  return {
    generatedAt: opts.now,
    basedOnLatestAttemptAt: analysis.latestAttemptAt,
    sourceMode: opts.sourceMode,
    isMaintenance: false,
    baselineTiers,
    steps,
    currentStepIndex: 0,
    completed: false,
    updatedAt: opts.now,
  }
}

/**
 * Automatically unpins any section in `parentFocus` that has reached `mastered`
 * once Mastery analysis is unlocked, preserving a non-empty `coachNote` if present.
 */
export function pruneMasteredParentFocus(
  parentFocus: ParentFocus | undefined,
  analysis: SongMasteryAnalysis,
  now: number,
): { parentFocus: ParentFocus | undefined; unpinnedSections: number[] } {
  if (!parentFocus || !analysis.unlocked || parentFocus.pinnedSections.length === 0) {
    return { parentFocus, unpinnedSections: [] }
  }

  const byIndex = new Map(analysis.sections.map((s) => [s.sectionIndex, s]))
  const remainingPins: ParentSectionPin[] = []
  const unpinnedSections: number[] = []

  for (const pin of parentFocus.pinnedSections) {
    const sec = byIndex.get(pin.sectionIndex)
    if (sec?.tier === 'mastered') {
      unpinnedSections.push(pin.sectionIndex)
    } else {
      remainingPins.push(pin)
    }
  }

  if (unpinnedSections.length === 0) {
    return { parentFocus, unpinnedSections: [] }
  }

  const coachNote = parentFocus.coachNote?.trim()
  if (remainingPins.length === 0 && !coachNote) {
    return { parentFocus: undefined, unpinnedSections }
  }

  return {
    parentFocus: {
      pinnedSections: remainingPins,
      ...(coachNote ? { coachNote } : {}),
      updatedAt: now,
    },
    unpinnedSections,
  }
}

/**
 * Checks whether one completed drill repetition meets its Mastery gate:
 * - `isolate`: zero wrong/missed/wrongTries AND smoothness >= 0.85
 * - `tuning-focus`: zero wrong/missed/wrongTries AND smoothness >= 0.90
 * - `stitch` / `transition` / `reinforce`: smoothness >= 0.85
 */
export function checkMasteryRep(
  kind: Exclude<MasteryStepKind, 'full-song'>,
  results: readonly NoteResult[],
): MasteryRepCheck {
  if (results.length === 0) return { passed: false, reason: 'smoothness' }
  if (kind === 'isolate' || kind === 'tuning-focus') {
    if (hasWrongOrHesitation(results)) {
      return { passed: false, reason: 'wrong-note' }
    }
  }
  const score = smoothnessScore(results)
  if (kind === 'tuning-focus') {
    if (score < MASTERY_TUNING_THRESHOLD) {
      return { passed: false, reason: 'tuning' }
    }
    return { passed: true, reason: 'ok' }
  }
  if (score < POLISH_CLEAN_THRESHOLD) {
    return { passed: false, reason: 'smoothness' }
  }
  return { passed: true, reason: 'ok' }
}

/**
 * Returns whether `stepIndex` is unlocked in `masteryPlan`:
 * - `isolate`, `tuning-focus`, `reinforce`, and standalone `transition`: unlocked immediately
 * - `stitch` or grouped `transition`: unlocked once all `isolate` steps in its `groupId` complete
 * - `full-song`: unlocked once all non-`full-song` drill steps complete
 */
export function isMasteryStepUnlocked(masteryPlan: MasteryPlan, stepIndex: number): boolean {
  const step = masteryPlan.steps[stepIndex]
  if (!step) return false
  if (step.kind === 'isolate' || step.kind === 'tuning-focus' || step.kind === 'reinforce') {
    return true
  }
  if (step.kind === 'stitch' || step.kind === 'transition') {
    if (step.groupId === undefined) return true
    return masteryPlan.steps
      .filter((s) => s.kind === 'isolate' && s.groupId === step.groupId)
      .every((s) => s.completed)
  }
  return masteryPlan.steps.filter((s) => s.kind !== 'full-song').every((s) => s.completed)
}

function pickNextStepIndex(
  masteryPlan: MasteryPlan,
  completedStep: MasteryStep,
  fallbackIndex: number,
): number {
  if (completedStep.kind === 'isolate' && completedStep.groupId !== undefined) {
    const groupFollowUp = masteryPlan.steps.findIndex(
      (s, i) =>
        (s.kind === 'stitch' || s.kind === 'transition') &&
        s.groupId === completedStep.groupId &&
        !s.completed &&
        isMasteryStepUnlocked(masteryPlan, i),
    )
    if (groupFollowUp !== -1) return groupFollowUp
  }
  const firstAvailable = masteryPlan.steps.findIndex(
    (s, i) => !s.completed && isMasteryStepUnlocked(masteryPlan, i),
  )
  return firstAvailable !== -1 ? firstAvailable : fallbackIndex
}

/** Advances one successful repetition on `stepIndex` and computes the next step focus. */
export function advanceMasteryRep(
  masteryPlan: MasteryPlan,
  stepIndex: number,
  now: number,
): MasteryAdvanceOutcome {
  const step = masteryPlan.steps[stepIndex]
  if (!step) {
    return {
      kind: 'step-done',
      plan: { ...masteryPlan, updatedAt: now },
      completedStepIndex: stepIndex,
      nextStepIndex: masteryPlan.currentStepIndex,
    }
  }

  if (step.completed) {
    const preserved: MasteryPlan = { ...masteryPlan, updatedAt: now }
    if (step.kind === 'full-song') {
      return { kind: 'plan-done', plan: preserved }
    }
    return {
      kind: 'step-done',
      plan: preserved,
      completedStepIndex: stepIndex,
      nextStepIndex: masteryPlan.currentStepIndex,
    }
  }

  const nextRepsDone = step.repsDone + 1
  if (nextRepsDone < step.repsRequired) {
    const steps = masteryPlan.steps.map((s, i) =>
      i === stepIndex ? { ...s, repsDone: nextRepsDone } : s,
    )
    return {
      kind: 'rep',
      plan: { ...masteryPlan, steps, currentStepIndex: stepIndex, updatedAt: now },
      repsDone: nextRepsDone,
      repsRequired: step.repsRequired,
    }
  }

  const steps = masteryPlan.steps.map((s, i) =>
    i === stepIndex ? { ...s, repsDone: s.repsRequired, completed: true } : s,
  )

  if (step.kind === 'full-song') {
    return {
      kind: 'plan-done',
      plan: {
        ...masteryPlan,
        steps,
        currentStepIndex: stepIndex,
        completed: true,
        updatedAt: now,
      },
    }
  }

  const updatedPlan: MasteryPlan = { ...masteryPlan, steps, updatedAt: now }
  const nextStepIndex = pickNextStepIndex(updatedPlan, step, stepIndex)
  return {
    kind: 'step-done',
    plan: { ...updatedPlan, currentStepIndex: nextStepIndex },
    completedStepIndex: stepIndex,
    nextStepIndex,
  }
}

/** Saves partial reps on an incomplete step, clamped to `0..repsRequired - 1`. */
export function saveMasteryPartialReps(
  masteryPlan: MasteryPlan,
  stepIndex: number,
  repsDone: number,
  now: number,
): MasteryPlan {
  const step = masteryPlan.steps[stepIndex]
  if (!step || step.completed) return masteryPlan
  const clamped = Math.max(0, Math.min(step.repsRequired - 1, Math.floor(repsDone)))
  const steps = masteryPlan.steps.map((s, i) =>
    i === stepIndex ? { ...s, repsDone: clamped } : s,
  )
  return { ...masteryPlan, steps, currentStepIndex: stepIndex, updatedAt: now }
}

/** Overall completion fraction across all reps in `masteryPlan` (0..1). */
export function masteryProgressFraction(masteryPlan: MasteryPlan): number {
  if (masteryPlan.completed) return 1
  let total = 0
  let done = 0
  for (const step of masteryPlan.steps) {
    total += step.repsRequired
    done += step.completed ? step.repsRequired : Math.min(step.repsDone, step.repsRequired)
  }
  if (total === 0) return 0
  return Math.min(1, Math.max(0, done / total))
}

/** Returns true once at least one rep or step in `masteryPlan` has been completed. */
export function hasMasteryPlanProgress(masteryPlan: MasteryPlan): boolean {
  if (masteryPlan.completed) return true
  return masteryPlan.steps.some((s) => s.completed || s.repsDone > 0)
}

/** Returns true when `analysis` includes attempts newer than `masteryPlan.basedOnLatestAttemptAt`. */
export function isMasteryPlanStale(
  masteryPlan: MasteryPlan,
  analysis: SongMasteryAnalysis,
): boolean {
  return analysis.latestAttemptAt > masteryPlan.basedOnLatestAttemptAt
}

/** Records that an attempt saved by Mastery mode itself has been accounted for. */
export function acknowledgeMasteryAttempt(
  masteryPlan: MasteryPlan,
  attemptStartedAt: number,
  now: number,
): MasteryPlan {
  return {
    ...masteryPlan,
    basedOnLatestAttemptAt: Math.max(masteryPlan.basedOnLatestAttemptAt, attemptStartedAt),
    updatedAt: now,
  }
}

/** Computes upward section tier transitions between `baselineTiers` and `sections`. */
export function computeMasteryLevelUps(
  baselineTiers: Readonly<Record<number, MasteryTier>>,
  sections: readonly SectionMastery[],
): MasteryLevelUp[] {
  const levelUps: MasteryLevelUp[] = []
  for (const sec of sections) {
    const fromTier = baselineTiers[sec.sectionIndex]
    if (!fromTier) continue
    if (TIER_RANK[sec.tier] > TIER_RANK[fromTier]) {
      levelUps.push({
        sectionIndex: sec.sectionIndex,
        label: sec.label,
        fromTier,
        toTier: sec.tier,
      })
    }
  }
  return levelUps
}

/** Kid-friendly label for a Mastery step based on the song's section plan. */
export function masteryStepLabel(step: MasteryStep, plan: SongPlan): string {
  if (step.kind === 'full-song') return 'Full song'
  const section = plan.stages[step.stageIndex]?.sections[step.sectionIndex]
  const isContextStage = step.stageIndex > 0
  if (!section) {
    return isContextStage
      ? `Longer Part ${step.sectionIndex + 1}`
      : `Part ${step.sectionIndex + 1}`
  }
  if (isContextStage && section.label.startsWith('Part ')) {
    return `Longer ${section.label}`
  }
  return section.label
}

/** Finds the best matching drill step index in `masteryPlan` for Stage 0 `sectionIndex`, or `null`. */
export function findMasteryStepForSection(
  masteryPlan: MasteryPlan,
  sectionIndex: number,
): number | null {
  const drillSteps = masteryPlan.steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => step.kind !== 'full-song')

  const incompleteStage0 = drillSteps.find(
    ({ step }) => !step.completed && step.stageIndex === 0 && step.sectionIndex === sectionIndex,
  )
  if (incompleteStage0) return incompleteStage0.index

  const incompleteTarget = drillSteps.find(
    ({ step }) => !step.completed && step.targetSectionIndices.includes(sectionIndex),
  )
  if (incompleteTarget) return incompleteTarget.index

  const anyStage0 = drillSteps.find(
    ({ step }) => step.stageIndex === 0 && step.sectionIndex === sectionIndex,
  )
  if (anyStage0) return anyStage0.index

  const anyTarget = drillSteps.find(({ step }) =>
    step.targetSectionIndices.includes(sectionIndex),
  )
  return anyTarget ? anyTarget.index : null
}
