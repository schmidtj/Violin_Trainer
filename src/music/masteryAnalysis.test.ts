import { describe, expect, it } from 'vitest'
import { BUILTIN_SONGS } from '../songs/library'
import { midi } from './pitch'
import type { NoteResult } from './results'
import { buildSongPlan } from './sections'
import { parseMeasures, playableNotes, type Song, type SongId } from './song'
import {
  MASTERY_COACH_NOTE_MAX_LEN,
  MASTERY_DRILL_WINDOW,
  MASTERY_FULL_RUN_WINDOW,
  MASTERY_FULL_SONG_REPS,
  MASTERY_ISOLATE_REPS,
  MASTERY_MAX_PRIORITY_SPOTS,
  MASTERY_MIN_FULL_RUNS,
  MASTERY_RECENCY_DECAY,
  MASTERY_REINFORCE_REPS,
  MASTERY_STITCH_REPS,
  MASTERY_TIER_LABEL,
  MASTERY_TRANSITION_REPS,
  MASTERY_TUNING_CENTS,
  MASTERY_TUNING_FULL_RUN_WINDOW,
  MASTERY_TUNING_LATEST_CENTS,
  MASTERY_TUNING_MIN_SAMPLES,
  MASTERY_TUNING_REPS,
  MASTERY_TUNING_THRESHOLD,
  acknowledgeMasteryAttempt,
  advanceMasteryRep,
  analyzeSongHistory,
  buildMasteryPlan,
  checkMasteryRep,
  computeMasteryLevelUps,
  findMasteryStepForSection,
  hasActiveParentPins,
  hasMasteryPlanProgress,
  isAlignedAttempt,
  isMasteryPlanStale,
  isMasteryStepUnlocked,
  masteryProgressFraction,
  masteryStepLabel,
  pruneMasteredParentFocus,
  saveMasteryPartialReps,
  type AttemptRecord,
  type MasteryTier,
  type ParentFocus,
  type SectionMastery,
} from './masteryAnalysis'

function songFromSpec(notes: string, opts: Partial<Song> = {}): Song {
  return {
    id: 'test-song' as SongId,
    title: 'Test',
    source: 'user',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 72,
    measures: parseMeasures(notes),
    skills: ['open-a-e'],
    order: 0,
    ...opts,
  }
}

function cleanResultsFor(song: Song, startIndex = 0, endExclusive?: number): NoteResult[] {
  const notes = playableNotes(song)
  const end = endExclusive ?? notes.length
  return notes.slice(startIndex, end).map((n) => ({
    index: n.index,
    expected: n.midi,
    played: n.midi,
    cents: 0,
    verdict: 'correct',
    wrongTries: [],
  }))
}

function makeAttempt(
  startedAt: number,
  results: readonly NoteResult[],
  opts: Partial<AttemptRecord> = {},
): AttemptRecord {
  return {
    startedAt,
    mode: 'wait',
    results,
    accuracy: 1,
    ...opts,
  }
}

function makeNoteResult(index: number, overrides: Partial<NoteResult> = {}): NoteResult {
  return {
    index,
    expected: midi(69),
    played: midi(69),
    cents: 0,
    verdict: 'correct',
    wrongTries: [],
    ...overrides,
  }
}

function withSectionMistakes(
  results: NoteResult[],
  indices: readonly number[],
  patch: Partial<NoteResult>,
): NoteResult[] {
  const copy = [...results]
  for (const idx of indices) {
    copy[idx] = { ...copy[idx], ...patch }
  }
  return copy
}

describe('mastery constants', () => {
  it('exports the exact spec constants', () => {
    expect(MASTERY_MIN_FULL_RUNS).toBe(2)
    expect(MASTERY_FULL_RUN_WINDOW).toBe(8)
    expect(MASTERY_RECENCY_DECAY).toBe(0.72)
    expect(MASTERY_DRILL_WINDOW).toBe(6)
    expect(MASTERY_TUNING_FULL_RUN_WINDOW).toBe(4)
    expect(MASTERY_TUNING_MIN_SAMPLES).toBe(3)
    expect(MASTERY_TUNING_CENTS).toBe(10)
    expect(MASTERY_TUNING_LATEST_CENTS).toBe(8)
    expect(MASTERY_MAX_PRIORITY_SPOTS).toBe(3)
    expect(MASTERY_TUNING_THRESHOLD).toBe(0.9)
    expect(MASTERY_ISOLATE_REPS).toBe(3)
    expect(MASTERY_STITCH_REPS).toBe(2)
    expect(MASTERY_TRANSITION_REPS).toBe(3)
    expect(MASTERY_TUNING_REPS).toBe(3)
    expect(MASTERY_REINFORCE_REPS).toBe(2)
    expect(MASTERY_FULL_SONG_REPS).toBe(1)
    expect(MASTERY_COACH_NOTE_MAX_LEN).toBe(140)
    expect(MASTERY_TIER_LABEL).toEqual({
      mastered: 'Mastered',
      growing: 'Growing',
      shaky: 'Shaky',
      'needs-work': 'Needs work',
    })
  })
})

describe('analyzeSongHistory unlock & edit-safety', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const twinklePlan = buildSongPlan(twinkle)

  it('stays locked with < 2 full-song runs and buildMasteryPlan returns null', () => {
    const emptyAnalysis = analyzeSongHistory(twinkle, twinklePlan, [])
    expect(emptyAnalysis.unlocked).toBe(false)
    expect(emptyAnalysis.fullSongRunCount).toBe(0)
    expect(buildMasteryPlan(twinkle, twinklePlan, emptyAnalysis, { now: 1000, sourceMode: 'wait' })).toBeNull()

    const oneRun = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, cleanResultsFor(twinkle)),
      makeAttempt(200, cleanResultsFor(twinkle, 0, 7), { measures: [0, 1] }),
      makeAttempt(300, cleanResultsFor(twinkle, 0, 7), { measures: [0, 1] }),
    ])
    expect(oneRun.fullSongRunCount).toBe(1)
    expect(oneRun.unlocked).toBe(false)
    expect(buildMasteryPlan(twinkle, twinklePlan, oneRun, { now: 1000, sourceMode: 'wait' })).toBeNull()
  })

  it('ignores stale attempts whose expected MIDI mismatches playableNotes and <80% false starts', () => {
    const staleResults = cleanResultsFor(twinkle).map((r) => ({ ...r, expected: midi(r.expected + 2) }))
    const partialStaleResults = cleanResultsFor(twinkle)
    partialStaleResults[0] = { ...partialStaleResults[0], expected: midi(60) }
    const threeNoteFalseStart = cleanResultsFor(twinkle, 0, 3)

    const attempts: AttemptRecord[] = [
      makeAttempt(100, staleResults),
      makeAttempt(200, partialStaleResults),
      makeAttempt(300, threeNoteFalseStart),
      makeAttempt(400, cleanResultsFor(twinkle, 0, 4), { measures: [0, 1] }),
      makeAttempt(500, cleanResultsFor(twinkle)),
    ]

    const analysis = analyzeSongHistory(twinkle, twinklePlan, attempts)
    expect(analysis.fullSongRunCount).toBe(1)
    expect(analysis.unlocked).toBe(false)
    expect(analysis.sections[0].fullSongRuns).toBe(1)
    expect(analysis.sections[0].drillRuns).toBe(0)
    expect(analysis.sections[0].fullSongHealth).toBe(1)
  })
})

describe('rolling health, wait-mode wrongTries, tiers & trends', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const twinklePlan = buildSongPlan(twinkle)

  it('marks all sections mastered after 2 clean full-song runs and builds a 1-step maintenance plan', () => {
    const attempts = [
      makeAttempt(100, cleanResultsFor(twinkle)),
      makeAttempt(200, cleanResultsFor(twinkle)),
    ]
    const analysis = analyzeSongHistory(twinkle, twinklePlan, attempts)
    expect(analysis.unlocked).toBe(true)
    expect(analysis.fullSongRunCount).toBe(2)
    expect(analysis.masteredCount).toBe(6)
    expect(analysis.totalSections).toBe(6)
    expect(analysis.allMastered).toBe(true)
    expect(analysis.overallHealth).toBeCloseTo(1)
    for (const sec of analysis.sections) {
      expect(sec.tier).toBe('mastered')
      expect(sec.diagnosis).toBe('mastered')
      expect(sec.priorityScore).toBe(0)
    }

    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 500, sourceMode: 'wait' })!
    expect(plan).not.toBeNull()
    expect(plan.isMaintenance).toBe(true)
    expect(plan.steps).toHaveLength(1)
    expect(plan.steps[0].kind).toBe('full-song')
    expect(plan.steps[0].repsRequired).toBe(MASTERY_FULL_SONG_REPS)
    expect(isMasteryStepUnlocked(plan, 0)).toBe(true)
  })

  it('applies recency weighting (0.72^age) and classifies improving vs slipping trends', () => {
    const roughSec0 = withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })
    const clean = cleanResultsFor(twinkle)

    // Improving: earlier rough, recent clean (in unsorted input order to also verify chronological sorting)
    const improving = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(300, clean),
      makeAttempt(100, roughSec0),
      makeAttempt(200, roughSec0),
      makeAttempt(400, clean),
    ])

    // Slipping: earlier clean, recent rough
    const slipping = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, clean),
      makeAttempt(200, clean),
      makeAttempt(300, roughSec0),
      makeAttempt(400, roughSec0),
    ])

    expect(improving.sections[0].trend).toBe('improving')
    expect(slipping.sections[0].trend).toBe('slipping')
    expect(improving.sections[0].fullSongHealth).toBeGreaterThan(slipping.sections[0].fullSongHealth)
    expect(improving.sections[1].trend).toBe('steady')

    const singleRun = analyzeSongHistory(twinkle, twinklePlan, [makeAttempt(100, clean)])
    expect(singleRun.sections[0].trend).toBe('new')
  })

  it('counts wait-mode wrongTries in recentWrongRuns: heavy hesitations -> needs-work, single slip -> shaky wrong-notes', () => {
    // Section 0 (notes 0..6): 4 hesitations -> smoothness 5/7 = 0.714 < 0.85 -> needs-work
    // Section 1 (notes 7..13): 1 hesitation -> smoothness 6.5/7 = 0.929 >= 0.85 -> shaky, wrong-notes
    const run = withSectionMistakes(
      withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2, 3], {
        verdict: 'correct',
        wrongTries: [midi(70)],
      }),
      [8],
      {
        verdict: 'correct',
        wrongTries: [midi(70)],
      },
    )

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, run),
      makeAttempt(200, run),
    ])

    expect(analysis.sections[0].recentWrongRuns).toBe(2)
    expect(analysis.sections[0].fullSongHealth).toBeLessThan(0.85)
    expect(analysis.sections[0].tier).toBe('needs-work')
    expect(analysis.sections[0].diagnosis).toBe('wrong-notes')

    expect(analysis.sections[1].recentWrongRuns).toBe(2)
    expect(analysis.sections[1].fullSongHealth).toBeGreaterThanOrEqual(0.85)
    expect(analysis.sections[1].tier).toBe('shaky')
    expect(analysis.sections[1].diagnosis).toBe('wrong-notes')
  })
})

describe('diagnostic classification, tuningHabit & open-string exclusion', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const twinklePlan = buildSongPlan(twinkle)

  it('diagnoses transition when >= 2 clean drills exist yet full-song run has mistakes, skipping Stage 0 isolation', () => {
    const roughSec2 = withSectionMistakes(cleanResultsFor(twinkle), [14, 15], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })
    const cleanDrillSec2 = cleanResultsFor(twinkle, 14, 21)

    const attempts: AttemptRecord[] = [
      makeAttempt(100, roughSec2),
      makeAttempt(200, cleanDrillSec2, { measures: [4, 5] }),
      makeAttempt(300, cleanDrillSec2, { measures: [4, 5] }),
      makeAttempt(400, roughSec2),
    ]

    const analysis = analyzeSongHistory(twinkle, twinklePlan, attempts)
    expect(analysis.sections[2].drillRuns).toBe(2)
    expect(analysis.sections[2].drillHealth).toBeCloseTo(1)
    expect(analysis.sections[2].diagnosis).toBe('transition')

    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 500, sourceMode: 'wait' })!
    expect(plan.steps.map((s) => ({ kind: s.kind, stageIndex: s.stageIndex, repsRequired: s.repsRequired }))).toEqual([
      { kind: 'transition', stageIndex: 1, repsRequired: MASTERY_TRANSITION_REPS },
      { kind: 'full-song', stageIndex: 2, repsRequired: MASTERY_FULL_SONG_REPS },
    ])
  })

  it('diagnoses wrong-notes with no clean drills and emits isolate (suggestSlow) + stitch', () => {
    const roughSec0 = withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, roughSec0),
      makeAttempt(200, roughSec0),
    ])
    expect(analysis.sections[0].diagnosis).toBe('wrong-notes')

    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 500, sourceMode: 'play-through' })!
    expect(plan.sourceMode).toBe('play-through')
    expect(plan.steps[0]).toMatchObject({
      kind: 'isolate',
      stageIndex: 0,
      sectionIndex: 0,
      repsRequired: MASTERY_ISOLATE_REPS,
      suggestSlow: true,
    })
    expect(plan.steps[1]).toMatchObject({
      kind: 'stitch',
      stageIndex: 1,
      sectionIndex: 0,
      repsRequired: MASTERY_STITCH_REPS,
    })
    expect(plan.steps[2]).toMatchObject({
      kind: 'full-song',
      stageIndex: 2,
      repsRequired: MASTERY_FULL_SONG_REPS,
    })
  })

  it('detects recurring sharp fingered tuningHabit and emits tuning-focus with tuningCue', () => {
    // Twinkle section 0 note 4, 5 are F#5 (midi 78 -> E string, spot '1')
    const sharpRun = withSectionMistakes(cleanResultsFor(twinkle), [4, 5], {
      verdict: 'correct',
      cents: 14,
    })

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, sharpRun),
      makeAttempt(200, sharpRun),
    ])

    const sec0 = analysis.sections[0]
    expect(sec0.tuningHabit).toMatchObject({
      string: 'E',
      spot: '1',
      count: 4,
    })
    expect(sec0.tuningHabit!.avgCents).toBeCloseTo(14)
    expect(sec0.tier).toBe('shaky')
    expect(sec0.diagnosis).toBe('intonation')

    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 500, sourceMode: 'wait' })!
    expect(plan.steps[0]).toMatchObject({
      kind: 'tuning-focus',
      stageIndex: 0,
      sectionIndex: 0,
      repsRequired: MASTERY_TUNING_REPS,
      suggestSlow: true,
    })
    expect(plan.steps[0].tuningCue).toBeTruthy()
    expect(plan.steps[0].tuningCue).toContain('E')
    expect(plan.steps[0].tuningCue).toContain('scroll')
  })

  it('excludes open strings (spot === "open") from tuningHabit and allows mastered when within tolerance', () => {
    // Twinkle section 0 notes 0, 1 are A4 (open A) and notes 2, 3 are E5 (open E)
    const sharpOpenRuns = withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2, 3], {
      verdict: 'correct',
      cents: 25,
    })

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, sharpOpenRuns),
      makeAttempt(200, sharpOpenRuns),
      makeAttempt(300, sharpOpenRuns),
      makeAttempt(400, sharpOpenRuns),
    ])

    expect(analysis.sections[0].tuningHabit).toBeNull()
    expect(analysis.sections[0].tier).toBe('mastered')
    expect(analysis.allMastered).toBe(true)
    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 500, sourceMode: 'wait' })!
    expect(plan.steps.some((s) => s.kind === 'tuning-focus')).toBe(false)
  })

  it('clears tuningHabit to null once latest attempt on that fingered spot is clean (< 8 cents)', () => {
    const sharpRun = withSectionMistakes(cleanResultsFor(twinkle), [4, 5], {
      verdict: 'correct',
      cents: 20,
    })
    const cleanLatest = withSectionMistakes(cleanResultsFor(twinkle), [4, 5], {
      verdict: 'correct',
      cents: 2,
    })

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, sharpRun),
      makeAttempt(200, sharpRun),
      makeAttempt(300, cleanLatest),
    ])

    expect(analysis.sections[0].tuningHabit).toBeNull()
    expect(analysis.sections[0].tier).toBe('mastered')
  })

  it('detects flat tuningHabit (reach toward the bridge) and honors SongNote fingering overrides', () => {
    const customFingeringSong = songFromSpec(
      'A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h | D5:q D5:q C#5:q C#5:q | B4:q B4:q A4:h',
    )
    // Mark E5 at measure 0 note 2 & 3 as 4th finger on A string instead of open E
    customFingeringSong.measures[0][2].fingering = { string: 'A', spot: '4' }
    customFingeringSong.measures[0][3].fingering = { string: 'A', spot: '4' }
    const customPlan = buildSongPlan(customFingeringSong)

    const flatFourthFinger = withSectionMistakes(cleanResultsFor(customFingeringSong), [2, 3], {
      verdict: 'correct',
      cents: -16,
    })
    const analysis = analyzeSongHistory(customFingeringSong, customPlan, [
      makeAttempt(100, flatFourthFinger),
      makeAttempt(200, flatFourthFinger),
    ])

    expect(analysis.sections[0].tuningHabit).toMatchObject({
      string: 'A',
      spot: '4',
      count: 4,
    })
    expect(analysis.sections[0].tuningHabit!.avgCents).toBeCloseTo(-16)
    const plan = buildMasteryPlan(customFingeringSong, customPlan, analysis, { now: 300, sourceMode: 'wait' })!
    expect(plan.steps[0].kind).toBe('tuning-focus')
    expect(plan.steps[0].tuningCue).toContain('4th finger')
    expect(plan.steps[0].tuningCue).toContain('bridge')
  })

  it('caps full-song window at 8 runs and ignores drills older than the oldest windowed full run', () => {
    const terribleSec0 = withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2, 3], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })
    const clean = cleanResultsFor(twinkle)
    const oldDrill = cleanResultsFor(twinkle, 0, 7)

    const attempts: AttemptRecord[] = [
      makeAttempt(50, terribleSec0), // 9th oldest full run -> outside 8-run window
      makeAttempt(75, oldDrill, { measures: [0, 1] }), // older than run #2 (startedAt 100)
    ]
    for (let i = 0; i < MASTERY_FULL_RUN_WINDOW; i += 1) {
      attempts.push(makeAttempt(100 + i * 100, clean))
    }

    const analysis = analyzeSongHistory(twinkle, twinklePlan, attempts)
    expect(analysis.fullSongRunCount).toBe(9)
    expect(analysis.sections[0].fullSongRuns).toBe(MASTERY_FULL_RUN_WINDOW)
    expect(analysis.sections[0].fullSongHealth).toBeCloseTo(1)
    expect(analysis.sections[0].troubleMeasures).toEqual([])
    expect(analysis.sections[0].drillRuns).toBe(0)
    expect(analysis.sections[0].tier).toBe('mastered')
  })

  it('diagnoses growing sections with no dominant failure mode as reinforce on Stage 1 (2x)', () => {
    // Runs 1-2 rough (5 wrong notes on sec0 -> 2/7 smoothness), runs 3-5 clean (1.0)
    // -> recentWrongRuns=0, recentOutOfTuneRuns=0, trend='improving', fullSongHealth ~ 0.84 -> growing / reinforce
    const roughSec0 = withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2, 3, 4], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })
    const clean = cleanResultsFor(twinkle)

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, roughSec0),
      makeAttempt(200, roughSec0),
      makeAttempt(300, clean),
      makeAttempt(400, clean),
      makeAttempt(500, clean),
    ])

    expect(analysis.sections[0].tier).toBe('growing')
    expect(analysis.sections[0].diagnosis).toBe('reinforce')

    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 600, sourceMode: 'wait' })!
    expect(plan.steps).toHaveLength(2)
    expect(plan.steps[0]).toMatchObject({
      kind: 'reinforce',
      stageIndex: 1,
      sectionIndex: 0,
      repsRequired: MASTERY_REINFORCE_REPS,
      targetSectionIndices: [0],
    })
    expect(plan.steps[1].kind).toBe('full-song')
  })
})

describe('grouping, deduplication, top-3 cap, and 2-stage / 1-stage / 4-stage songs', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const twinklePlan = buildSongPlan(twinkle)

  it('caps priority spots at 3 when 5 sections are non-mastered', () => {
    let run = cleanResultsFor(twinkle)
    // Make sections 0, 1, 2, 4, 5 rough with distinct severities
    run = withSectionMistakes(run, [0], { verdict: 'out-of-tune', cents: 20 }) // sec 0 (mild)
    run = withSectionMistakes(run, [7, 8], { verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }) // sec 1 (2 wrong)
    run = withSectionMistakes(run, [14, 15, 16], { verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }) // sec 2 (3 wrong)
    run = withSectionMistakes(run, [28], { verdict: 'correct', wrongTries: [midi(70)] }) // sec 4 (1 hesitation)
    run = withSectionMistakes(run, [35, 36, 37, 38], { verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }) // sec 5 (4 wrong)

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [makeAttempt(100, run), makeAttempt(200, run)])
    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 500, sourceMode: 'wait' })!

    const isolates = plan.steps.filter((s) => s.kind === 'isolate')
    expect(isolates).toHaveLength(MASTERY_MAX_PRIORITY_SPOTS)
    expect(isolates.map((s) => s.sectionIndex)).toEqual([5, 2, 1])
  })

  it('deduplicates Stage 1 phrase when wrong-notes and transition share the same Stage 1 parent', () => {
    // Sections 0 & 1 share Stage 1 section 0
    // Section 0: wrong-notes; Section 1: transition (2 clean drills + full-song mistake)
    const roughBoth = withSectionMistakes(
      withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2], {
        verdict: 'wrong-note',
        played: midi(70),
        cents: null,
        wrongTries: [midi(70)],
      }),
      [7, 8],
      {
        verdict: 'wrong-note',
        played: midi(70),
        cents: null,
        wrongTries: [midi(70)],
      },
    )
    const cleanDrillSec1 = cleanResultsFor(twinkle, 7, 14)

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, roughBoth),
      makeAttempt(200, cleanDrillSec1, { measures: [2, 3] }),
      makeAttempt(300, cleanDrillSec1, { measures: [2, 3] }),
      makeAttempt(400, roughBoth),
    ])

    expect(analysis.sections[0].diagnosis).toBe('wrong-notes')
    expect(analysis.sections[1].diagnosis).toBe('transition')

    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 500, sourceMode: 'wait' })!
    expect(
      plan.steps.map((s) => ({
        kind: s.kind,
        stageIndex: s.stageIndex,
        sectionIndex: s.sectionIndex,
        groupId: s.groupId,
        repsRequired: s.repsRequired,
      })),
    ).toEqual([
      { kind: 'isolate', stageIndex: 0, sectionIndex: 0, groupId: 0, repsRequired: MASTERY_ISOLATE_REPS },
      { kind: 'transition', stageIndex: 1, sectionIndex: 0, groupId: 0, repsRequired: MASTERY_TRANSITION_REPS },
      { kind: 'full-song', stageIndex: 2, sectionIndex: 0, groupId: undefined, repsRequired: MASTERY_FULL_SONG_REPS },
    ])
    expect(plan.steps[1].targetSectionIndices).toEqual([0, 1])
  })

  it('groups two wrong-notes spots in the same Stage 1 phrase and locks stitch until both isolates complete', () => {
    const run = withSectionMistakes(
      withSectionMistakes(cleanResultsFor(twinkle), [0, 1], {
        verdict: 'wrong-note',
        played: midi(70),
        cents: null,
        wrongTries: [midi(70)],
      }),
      [7, 8],
      {
        verdict: 'wrong-note',
        played: midi(70),
        cents: null,
        wrongTries: [midi(70)],
      },
    )
    const analysis = analyzeSongHistory(twinkle, twinklePlan, [makeAttempt(100, run), makeAttempt(200, run)])
    let plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 300, sourceMode: 'wait' })!

    expect(plan.steps.map((s) => ({ kind: s.kind, sectionIndex: s.sectionIndex, groupId: s.groupId }))).toEqual([
      { kind: 'isolate', sectionIndex: 0, groupId: 0 },
      { kind: 'isolate', sectionIndex: 1, groupId: 0 },
      { kind: 'stitch', sectionIndex: 0, groupId: 0 },
      { kind: 'full-song', sectionIndex: 0, groupId: undefined },
    ])
    expect(isMasteryStepUnlocked(plan, 2)).toBe(false)

    // Complete first isolate -> stitch still locked until second isolate finishes
    for (let i = 0; i < 3; i += 1) plan = advanceMasteryRep(plan, 0, 400 + i).plan
    expect(isMasteryStepUnlocked(plan, 2)).toBe(false)
    expect(plan.currentStepIndex).toBe(1)

    for (let i = 0; i < 3; i += 1) plan = advanceMasteryRep(plan, 1, 410 + i).plan
    expect(isMasteryStepUnlocked(plan, 2)).toBe(true)
    expect(plan.currentStepIndex).toBe(2)
  })

  it('omits Stage 1 steps on 2-stage songs and returns null on 1-stage songs', () => {
    const tiny = songFromSpec('A4:q B4:q C#5:q D5:q')
    const tinyPlan = buildSongPlan(tiny)
    expect(tinyPlan.stages).toHaveLength(1)
    const tinyAnalysis = analyzeSongHistory(tiny, tinyPlan, [
      makeAttempt(100, cleanResultsFor(tiny)),
      makeAttempt(200, cleanResultsFor(tiny)),
    ])
    expect(buildMasteryPlan(tiny, tinyPlan, tinyAnalysis, { now: 300, sourceMode: 'wait' })).toBeNull()

    const shortSong = songFromSpec('A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h | D5:q D5:q C#5:q C#5:q | B4:q B4:q A4:h')
    const shortPlan = buildSongPlan(shortSong)
    expect(shortPlan.stages).toHaveLength(2)

    const roughSec1 = withSectionMistakes(cleanResultsFor(shortSong), [7, 8], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })
    const roughThenCleanSec0 = withSectionMistakes(cleanResultsFor(shortSong), [0, 1, 2, 3, 4], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })

    const shortAnalysis = analyzeSongHistory(shortSong, shortPlan, [
      makeAttempt(100, roughThenCleanSec0),
      makeAttempt(200, roughThenCleanSec0),
      makeAttempt(300, roughSec1),
      makeAttempt(400, roughSec1),
      makeAttempt(500, roughSec1),
    ])
    expect(shortAnalysis.sections[1].diagnosis).toBe('wrong-notes')
    expect(shortAnalysis.sections[0].tier).toBe('growing')
    expect(shortAnalysis.sections[0].diagnosis).toBe('reinforce')

    const plan = buildMasteryPlan(shortSong, shortPlan, shortAnalysis, { now: 600, sourceMode: 'wait' })!
    expect(plan.steps.map((s) => ({ kind: s.kind, stageIndex: s.stageIndex, sectionIndex: s.sectionIndex, repsRequired: s.repsRequired }))).toEqual([
      { kind: 'isolate', stageIndex: 0, sectionIndex: 1, repsRequired: MASTERY_ISOLATE_REPS },
      { kind: 'reinforce', stageIndex: 0, sectionIndex: 0, repsRequired: MASTERY_REINFORCE_REPS },
      { kind: 'full-song', stageIndex: 1, sectionIndex: 0, repsRequired: MASTERY_FULL_SONG_REPS },
    ])
  })

  it('supports 4-stage songs like Lightly Row', () => {
    const lightly = BUILTIN_SONGS.find((s) => s.id === 'lightly-row')!
    const lightlyPlan = buildSongPlan(lightly)
    expect(lightlyPlan.stages).toHaveLength(4)
    const rough = withSectionMistakes(cleanResultsFor(lightly), [0, 1], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })
    const analysis = analyzeSongHistory(lightly, lightlyPlan, [makeAttempt(100, rough), makeAttempt(200, rough)])
    const plan = buildMasteryPlan(lightly, lightlyPlan, analysis, { now: 300, sourceMode: 'wait' })!
    expect(plan.steps.map((s) => ({ kind: s.kind, stageIndex: s.stageIndex }))).toEqual([
      { kind: 'isolate', stageIndex: 0 },
      { kind: 'stitch', stageIndex: 1 },
      { kind: 'full-song', stageIndex: 3 },
    ])
  })
})

describe('rep gating, unlocking, advancement, staleness & level-ups', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const twinklePlan = buildSongPlan(twinkle)

  it('gates reps per MasteryStepKind', () => {
    // tuning-focus: rejects wrong-note, rejects smoothness < 0.90 ('tuning'), passes >= 0.90
    const withWrongTry = Array.from({ length: 10 }, (_, i) => makeNoteResult(i))
    withWrongTry[0] = makeNoteResult(0, { verdict: 'correct', wrongTries: [midi(70)] })
    expect(checkMasteryRep('tuning-focus', withWrongTry)).toEqual({ passed: false, reason: 'wrong-note' })

    const tuningFail = Array.from({ length: 10 }, (_, i) => makeNoteResult(i))
    tuningFail[0] = makeNoteResult(0, { verdict: 'out-of-tune', cents: 20 })
    tuningFail[1] = makeNoteResult(1, { verdict: 'out-of-tune', cents: 20 })
    tuningFail[2] = makeNoteResult(2, { verdict: 'out-of-tune', cents: 20 }) // 8.5/10 = 0.85 < 0.90
    expect(checkMasteryRep('tuning-focus', tuningFail)).toEqual({ passed: false, reason: 'tuning' })

    const tuningPass = Array.from({ length: 10 }, (_, i) => makeNoteResult(i))
    tuningPass[0] = makeNoteResult(0, { verdict: 'out-of-tune', cents: 20 }) // 9.5/10 = 0.95 >= 0.90
    expect(checkMasteryRep('tuning-focus', tuningPass)).toEqual({ passed: true, reason: 'ok' })

    // isolate: rejects wrong-note even when smoothness >= 0.85, passes >= 0.85 with 0 wrongTries
    expect(checkMasteryRep('isolate', withWrongTry)).toEqual({ passed: false, reason: 'wrong-note' })
    expect(checkMasteryRep('isolate', tuningFail)).toEqual({ passed: true, reason: 'ok' })

    // stitch / transition / reinforce: enforce >= 0.85, allow 1 hesitation
    for (const kind of ['stitch', 'transition', 'reinforce'] as const) {
      expect(checkMasteryRep(kind, withWrongTry)).toEqual({ passed: true, reason: 'ok' })
      const rough = Array.from({ length: 10 }, (_, i) => makeNoteResult(i))
      for (let i = 0; i < 4; i += 1) {
        rough[i] = makeNoteResult(i, { verdict: 'wrong-note', wrongTries: [midi(70)] })
      }
      expect(checkMasteryRep(kind, rough)).toEqual({ passed: false, reason: 'smoothness' })
    }
  })

  it('unlocks standalone steps immediately, locks stitch/grouped-transition behind isolates, and locks full-song behind all drills', () => {
    // Build a plan with:
    // - sec 0 (wrong-notes) + sec 1 (transition) sharing groupId 0 -> [iso 0, trans(grp 0)]
    // - sec 4 (wrong-notes) in groupId 2 -> [iso 4, stitch(grp 2)]
    // - full-song
    const run = withSectionMistakes(
      withSectionMistakes(
        withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2], {
          verdict: 'wrong-note',
          played: midi(70),
          cents: null,
          wrongTries: [midi(70)],
        }),
        [7, 8],
        {
          verdict: 'wrong-note',
          played: midi(70),
          cents: null,
          wrongTries: [midi(70)],
        },
      ),
      [28, 29],
      {
        verdict: 'wrong-note',
        played: midi(70),
        cents: null,
        wrongTries: [midi(70)],
      },
    )
    const cleanDrillSec1 = cleanResultsFor(twinkle, 7, 14)

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, run),
      makeAttempt(200, cleanDrillSec1, { measures: [2, 3] }),
      makeAttempt(300, cleanDrillSec1, { measures: [2, 3] }),
      makeAttempt(400, run),
    ])
    let plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 500, sourceMode: 'wait' })!

    // Steps: [0: iso sec0 (grp0), 1: trans grp0, 2: iso sec4 (grp2), 3: stitch grp2, 4: full-song]
    expect(plan.steps.map((s) => s.kind)).toEqual(['isolate', 'transition', 'isolate', 'stitch', 'full-song'])
    expect(isMasteryStepUnlocked(plan, 0)).toBe(true)
    expect(isMasteryStepUnlocked(plan, 1)).toBe(false)
    expect(isMasteryStepUnlocked(plan, 2)).toBe(true)
    expect(isMasteryStepUnlocked(plan, 3)).toBe(false)
    expect(isMasteryStepUnlocked(plan, 4)).toBe(false)
    expect(hasMasteryPlanProgress(plan)).toBe(false)

    // Complete step 2 out of order -> unlocks step 3 (stitch grp2) and focuses it
    for (let i = 0; i < 2; i += 1) {
      const out = advanceMasteryRep(plan, 2, 600 + i)
      expect(out.kind).toBe('rep')
      plan = out.plan
    }
    expect(hasMasteryPlanProgress(plan)).toBe(true)
    const stepDone = advanceMasteryRep(plan, 2, 605)
    expect(stepDone.kind).toBe('step-done')
    if (stepDone.kind !== 'step-done') throw new Error('expected step-done')
    expect(stepDone.nextStepIndex).toBe(3)
    plan = stepDone.plan
    expect(isMasteryStepUnlocked(plan, 3)).toBe(true)
    expect(isMasteryStepUnlocked(plan, 1)).toBe(false)
    expect(isMasteryStepUnlocked(plan, 4)).toBe(false)

    // Replaying already-completed step 2 preserves completed: true and currentStepIndex (3)
    const replayDrill = advanceMasteryRep(plan, 2, 700)
    expect(replayDrill).toEqual({
      kind: 'step-done',
      plan: { ...plan, updatedAt: 700 },
      completedStepIndex: 2,
      nextStepIndex: 3,
    })

    // Finish remaining drills
    for (let i = 0; i < 3; i += 1) plan = advanceMasteryRep(plan, 0, 710 + i).plan
    expect(isMasteryStepUnlocked(plan, 1)).toBe(true)
    for (let i = 0; i < 3; i += 1) plan = advanceMasteryRep(plan, 1, 720 + i).plan
    for (let i = 0; i < 2; i += 1) plan = advanceMasteryRep(plan, 3, 730 + i).plan
    expect(isMasteryStepUnlocked(plan, 4)).toBe(true)
    expect(plan.currentStepIndex).toBe(4)

    const planDone = advanceMasteryRep(plan, 4, 800)
    expect(planDone.kind).toBe('plan-done')
    expect(planDone.plan.completed).toBe(true)
    expect(masteryProgressFraction(planDone.plan)).toBe(1)

    // Replaying already-completed full-song step returns plan-done without mutating
    const replayFull = advanceMasteryRep(planDone.plan, 4, 900)
    expect(replayFull).toEqual({
      kind: 'plan-done',
      plan: { ...planDone.plan, updatedAt: 900 },
    })
  })

  it('handles partial reps, staleness, acknowledgement, step labels, and section lookup', () => {
    const run = withSectionMistakes(cleanResultsFor(twinkle), [0, 1], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })
    const analysis = analyzeSongHistory(twinkle, twinklePlan, [makeAttempt(100, run), makeAttempt(200, run)])
    let plan = buildMasteryPlan(twinkle, twinklePlan, analysis, { now: 250, sourceMode: 'wait' })!

    expect(isMasteryPlanStale(plan, analysis)).toBe(false)
    const newerAnalysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, run),
      makeAttempt(200, run),
      makeAttempt(300, run),
    ])
    expect(isMasteryPlanStale(plan, newerAnalysis)).toBe(true)

    plan = acknowledgeMasteryAttempt(plan, 300, 350)
    expect(isMasteryPlanStale(plan, newerAnalysis)).toBe(false)
    expect(plan.updatedAt).toBe(350)

    plan = saveMasteryPartialReps(plan, 0, 5, 400)
    expect(plan.steps[0].repsDone).toBe(2)
    expect(plan.steps[0].completed).toBe(false)
    expect(hasMasteryPlanProgress(plan)).toBe(true)
    expect(masteryProgressFraction(plan)).toBeCloseTo(2 / 6)

    expect(masteryStepLabel(plan.steps[0], twinklePlan)).toBe('Part 1')
    expect(masteryStepLabel(plan.steps[1], twinklePlan)).toContain('Part 1')
    expect(masteryStepLabel(plan.steps[2], twinklePlan)).toBe('Full song')

    expect(findMasteryStepForSection(plan, 0)).toBe(0)
    expect(findMasteryStepForSection(plan, 1)).toBeNull()
    expect(findMasteryStepForSection(plan, 4)).toBeNull()
  })

  it('computeMasteryLevelUps returns only upward tier transitions', () => {
    const baseline: Record<number, MasteryTier> = {
      0: 'needs-work',
      1: 'shaky',
      2: 'growing',
      3: 'mastered',
      4: 'shaky',
    }
    const sec = (sectionIndex: number, tier: MasteryTier): SectionMastery => ({
      sectionIndex,
      label: `Part ${sectionIndex + 1}`,
      measureRange: [0, 1],
      fullSongRuns: 2,
      fullSongHealth: 0.9,
      latestFullSongSmoothness: 0.9,
      latestHadWrongOrHesitation: false,
      recentWrongRuns: 0,
      recentOutOfTuneRuns: 0,
      drillRuns: 0,
      drillHealth: null,
      trend: 'steady',
      tuningHabit: null,
      troubleMeasures: [],
      tier,
      diagnosis: tier === 'mastered' ? 'mastered' : 'reinforce',
      priorityScore: 0,
      summary: '',
    })

    const levelUps = computeMasteryLevelUps(baseline, [
      sec(0, 'shaky'),     // up
      sec(1, 'mastered'),  // up
      sec(2, 'growing'),   // flat -> ignored
      sec(3, 'shaky'),     // down -> ignored
      sec(4, 'needs-work'),// down -> ignored
    ])

    expect(levelUps).toEqual([
      { sectionIndex: 0, label: 'Part 1', fromTier: 'needs-work', toTier: 'shaky' },
      { sectionIndex: 1, label: 'Part 2', fromTier: 'shaky', toTier: 'mastered' },
    ])
  })
})

describe('opposite-sign tuning habit clearing, parentFocus steering, auto-unpinning & isAlignedAttempt', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const twinklePlan = buildSongPlan(twinkle)

  it('clears tuningHabit to null when the latest attempt overcorrects in the opposite sign', () => {
    // Twinkle section 0 notes 4, 5 are F#5 (E string, spot '1').
    // With 3 runs at +30c and run 4 at -9c, weighted avgCents stays > +10c and |latestAvg| >= 8c,
    // so only the opposite-sign check prevents reporting "tends sharp".
    const sharpRun = withSectionMistakes(cleanResultsFor(twinkle), [4, 5], {
      verdict: 'correct',
      cents: 30,
    })
    const flatOvercorrection = withSectionMistakes(cleanResultsFor(twinkle), [4, 5], {
      verdict: 'correct',
      cents: -9,
    })

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, sharpRun),
      makeAttempt(200, sharpRun),
      makeAttempt(300, sharpRun),
      makeAttempt(400, flatOvercorrection),
    ])

    expect(analysis.sections[0].tuningHabit).toBeNull()
    expect(analysis.sections[0].tier).toBe('mastered')
  })

  it('builds a pre-unlock parent-pinned plan with 0 full-song runs and omits 0-run baselineTiers', () => {
    const zeroRunAnalysis = analyzeSongHistory(twinkle, twinklePlan, [])
    expect(zeroRunAnalysis.unlocked).toBe(false)

    const parentFocus: ParentFocus = {
      pinnedSections: [{ sectionIndex: 1, strategy: 'auto' }],
      updatedAt: 100,
    }
    expect(hasActiveParentPins(parentFocus)).toBe(true)
    expect(hasActiveParentPins(undefined)).toBe(false)
    expect(hasActiveParentPins({ pinnedSections: [], coachNote: 'Keep bow straight', updatedAt: 100 })).toBe(false)

    const plan = buildMasteryPlan(twinkle, twinklePlan, zeroRunAnalysis, {
      now: 500,
      sourceMode: 'wait',
      parentFocus,
    })!

    expect(plan).not.toBeNull()
    expect(plan.isMaintenance).toBe(false)
    expect(plan.baselineTiers).toEqual({})
    expect(plan.steps).toEqual([
      expect.objectContaining({
        kind: 'isolate',
        stageIndex: 0,
        sectionIndex: 1,
        groupId: 0,
        targetSectionIndices: [1],
        diagnosis: 'wrong-notes',
        repsRequired: MASTERY_ISOLATE_REPS,
        pinned: true,
      }),
      expect.objectContaining({
        kind: 'stitch',
        stageIndex: 1,
        sectionIndex: 0,
        groupId: 0,
        targetSectionIndices: [1],
        diagnosis: 'wrong-notes',
        repsRequired: MASTERY_STITCH_REPS,
        pinned: true,
      }),
      expect.objectContaining({
        kind: 'full-song',
        stageIndex: 2,
        sectionIndex: 0,
        targetSectionIndices: [1],
        repsRequired: MASTERY_FULL_SONG_REPS,
      }),
    ])
    expect(plan.steps[2].pinned).toBeUndefined()

    // Completing the first full-song run from this pre-unlock plan must not celebrate bogus level-ups
    const afterFirstRun = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(600, cleanResultsFor(twinkle)),
    ])
    expect(computeMasteryLevelUps(plan.baselineTiers, afterFirstRun.sections)).toEqual([])
  })

  it('orders pinned sections ahead of auto-filled spots, resolves overrides & generic intonation cue, and marks shared Stage 1 pinned', () => {
    // Twinkle sections:
    // 0 (Part 1, notes 0..6): needs-work (3 wrong notes)
    // 3 (Part 4, notes 21..27): mastered (clean)
    // 4 (Part 5, notes 28..34): growing (5 wrong notes in early runs, then 3 clean runs)
    const earlyRough = withSectionMistakes(
      withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2], {
        verdict: 'wrong-note',
        played: midi(70),
        cents: null,
        wrongTries: [midi(70)],
      }),
      [28, 29, 30, 31, 32],
      {
        verdict: 'wrong-note',
        played: midi(70),
        cents: null,
        wrongTries: [midi(70)],
      },
    )
    const laterOnlyPart1Rough = withSectionMistakes(cleanResultsFor(twinkle), [0, 1, 2], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })

    const analysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, earlyRough),
      makeAttempt(200, earlyRough),
      makeAttempt(300, laterOnlyPart1Rough),
      makeAttempt(400, laterOnlyPart1Rough),
      makeAttempt(500, laterOnlyPart1Rough),
    ])

    expect(analysis.sections[0].tier).toBe('needs-work')
    expect(analysis.sections[3].tier).toBe('mastered')
    expect(analysis.sections[4].tier).toBe('growing')

    // Pin Part 4 (index 3, auto -> reinforce) and Part 5 (index 4, intonation -> tuning-focus with generic cue)
    const plan = buildMasteryPlan(twinkle, twinklePlan, analysis, {
      now: 600,
      sourceMode: 'wait',
      parentFocus: {
        pinnedSections: [
          { sectionIndex: 3, strategy: 'auto' },
          { sectionIndex: 4, strategy: 'intonation' },
        ],
        updatedAt: 550,
      },
    })!

    expect(plan.isMaintenance).toBe(false)
    expect(plan.steps).toEqual([
      expect.objectContaining({
        kind: 'reinforce',
        stageIndex: 1,
        sectionIndex: 1,
        targetSectionIndices: [3],
        pinned: true,
      }),
      expect.objectContaining({
        kind: 'tuning-focus',
        stageIndex: 0,
        sectionIndex: 4,
        targetSectionIndices: [4],
        tuningCue: 'Listen carefully to pitch and ring every note cleanly',
        pinned: true,
      }),
      expect.objectContaining({
        kind: 'isolate',
        stageIndex: 0,
        sectionIndex: 0,
        targetSectionIndices: [0],
      }),
      expect.objectContaining({
        kind: 'stitch',
        stageIndex: 1,
        sectionIndex: 0,
        targetSectionIndices: [0],
      }),
      expect.objectContaining({
        kind: 'full-song',
        stageIndex: 2,
      }),
    ])
    expect(plan.steps[2].pinned).toBeUndefined()
    expect(plan.steps[3].pinned).toBeUndefined()

    // Shared Stage 1 phrase group: pinned section 0 (pinRank 0) + auto-filled section 1 (higher priority) + pinned section 4 (pinRank 1)
    const sharedRun = withSectionMistakes(
      withSectionMistakes(
        withSectionMistakes(cleanResultsFor(twinkle), [0, 1], {
          verdict: 'wrong-note',
          played: midi(70),
          cents: null,
          wrongTries: [midi(70)],
        }),
        [7, 8, 9, 10],
        {
          verdict: 'wrong-note',
          played: midi(70),
          cents: null,
          wrongTries: [midi(70)],
        },
      ),
      [28, 29],
      {
        verdict: 'wrong-note',
        played: midi(70),
        cents: null,
        wrongTries: [midi(70)],
      },
    )
    const sharedAnalysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, sharedRun),
      makeAttempt(200, sharedRun),
    ])
    const sharedPlan = buildMasteryPlan(twinkle, twinklePlan, sharedAnalysis, {
      now: 300,
      sourceMode: 'wait',
      parentFocus: {
        pinnedSections: [
          { sectionIndex: 0, strategy: 'wrong-notes' },
          { sectionIndex: 4, strategy: 'intonation' },
        ],
        updatedAt: 250,
      },
    })!

    // Group 0 (sections 0 & 1) sorts at section 0's pinRank (0), ahead of section 4's pinRank (1)
    expect(
      sharedPlan.steps.map((s) => ({
        kind: s.kind,
        stageIndex: s.stageIndex,
        sectionIndex: s.sectionIndex,
        targetSectionIndices: s.targetSectionIndices,
        pinned: s.pinned,
      })),
    ).toEqual([
      { kind: 'isolate', stageIndex: 0, sectionIndex: 0, targetSectionIndices: [0], pinned: true },
      { kind: 'isolate', stageIndex: 0, sectionIndex: 1, targetSectionIndices: [1], pinned: undefined },
      { kind: 'stitch', stageIndex: 1, sectionIndex: 0, targetSectionIndices: [0, 1], pinned: true },
      { kind: 'tuning-focus', stageIndex: 0, sectionIndex: 4, targetSectionIndices: [4], pinned: true },
      { kind: 'full-song', stageIndex: 2, sectionIndex: 0, targetSectionIndices: [0, 1, 4], pinned: undefined },
    ])
  })

  it('falls back transition override to wrong-notes on 2-stage songs and deduplicates/caps pins at 3', () => {
    const shortSong = songFromSpec('A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h | D5:q D5:q C#5:q C#5:q | B4:q B4:q A4:h')
    const shortPlan = buildSongPlan(shortSong)
    expect(shortPlan.stages).toHaveLength(2)

    const shortAnalysis = analyzeSongHistory(shortSong, shortPlan, [])
    const twoStagePlan = buildMasteryPlan(shortSong, shortPlan, shortAnalysis, {
      now: 200,
      sourceMode: 'wait',
      parentFocus: {
        pinnedSections: [{ sectionIndex: 0, strategy: 'transition' }],
        updatedAt: 100,
      },
    })!

    expect(twoStagePlan.steps).toEqual([
      expect.objectContaining({
        kind: 'isolate',
        stageIndex: 0,
        sectionIndex: 0,
        diagnosis: 'wrong-notes',
        repsRequired: MASTERY_ISOLATE_REPS,
        pinned: true,
      }),
      expect.objectContaining({
        kind: 'full-song',
        stageIndex: 1,
        sectionIndex: 0,
      }),
    ])

    // Deduplication and max-3 capping
    const zeroTwinkle = analyzeSongHistory(twinkle, twinklePlan, [])
    const cappedPlan = buildMasteryPlan(twinkle, twinklePlan, zeroTwinkle, {
      now: 300,
      sourceMode: 'wait',
      parentFocus: {
        pinnedSections: [
          { sectionIndex: 99, strategy: 'wrong-notes' }, // out of range
          { sectionIndex: 4, strategy: 'intonation' },
          { sectionIndex: 4, strategy: 'reinforce' }, // duplicate
          { sectionIndex: 2, strategy: 'intonation' },
          { sectionIndex: 0, strategy: 'intonation' },
          { sectionIndex: 5, strategy: 'intonation' }, // 4th valid -> dropped
        ],
        updatedAt: 200,
      },
    })!

    const drills = cappedPlan.steps.filter((s) => s.kind !== 'full-song')
    expect(drills).toHaveLength(MASTERY_MAX_PRIORITY_SPOTS)
    expect(drills.map((s) => s.sectionIndex)).toEqual([4, 2, 0])
  })

  it('pruneMasteredParentFocus respects unlock state, unpins mastered sections, and preserves coachNote', () => {
    const lockedAnalysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, cleanResultsFor(twinkle)),
    ])
    expect(lockedAnalysis.unlocked).toBe(false)

    const initialFocus: ParentFocus = {
      pinnedSections: [
        { sectionIndex: 0, strategy: 'auto' },
        { sectionIndex: 1, strategy: 'wrong-notes' },
      ],
      coachNote: 'Keep curved pinky',
      updatedAt: 100,
    }

    // Locked -> unchanged
    expect(pruneMasteredParentFocus(initialFocus, lockedAnalysis, 500)).toEqual({
      parentFocus: initialFocus,
      unpinnedSections: [],
    })

    // Unlocked where section 0 is mastered and section 1 is needs-work
    const partialRough = withSectionMistakes(cleanResultsFor(twinkle), [7, 8, 9], {
      verdict: 'wrong-note',
      played: midi(70),
      cents: null,
      wrongTries: [midi(70)],
    })
    const partialAnalysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, partialRough),
      makeAttempt(200, partialRough),
    ])
    expect(partialAnalysis.sections[0].tier).toBe('mastered')
    expect(partialAnalysis.sections[1].tier).toBe('needs-work')

    expect(pruneMasteredParentFocus(initialFocus, partialAnalysis, 600)).toEqual({
      parentFocus: {
        pinnedSections: [{ sectionIndex: 1, strategy: 'wrong-notes' }],
        coachNote: 'Keep curved pinky',
        updatedAt: 600,
      },
      unpinnedSections: [0],
    })

    // All sections mastered with coachNote -> preserves coachNote with empty pinnedSections
    const allCleanAnalysis = analyzeSongHistory(twinkle, twinklePlan, [
      makeAttempt(100, cleanResultsFor(twinkle)),
      makeAttempt(200, cleanResultsFor(twinkle)),
    ])
    expect(pruneMasteredParentFocus(initialFocus, allCleanAnalysis, 700)).toEqual({
      parentFocus: {
        pinnedSections: [],
        coachNote: 'Keep curved pinky',
        updatedAt: 700,
      },
      unpinnedSections: [0, 1],
    })

    // All sections mastered without coachNote -> returns undefined
    const noNoteFocus: ParentFocus = {
      pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }],
      updatedAt: 100,
    }
    expect(pruneMasteredParentFocus(noNoteFocus, allCleanAnalysis, 800)).toEqual({
      parentFocus: undefined,
      unpinnedSections: [0],
    })
  })

  it('isAlignedAttempt validates NoteResult indices and expected MIDIs against playableNotes(song)', () => {
    const valid = makeAttempt(100, cleanResultsFor(twinkle))
    expect(isAlignedAttempt(twinkle, valid)).toBe(true)

    const partialValid = makeAttempt(100, cleanResultsFor(twinkle, 0, 7), { measures: [0, 1] })
    expect(isAlignedAttempt(twinkle, partialValid)).toBe(true)

    const empty = makeAttempt(100, [])
    expect(isAlignedAttempt(twinkle, empty)).toBe(false)

    const mismatchedMidi = makeAttempt(
      100,
      cleanResultsFor(twinkle).map((r, i) => (i === 2 ? { ...r, expected: midi(r.expected + 1) } : r)),
    )
    expect(isAlignedAttempt(twinkle, mismatchedMidi)).toBe(false)

    const outOfBounds = makeAttempt(100, [
      ...cleanResultsFor(twinkle, 0, 3),
      makeNoteResult(999, { expected: midi(69) }),
    ])
    expect(isAlignedAttempt(twinkle, outOfBounds)).toBe(false)
  })
})
