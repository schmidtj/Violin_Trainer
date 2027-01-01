import { describe, expect, it } from 'vitest'
import { BUILTIN_SONGS } from '../songs/library'
import { midi } from './pitch'
import type { NoteResult } from './results'
import { buildSongPlan } from './sections'
import { parseMeasures, playableNotes, type Song, type SongId } from './song'
import {
  MAX_POLISH_SPOTS,
  POLISH_CLEAN_THRESHOLD,
  POLISH_FULL_SONG_REPS,
  POLISH_ISOLATE_REPS,
  POLISH_STITCH_REPS,
  advancePolishRep,
  analyzeRunBySection,
  buildPolishRound,
  checkPolishRep,
  findPolishStepForMeasure,
  isPolishStepUnlocked,
  noteIssueWeight,
  polishProgressFraction,
  polishStepLabel,
  remainingPolishDrillSteps,
  savePolishPartialReps,
  smoothnessScore,
} from './songAnalysis'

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

function cleanResultsFor(song: Song, count?: number): NoteResult[] {
  const notes = playableNotes(song)
  const len = count ?? notes.length
  return notes.slice(0, len).map((n) => ({
    index: n.index,
    expected: n.midi,
    played: n.midi,
    cents: 0,
    verdict: 'correct',
    wrongTries: [],
  }))
}

function makeNoteResult(
  index: number,
  overrides: Partial<NoteResult> = {},
): NoteResult {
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

describe('noteIssueWeight & smoothnessScore', () => {
  it('assigns expected issue weights for each verdict and retry combination', () => {
    expect(noteIssueWeight(makeNoteResult(0))).toBe(0)
    expect(noteIssueWeight(makeNoteResult(0, { verdict: 'out-of-tune', cents: 25 }))).toBe(1)
    expect(noteIssueWeight(makeNoteResult(0, { verdict: 'correct', wrongTries: [midi(70)] }))).toBe(2)
    expect(
      noteIssueWeight(makeNoteResult(0, { verdict: 'out-of-tune', cents: -25, wrongTries: [midi(70)] })),
    ).toBe(3)
    expect(
      noteIssueWeight(makeNoteResult(0, { verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] })),
    ).toBe(3)
    expect(
      noteIssueWeight(makeNoteResult(0, { verdict: 'missed', played: null, cents: null })),
    ).toBe(3)
  })

  it('computes smoothnessScore with 1 for first-try correct, 0.5 for recovered or out-of-tune, 0 otherwise', () => {
    expect(smoothnessScore([])).toBe(0)
    const results = [
      makeNoteResult(0, { verdict: 'correct' }),
      makeNoteResult(1, { verdict: 'out-of-tune' }),
      makeNoteResult(2, { verdict: 'correct', wrongTries: [midi(70)] }),
      makeNoteResult(3, { verdict: 'wrong-note', wrongTries: [midi(70)] }),
    ]
    expect(smoothnessScore(results)).toBeCloseTo((1 + 0.5 + 0.5 + 0) / 4)
  })
})

describe('analyzeRunBySection', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const plan = buildSongPlan(twinkle)

  it('scores Stage 0 sections with issueScore, troubleMeasures, and primaryReason', () => {
    const results = cleanResultsFor(twinkle)
    results[8] = { ...results[8], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[9] = { ...results[9], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[30] = { ...results[30], verdict: 'out-of-tune', cents: 24 }

    const analysis = analyzeRunBySection(twinkle, plan, results)
    expect(analysis).toHaveLength(6)

    expect(analysis[1]).toMatchObject({
      sectionIndex: 1,
      measureRange: [2, 3],
      judgedNotes: 7,
      issueScore: 6,
      wrongOrMissedCount: 2,
      hesitationCount: 0,
      outOfTuneCount: 0,
      troubleMeasures: [2],
      primaryReason: 'wrong-notes',
    })
    expect(analysis[1].accuracy).toBeCloseTo(5 / 7)

    expect(analysis[4]).toMatchObject({
      sectionIndex: 4,
      measureRange: [8, 9],
      judgedNotes: 7,
      issueScore: 1,
      wrongOrMissedCount: 0,
      hesitationCount: 0,
      outOfTuneCount: 1,
      troubleMeasures: [8],
      primaryReason: 'intonation',
    })
    expect(analysis[4].accuracy).toBeCloseTo(6.5 / 7)

    expect(analysis[0].issueScore).toBe(0)
    expect(analysis[0].primaryReason).toBe('clean')
    expect(analysis[0].troubleMeasures).toEqual([])
  })

  it('only returns sections with judgedNotes > 0 for partial prefix results', () => {
    const partial = cleanResultsFor(twinkle, 10)
    partial[8] = { ...partial[8], verdict: 'correct', wrongTries: [midi(70)] }

    const analysis = analyzeRunBySection(twinkle, plan, partial)
    expect(analysis.map((a) => a.sectionIndex)).toEqual([0, 1])
    expect(analysis[0].judgedNotes).toBe(7)
    expect(analysis[1].judgedNotes).toBe(3)
    expect(analysis[1].hesitationCount).toBe(1)
    expect(analysis[1].primaryReason).toBe('hesitations')
  })

  it('orders troubleMeasures by issue count descending, then measure index ascending', () => {
    const results = cleanResultsFor(twinkle)
    // Section 0 covers measure 0 (notes 0..3) and measure 1 (notes 4..6)
    results[0] = { ...results[0], verdict: 'out-of-tune', cents: 25 }
    results[4] = { ...results[4], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[5] = { ...results[5], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[6] = { ...results[6], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }

    const analysis = analyzeRunBySection(twinkle, plan, results)
    expect(analysis[0].troubleMeasures).toEqual([1, 0])

    const round = buildPolishRound(twinkle, plan, results, { now: 1000, sourceMode: 'wait' })!
    const iso = round.steps.find((s) => s.kind === 'isolate')!
    expect(iso.troubleMeasures).toEqual([1, 0])
    expect(iso.reason).toContain('Measures 1–2')
  })
})

describe('buildPolishRound', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const twinklePlan = buildSongPlan(twinkle)

  it('returns null on a clean run', () => {
    const results = cleanResultsFor(twinkle)
    expect(buildPolishRound(twinkle, twinklePlan, results, { now: 1000, sourceMode: 'wait' })).toBeNull()
  })

  it('returns null on a 1-stage tiny song even with errors', () => {
    const tiny = songFromSpec('A4:q B4:q C#5:q D5:q')
    const tinyPlan = buildSongPlan(tiny)
    expect(tinyPlan.stages).toHaveLength(1)
    const results = cleanResultsFor(tiny)
    results[1] = { ...results[1], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }

    expect(buildPolishRound(tiny, tinyPlan, results, { now: 1000, sourceMode: 'wait' })).toBeNull()
  })

  it('skips stitch steps on a 2-stage short song and emits isolate -> full-song', () => {
    const shortSong = songFromSpec('A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h | D5:q D5:q C#5:q C#5:q | B4:q B4:q A4:h')
    const shortPlan = buildSongPlan(shortSong)
    expect(shortPlan.stages).toHaveLength(2)

    const results = cleanResultsFor(shortSong)
    results[8] = { ...results[8], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }

    const round = buildPolishRound(shortSong, shortPlan, results, { now: 1000, sourceMode: 'play-through' })
    expect(round).not.toBeNull()
    expect(round!.steps.map((s) => ({ kind: s.kind, stageIndex: s.stageIndex, sectionIndex: s.sectionIndex, repsRequired: s.repsRequired }))).toEqual([
      { kind: 'isolate', stageIndex: 0, sectionIndex: 1, repsRequired: POLISH_ISOLATE_REPS },
      { kind: 'full-song', stageIndex: 1, sectionIndex: 0, repsRequired: POLISH_FULL_SONG_REPS },
    ])
  })

  it('groups spots by Stage 1 phrase in song order with one shared stitch step per phrase', () => {
    const results = cleanResultsFor(twinkle)
    // Section 0 (notes 0..6): 1 out-of-tune -> issueScore 1 (Stage 1 Section 0)
    results[2] = { ...results[2], verdict: 'out-of-tune', cents: 25 }
    // Section 1 (notes 7..13): 2 wrong-notes -> issueScore 6 (Stage 1 Section 0)
    results[8] = { ...results[8], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[9] = { ...results[9], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    // Section 4 (notes 28..34): 1 wrong-note -> issueScore 3 (Stage 1 Section 2)
    results[30] = { ...results[30], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }

    const round = buildPolishRound(twinkle, twinklePlan, results, {
      now: 5000,
      sourceMode: 'wait',
      previousRoughCount: 4,
      previousRoundNumber: 1,
    })!
    expect(round).not.toBeNull()
    expect(round.roundNumber).toBe(2)
    expect(round.previousRoughCount).toBe(4)
    expect(round.sourceRoughCount).toBe(3)
    expect(round.sourceMode).toBe('wait')
    expect(round.currentStepIndex).toBe(0)
    expect(round.completed).toBe(false)

    expect(
      round.steps.map((s) => ({
        kind: s.kind,
        stageIndex: s.stageIndex,
        sectionIndex: s.sectionIndex,
        groupId: s.groupId,
        repsRequired: s.repsRequired,
      })),
    ).toEqual([
      { kind: 'isolate', stageIndex: 0, sectionIndex: 0, groupId: 0, repsRequired: POLISH_ISOLATE_REPS },
      { kind: 'isolate', stageIndex: 0, sectionIndex: 1, groupId: 0, repsRequired: POLISH_ISOLATE_REPS },
      { kind: 'stitch', stageIndex: 1, sectionIndex: 0, groupId: 0, repsRequired: POLISH_STITCH_REPS },
      { kind: 'isolate', stageIndex: 0, sectionIndex: 4, groupId: 2, repsRequired: POLISH_ISOLATE_REPS },
      { kind: 'stitch', stageIndex: 1, sectionIndex: 2, groupId: 2, repsRequired: POLISH_STITCH_REPS },
      { kind: 'full-song', stageIndex: 2, sectionIndex: 0, groupId: undefined, repsRequired: POLISH_FULL_SONG_REPS },
    ])
  })

  it('caps at MAX_POLISH_SPOTS = 3 selecting the worst spots while keeping full sourceRoughCount', () => {
    const results = cleanResultsFor(twinkle)
    // Make 5 sections rough with distinct issueScores
    // Section 0: 1 out-of-tune (1)
    results[0] = { ...results[0], verdict: 'out-of-tune', cents: 20 }
    // Section 1: 1 wrong-note (3)
    results[7] = { ...results[7], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    // Section 2: 2 wrong-notes (6)
    results[14] = { ...results[14], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[15] = { ...results[15], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    // Section 3: 1 recovered hesitation (2)
    results[21] = { ...results[21], verdict: 'correct', wrongTries: [midi(70)] }
    // Section 5: 3 wrong-notes (9)
    results[35] = { ...results[35], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[36] = { ...results[36], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[37] = { ...results[37], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }

    const round = buildPolishRound(twinkle, twinklePlan, results, { now: 2000, sourceMode: 'play-through' })!
    expect(round.sourceRoughCount).toBe(5)
    const isolates = round.steps.filter((s) => s.kind === 'isolate')
    expect(isolates).toHaveLength(MAX_POLISH_SPOTS)
    expect(isolates.map((s) => s.sectionIndex)).toEqual([5, 2, 1])
  })

  it('breaks issueScore ties by wrongOrMissedCount + hesitationCount before sectionIndex', () => {
    const shortSong = songFromSpec('A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h | D5:q D5:q C#5:q C#5:q | B4:q B4:q A4:h')
    const shortPlan = buildSongPlan(shortSong)
    expect(shortPlan.stages).toHaveLength(2)

    const shortResults = cleanResultsFor(shortSong)
    // Section 0 (notes 0..6): 3 out-of-tune -> issueScore 3, wrong+hesitation 0
    shortResults[0] = { ...shortResults[0], verdict: 'out-of-tune', cents: 25 }
    shortResults[1] = { ...shortResults[1], verdict: 'out-of-tune', cents: 25 }
    shortResults[2] = { ...shortResults[2], verdict: 'out-of-tune', cents: 25 }
    // Section 1 (notes 7..13): 1 wrong-note -> issueScore 3, wrong+hesitation 1
    shortResults[7] = { ...shortResults[7], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }

    const shortRound = buildPolishRound(shortSong, shortPlan, shortResults, { now: 1000, sourceMode: 'wait' })!
    expect(shortRound.steps.filter((s) => s.kind === 'isolate').map((s) => s.sectionIndex)).toEqual([1, 0])

    // On Twinkle with 4 rough sections, the tie-breaker determines the 3rd selected spot
    const twinkleResults = cleanResultsFor(twinkle)
    // Section 1 & 2: issueScore 6 each
    twinkleResults[7] = { ...twinkleResults[7], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    twinkleResults[8] = { ...twinkleResults[8], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    twinkleResults[14] = { ...twinkleResults[14], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    twinkleResults[15] = { ...twinkleResults[15], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    // Section 0 (earlier): 3 out-of-tune -> issueScore 3, wrong+hesitation 0
    twinkleResults[0] = { ...twinkleResults[0], verdict: 'out-of-tune', cents: 25 }
    twinkleResults[1] = { ...twinkleResults[1], verdict: 'out-of-tune', cents: 25 }
    twinkleResults[2] = { ...twinkleResults[2], verdict: 'out-of-tune', cents: 25 }
    // Section 4 (later): 1 wrong-note -> issueScore 3, wrong+hesitation 1
    twinkleResults[28] = { ...twinkleResults[28], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }

    const twinkleRound = buildPolishRound(twinkle, twinklePlan, twinkleResults, { now: 1000, sourceMode: 'wait' })!
    expect(twinkleRound.sourceRoughCount).toBe(4)
    expect(twinkleRound.steps.filter((s) => s.kind === 'isolate').map((s) => s.sectionIndex)).toEqual([1, 2, 4])
  })

  it('works cleanly on 4-stage songs like Lightly Row', () => {
    const lightly = BUILTIN_SONGS.find((s) => s.id === 'lightly-row')!
    const lightlyPlan = buildSongPlan(lightly)
    expect(lightlyPlan.stages).toHaveLength(4)
    const results = cleanResultsFor(lightly)
    results[0] = { ...results[0], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }

    const round = buildPolishRound(lightly, lightlyPlan, results, { now: 3000, sourceMode: 'wait' })!
    expect(round.steps.map((s) => ({ kind: s.kind, stageIndex: s.stageIndex }))).toEqual([
      { kind: 'isolate', stageIndex: 0 },
      { kind: 'stitch', stageIndex: 1 },
      { kind: 'full-song', stageIndex: 3 },
    ])
  })
})

describe('checkPolishRep', () => {
  it('enforces zero wrong notes/wrongTries and >= 0.85 smoothness on isolate reps', () => {
    expect(POLISH_CLEAN_THRESHOLD).toBe(0.85)

    // 7 notes with 1 recovered wrongTry -> smoothness is 6.5/7 >= 0.85, but isolate rejects wrong-note
    const recovered = Array.from({ length: 7 }, (_, i) => makeNoteResult(i))
    recovered[3] = makeNoteResult(3, { verdict: 'correct', wrongTries: [midi(70)] })
    expect(smoothnessScore(recovered)).toBeGreaterThanOrEqual(POLISH_CLEAN_THRESHOLD)
    expect(checkPolishRep('isolate', recovered)).toEqual({ passed: false, reason: 'wrong-note' })

    // 1 first-try out-of-tune out of 7 -> 6.5/7 >= 0.85 -> passes
    const oneOut = Array.from({ length: 7 }, (_, i) => makeNoteResult(i))
    oneOut[2] = makeNoteResult(2, { verdict: 'out-of-tune', cents: 25 })
    expect(checkPolishRep('isolate', oneOut)).toEqual({ passed: true, reason: 'ok' })

    // 3 first-try out-of-tune out of 7 -> 5.5/7 < 0.85 -> rejected for smoothness
    const threeOut = Array.from({ length: 7 }, (_, i) => makeNoteResult(i))
    threeOut[0] = makeNoteResult(0, { verdict: 'out-of-tune', cents: 25 })
    threeOut[1] = makeNoteResult(1, { verdict: 'out-of-tune', cents: 25 })
    threeOut[2] = makeNoteResult(2, { verdict: 'out-of-tune', cents: 25 })
    expect(checkPolishRep('isolate', threeOut)).toEqual({ passed: false, reason: 'smoothness' })
  })

  it('allows recovered stumbles on stitch reps as long as smoothness >= 0.85', () => {
    // 14 notes with 1 recovered wrongTry -> 13.5/14 >= 0.85 -> passes
    const oneRecovered = Array.from({ length: 14 }, (_, i) => makeNoteResult(i))
    oneRecovered[5] = makeNoteResult(5, { verdict: 'correct', wrongTries: [midi(70)] })
    expect(checkPolishRep('stitch', oneRecovered)).toEqual({ passed: true, reason: 'ok' })

    // 5 stumbles out of 14 -> 11.5/14 < 0.85 -> fails
    const fiveStumbles = Array.from({ length: 14 }, (_, i) => makeNoteResult(i))
    for (let i = 0; i < 5; i += 1) {
      fiveStumbles[i] = makeNoteResult(i, { verdict: 'correct', wrongTries: [midi(70)] })
    }
    expect(checkPolishRep('stitch', fiveStumbles)).toEqual({ passed: false, reason: 'smoothness' })
  })
})

describe('round progression, unlocking, partial reps, and measure lookup', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const twinklePlan = buildSongPlan(twinkle)

  function sampleRound() {
    const results = cleanResultsFor(twinkle)
    // Group 0: sections 0 & 1; Group 2: section 4
    results[2] = { ...results[2], verdict: 'out-of-tune', cents: 25 }
    results[8] = { ...results[8], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    results[30] = { ...results[30], verdict: 'wrong-note', played: midi(70), cents: null, wrongTries: [midi(70)] }
    // Steps: [0: iso sec0, 1: iso sec1, 2: stitch grp0, 3: iso sec4, 4: stitch grp2, 5: full-song]
    return buildPolishRound(twinkle, twinklePlan, results, { now: 100, sourceMode: 'wait' })!
  }

  it('unlocks all isolates initially, locks stitch behind its group isolates, and locks full-song behind all drills', () => {
    const round = sampleRound()
    expect(isPolishStepUnlocked(round, 0)).toBe(true)
    expect(isPolishStepUnlocked(round, 1)).toBe(true)
    expect(isPolishStepUnlocked(round, 2)).toBe(false)
    expect(isPolishStepUnlocked(round, 3)).toBe(true)
    expect(isPolishStepUnlocked(round, 4)).toBe(false)
    expect(isPolishStepUnlocked(round, 5)).toBe(false)
  })

  it('completes an out-of-order isolate step and prefers its newly unlocked stitch step', () => {
    let round = sampleRound()
    expect(remainingPolishDrillSteps(round)).toBe(5)
    expect(polishProgressFraction(round)).toBe(0)

    // Complete step 3 (isolate sec 4, sole member of group 2) out of order
    const r1 = advancePolishRep(round, 3, 200)
    expect(r1.kind).toBe('rep')
    if (r1.kind !== 'rep') throw new Error('expected rep')
    expect(r1.repsDone).toBe(1)
    expect(r1.repsRequired).toBe(3)
    expect(r1.round.currentStepIndex).toBe(3)
    round = r1.round

    const r2 = advancePolishRep(round, 3, 201)
    expect(r2.kind).toBe('rep')
    round = r2.round

    const r3 = advancePolishRep(round, 3, 202)
    expect(r3.kind).toBe('step-done')
    if (r3.kind !== 'step-done') throw new Error('expected step-done')
    expect(r3.completedStepIndex).toBe(3)
    // Newly unlocked stitch step for group 2 is index 4
    expect(r3.nextStepIndex).toBe(4)
    expect(r3.round.currentStepIndex).toBe(4)
    expect(isPolishStepUnlocked(r3.round, 4)).toBe(true)
    expect(isPolishStepUnlocked(r3.round, 2)).toBe(false)
    expect(remainingPolishDrillSteps(r3.round)).toBe(4)
  })

  it('advances through all steps in order and finishes on full-song', () => {
    let round = sampleRound()
    // Finish step 0 (3 reps) -> nextStepIndex should be 1 (first incomplete unlocked, since stitch 2 needs iso 1)
    for (let i = 0; i < 3; i += 1) {
      round = advancePolishRep(round, 0, 300 + i).round
    }
    expect(round.steps[0].completed).toBe(true)
    expect(round.currentStepIndex).toBe(1)
    expect(isPolishStepUnlocked(round, 2)).toBe(false)

    // Finish step 1 (3 reps) -> unlocks stitch 2
    for (let i = 0; i < 3; i += 1) {
      round = advancePolishRep(round, 1, 310 + i).round
    }
    expect(round.currentStepIndex).toBe(2)
    expect(isPolishStepUnlocked(round, 2)).toBe(true)

    // Finish stitch 2 (2 reps), iso 3 (3 reps), stitch 4 (2 reps)
    for (let i = 0; i < 2; i += 1) round = advancePolishRep(round, 2, 320 + i).round
    for (let i = 0; i < 3; i += 1) round = advancePolishRep(round, 3, 330 + i).round
    for (let i = 0; i < 2; i += 1) round = advancePolishRep(round, 4, 340 + i).round

    expect(remainingPolishDrillSteps(round)).toBe(0)
    expect(isPolishStepUnlocked(round, 5)).toBe(true)
    expect(round.currentStepIndex).toBe(5)

    const done = advancePolishRep(round, 5, 350)
    expect(done.kind).toBe('round-done')
    expect(done.round.completed).toBe(true)
    expect(polishProgressFraction(done.round)).toBe(1)
  })

  it('replaying an already-completed isolate or stitch step preserves completion and currentStepIndex', () => {
    let round = sampleRound()
    // Complete step 0 (3 reps) -> currentStepIndex moves to 1
    for (let i = 0; i < 3; i += 1) {
      round = advancePolishRep(round, 0, 400 + i).round
    }
    // Complete step 1 (3 reps) -> unlocks stitch step 2, currentStepIndex moves to 2
    for (let i = 0; i < 3; i += 1) {
      round = advancePolishRep(round, 1, 410 + i).round
    }
    expect(round.currentStepIndex).toBe(2)

    // Replay already-completed isolate step 0
    const replayIso = advancePolishRep(round, 0, 500)
    expect(replayIso).toEqual({
      kind: 'step-done',
      round: { ...round, updatedAt: 500 },
      completedStepIndex: 0,
      nextStepIndex: 2,
    })
    expect(replayIso.round.steps[0].completed).toBe(true)
    expect(replayIso.round.currentStepIndex).toBe(2)
    expect(isPolishStepUnlocked(replayIso.round, 2)).toBe(true)

    // Complete stitch step 2 -> currentStepIndex moves to 3
    for (let i = 0; i < 2; i += 1) {
      round = advancePolishRep(round, 2, 510 + i).round
    }
    expect(round.currentStepIndex).toBe(3)

    // Replay already-completed stitch step 2
    const replayStitch = advancePolishRep(round, 2, 600)
    expect(replayStitch).toEqual({
      kind: 'step-done',
      round: { ...round, updatedAt: 600 },
      completedStepIndex: 2,
      nextStepIndex: 3,
    })
    expect(replayStitch.round.steps[2].completed).toBe(true)
    expect(replayStitch.round.currentStepIndex).toBe(3)
  })

  it('savePolishPartialReps clamps to 0..repsRequired-1 and never uncompletes finished steps', () => {
    let round = sampleRound()
    const saved = savePolishPartialReps(round, 0, 5, 700)
    expect(saved.steps[0].repsDone).toBe(2)
    expect(saved.steps[0].completed).toBe(false)
    expect(saved.currentStepIndex).toBe(0)

    const jumped = savePolishPartialReps(round, 3, 1, 702)
    expect(jumped.steps[3].repsDone).toBe(1)
    expect(jumped.currentStepIndex).toBe(3)

    const savedNeg = savePolishPartialReps(saved, 0, -2, 701)
    expect(savedNeg.steps[0].repsDone).toBe(0)

    // Complete step 0, then attempt savePolishPartialReps on it
    for (let i = 0; i < 3; i += 1) round = advancePolishRep(round, 0, 710 + i).round
    const afterDone = savePolishPartialReps(round, 0, 1, 720)
    expect(afterDone.steps[0].completed).toBe(true)
    expect(afterDone.steps[0].repsDone).toBe(3)
  })

  it('findPolishStepForMeasure maps 0-based measures to matching isolate steps or null', () => {
    const round = sampleRound()
    // Section 0 spans measures 0..1 -> step index 0
    expect(findPolishStepForMeasure(round, twinklePlan, 0)).toBe(0)
    expect(findPolishStepForMeasure(round, twinklePlan, 1)).toBe(0)
    // Section 1 spans measures 2..3 -> step index 1
    expect(findPolishStepForMeasure(round, twinklePlan, 2)).toBe(1)
    // Section 2 spans measures 4..5 (not in round) -> null
    expect(findPolishStepForMeasure(round, twinklePlan, 4)).toBeNull()
    // Section 4 spans measures 8..9 -> step index 3
    expect(findPolishStepForMeasure(round, twinklePlan, 8)).toBe(3)
  })

  it('polishStepLabel returns clear labels for isolate, stitch, and full-song steps', () => {
    const round = sampleRound()
    expect(polishStepLabel(round.steps[0], twinklePlan)).toBe('Part 1')
    expect(polishStepLabel(round.steps[2], twinklePlan)).toContain('Part 1')
    expect(polishStepLabel(round.steps[5], twinklePlan)).toBe('Full song')
  })
})
