import { afterEach, describe, expect, it } from 'vitest'
import {
  analyzeSongHistory,
  buildMasteryPlan,
  MASTERY_COACH_NOTE_MAX_LEN,
  type MasteryPlan,
  type ParentFocus,
} from '../music/masteryAnalysis'
import { midi } from '../music/pitch'
import type { NoteResult } from '../music/results'
import { buildSongPlan } from '../music/sections'
import { playableNotes, type SongId } from '../music/song'
import { buildPolishRound, type PolishRound } from '../music/songAnalysis'
import { BUILTIN_SONGS } from '../songs/library'
import { exportBackup, importBackup } from './backup'
import { ViolinDb } from './db'
import {
  advanceSongProgress,
  applyParentFocus,
  clearParentFocus,
  dismissPolishRound,
  initialSongProgress,
  loadSongProgress,
  normalizeSongProgress,
  overallProgressFraction,
  resetSongProgress,
  saveSongProgress,
  sectionStatus,
  stageStatus,
} from './songProgress'

const opened: ViolinDb[] = []

function freshDb(): ViolinDb {
  const database = new ViolinDb(`progress-test-${Math.random().toString(36).slice(2)}`)
  opened.push(database)
  return database
}

afterEach(() => {
  for (const database of opened) database.close()
  opened.length = 0
})

describe('songProgress', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const plan = buildSongPlan(twinkle)

  it('progresses rep by rep, section by section, and stage by stage until full song completion', () => {
    let progress = initialSongProgress(twinkle.id, plan, 1)
    expect(overallProgressFraction(progress, plan)).toBe(0)
    expect(sectionStatus(progress, 0, 0)).toBe('current')
    expect(sectionStatus(progress, 0, 1)).toBe('locked')
    expect(stageStatus(progress, 1)).toBe('locked')

    // Complete Stage 0 (6 short sections, 3 reps each)
    for (let sec = 0; sec < 6; sec += 1) {
      const r1 = advanceSongProgress(progress, plan, 0, sec, 10)
      expect(r1.kind).toBe('rep')
      progress = r1.progress
      expect(progress.repsDone).toBe(1)

      const r2 = advanceSongProgress(progress, plan, 0, sec, 20)
      expect(r2.kind).toBe('rep')
      progress = r2.progress
      expect(progress.repsDone).toBe(2)

      const r3 = advanceSongProgress(progress, plan, 0, sec, 30)
      progress = r3.progress
      if (sec < 5) {
        expect(r3.kind).toBe('section-done')
        expect(progress.stageIndex).toBe(0)
        expect(progress.sectionIndex).toBe(sec + 1)
        expect(progress.repsDone).toBe(0)
      } else {
        expect(r3.kind).toBe('stage-done')
        expect(progress.stageIndex).toBe(1)
        expect(progress.sectionIndex).toBe(0)
        expect(progress.repsDone).toBe(0)
      }
    }

    expect(stageStatus(progress, 0)).toBe('done')
    expect(stageStatus(progress, 1)).toBe('current')
    expect(stageStatus(progress, 2)).toBe('locked')

    // Revisiting an already-completed short section does not rewind frontier progress
    const revisit = advanceSongProgress(progress, plan, 0, 0, 40)
    expect(revisit.kind).toBe('section-done')
    expect(revisit.progress.stageIndex).toBe(1)
    expect(revisit.progress.sectionIndex).toBe(0)

    // Complete Stage 1 (3 longer sections, 3 reps each)
    for (let sec = 0; sec < 3; sec += 1) {
      for (let rep = 0; rep < 3; rep += 1) {
        progress = advanceSongProgress(progress, plan, 1, sec, 100 + sec * 10 + rep).progress
      }
    }
    expect(progress.stageIndex).toBe(2)
    expect(progress.sectionIndex).toBe(0)
    expect(progress.completed).toBe(false)

    // Complete Stage 2 (Full song, 1 rep)
    const finish = advanceSongProgress(progress, plan, 2, 0, 200)
    expect(finish.kind).toBe('song-done')
    expect(finish.progress.completed).toBe(true)
    expect(overallProgressFraction(finish.progress, plan)).toBe(1)
    expect(sectionStatus(finish.progress, 0, 0)).toBe('done')
    expect(sectionStatus(finish.progress, 2, 0)).toBe('done')
  })

  it('persists, resets, and survives backup export/import cleanly', async () => {
    const database = freshDb()
    const started = advanceSongProgress(initialSongProgress(twinkle.id, plan, 1), plan, 0, 0, 10).progress
    await saveSongProgress(started, database)

    const loaded = await loadSongProgress(twinkle.id, plan, database)
    expect(loaded).toMatchObject({ songId: twinkle.id, stageIndex: 0, sectionIndex: 0, repsDone: 1 })

    // Backup round-trip includes songProgress
    const json = await exportBackup(database)
    const restored = freshDb()
    await importBackup(json, restored)
    expect(await loadSongProgress(twinkle.id, plan, restored)).toMatchObject({
      songId: twinkle.id,
      repsDone: 1,
    })

    // Resetting puts progress back at Stage 0 Section 0
    const cleared = await resetSongProgress(twinkle.id, plan, 50, database)
    expect(cleared).toMatchObject({ stageIndex: 0, sectionIndex: 0, repsDone: 0, completed: false })
  })

  it('resets stale progress safely when a song structure changes', () => {
    const stale = {
      songId: 'custom' as SongId,
      structureKey: 'old-key',
      stageIndex: 3,
      sectionIndex: 4,
      repsDone: 2,
      completed: true,
      updatedAt: 1,
    }
    const normalized = normalizeSongProgress(stale, 'custom' as SongId, plan)
    expect(normalized).toMatchObject({
      songId: 'custom',
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
    })
  })

  function makeRoughPolishRound(): PolishRound {
    const notes = playableNotes(twinkle)
    const results: NoteResult[] = notes.map((n, i) =>
      i === 0
        ? {
            index: n.index,
            expected: n.midi,
            played: midi(n.midi + 1),
            cents: null,
            verdict: 'wrong-note',
            wrongTries: [midi(n.midi + 1)],
          }
        : {
            index: n.index,
            expected: n.midi,
            played: n.midi,
            cents: 0,
            verdict: 'correct',
            wrongTries: [],
          },
    )
    const round = buildPolishRound(twinkle, plan, results, {
      now: 123,
      sourceMode: 'wait',
    })
    expect(round).not.toBeNull()
    return round!
  }

  it('persists, normalizes, and dismisses polishRound without affecting ladder progress', async () => {
    const database = freshDb()
    const polishRound = makeRoughPolishRound()
    const progress = {
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      updatedAt: 50,
      polishRound,
    }
    await saveSongProgress(progress, database)

    const loaded = await loadSongProgress(twinkle.id, plan, database)
    expect(loaded).toMatchObject({
      songId: twinkle.id,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      polishRound,
    })

    const dismissed = dismissPolishRound(loaded, 99)
    expect(dismissed.polishRound).toBeUndefined()
    expect('polishRound' in dismissed).toBe(false)
    expect(dismissed).toMatchObject({
      songId: twinkle.id,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      updatedAt: 99,
    })

    const reset = await resetSongProgress(twinkle.id, plan, 200, database)
    expect(reset.polishRound).toBeUndefined()
    expect(reset).toMatchObject({
      stageIndex: 0,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
      updatedAt: 200,
    })
  })

  it('drops malformed or out-of-bounds polishRound and clamps repsDone/currentStepIndex on normalize', () => {
    const baseRound = makeRoughPolishRound()
    const baseProgress = {
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 1,
      repsDone: 2,
      completed: false,
      updatedAt: 50,
    }

    // Out-of-bounds stageIndex in a step -> drops polishRound while preserving ladder progress
    const badStage = normalizeSongProgress(
      {
        ...baseProgress,
        polishRound: {
          ...baseRound,
          steps: [{ ...baseRound.steps[0], stageIndex: 99 }, ...baseRound.steps.slice(1)],
        },
      },
      twinkle.id,
      plan,
    )
    expect(badStage.polishRound).toBeUndefined()
    expect(badStage).toMatchObject({ stageIndex: 1, sectionIndex: 1, repsDone: 2, completed: false })

    // Out-of-bounds sectionIndex in a step -> drops polishRound while preserving ladder progress
    const badSection = normalizeSongProgress(
      {
        ...baseProgress,
        polishRound: {
          ...baseRound,
          steps: [{ ...baseRound.steps[0], sectionIndex: 99 }, ...baseRound.steps.slice(1)],
        },
      },
      twinkle.id,
      plan,
    )
    expect(badSection.polishRound).toBeUndefined()
    expect(badSection).toMatchObject({ stageIndex: 1, sectionIndex: 1, repsDone: 2, completed: false })

    // Malformed step kind / empty steps / invalid sourceMode -> drops polishRound
    const emptySteps = normalizeSongProgress(
      { ...baseProgress, polishRound: { ...baseRound, steps: [] } },
      twinkle.id,
      plan,
    )
    expect(emptySteps.polishRound).toBeUndefined()

    const badMode = normalizeSongProgress(
      { ...baseProgress, polishRound: { ...baseRound, sourceMode: 'loop' as unknown as 'wait' } },
      twinkle.id,
      plan,
    )
    expect(badMode.polishRound).toBeUndefined()

    const badKind = normalizeSongProgress(
      {
        ...baseProgress,
        polishRound: {
          ...baseRound,
          steps: [{ ...baseRound.steps[0], kind: 'bogus' as unknown as 'isolate' }, ...baseRound.steps.slice(1)],
        },
      },
      twinkle.id,
      plan,
    )
    expect(badKind.polishRound).toBeUndefined()

    // repsDone > repsRequired and currentStepIndex >= steps.length -> clamped safely
    const clamped = normalizeSongProgress(
      {
        ...baseProgress,
        polishRound: {
          ...baseRound,
          currentStepIndex: baseRound.steps.length + 5,
          steps: baseRound.steps.map((s, idx) =>
            idx === 0 ? { ...s, repsDone: s.repsRequired + 4 } : { ...s, repsDone: -2 },
          ),
        },
      },
      twinkle.id,
      plan,
    )
    expect(clamped.polishRound).toBeDefined()
    expect(clamped.polishRound!.currentStepIndex).toBe(baseRound.steps.length - 1)
    expect(clamped.polishRound!.steps[0].repsDone).toBe(baseRound.steps[0].repsRequired)
    expect(clamped.polishRound!.steps[1].repsDone).toBe(0)

    // Changed structureKey -> resets both ladder progress and polishRound
    const changedSong = normalizeSongProgress(
      {
        ...baseProgress,
        structureKey: 'different-structure',
        polishRound: baseRound,
      },
      twinkle.id,
      plan,
    )
    expect(changedSong.polishRound).toBeUndefined()
    expect(changedSong).toMatchObject({
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
    })
  })

  function makeMasteryPlan(): MasteryPlan {
    const notes = playableNotes(twinkle)
    const runResults: NoteResult[] = notes.map((n, i) =>
      i < 4
        ? {
            index: n.index,
            expected: n.midi,
            played: midi(n.midi + 1),
            cents: null,
            verdict: 'wrong-note',
            wrongTries: [midi(n.midi + 1)],
          }
        : {
            index: n.index,
            expected: n.midi,
            played: n.midi,
            cents: 0,
            verdict: 'correct',
            wrongTries: [],
          },
    )
    const analysis = analyzeSongHistory(twinkle, plan, [
      { startedAt: 100, mode: 'wait', results: runResults, accuracy: 0.8 },
      { startedAt: 200, mode: 'play-through', results: runResults, accuracy: 0.8 },
    ])
    const masteryPlan = buildMasteryPlan(twinkle, plan, analysis, {
      now: 300,
      sourceMode: 'play-through',
    })
    expect(masteryPlan).not.toBeNull()
    return masteryPlan!
  }

  it('persists and loads masteryPlan alongside polishRound, and resetSongProgress clears both', async () => {
    const database = freshDb()
    const polishRound = makeRoughPolishRound()
    const masteryPlan = makeMasteryPlan()
    const progress = {
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      updatedAt: 50,
      polishRound,
      masteryPlan,
    }
    await saveSongProgress(progress, database)

    const loaded = await loadSongProgress(twinkle.id, plan, database)
    expect(loaded).toMatchObject({
      songId: twinkle.id,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      polishRound,
      masteryPlan,
    })

    const reset = await resetSongProgress(twinkle.id, plan, 400, database)
    expect(reset.polishRound).toBeUndefined()
    expect(reset.masteryPlan).toBeUndefined()
    expect('polishRound' in reset).toBe(false)
    expect('masteryPlan' in reset).toBe(false)
    expect(reset).toMatchObject({
      stageIndex: 0,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
      updatedAt: 400,
    })
  })

  it('drops malformed or out-of-bounds masteryPlan and clamps repsDone/currentStepIndex on normalize', () => {
    const baseMastery = makeMasteryPlan()
    const basePolish = makeRoughPolishRound()
    const baseProgress = {
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 1,
      repsDone: 2,
      completed: false,
      updatedAt: 50,
      polishRound: basePolish,
    }

    // Out-of-bounds stageIndex in a step -> drops masteryPlan while preserving ladder progress and polishRound
    const badStage = normalizeSongProgress(
      {
        ...baseProgress,
        masteryPlan: {
          ...baseMastery,
          steps: [{ ...baseMastery.steps[0], stageIndex: 99 }, ...baseMastery.steps.slice(1)],
        },
      },
      twinkle.id,
      plan,
    )
    expect(badStage.masteryPlan).toBeUndefined()
    expect('masteryPlan' in badStage).toBe(false)
    expect(badStage.polishRound).toEqual(basePolish)
    expect(badStage).toMatchObject({ stageIndex: 1, sectionIndex: 1, repsDone: 2, completed: false })

    // Out-of-bounds sectionIndex in a step -> drops masteryPlan while preserving ladder progress
    const badSection = normalizeSongProgress(
      {
        ...baseProgress,
        masteryPlan: {
          ...baseMastery,
          steps: [{ ...baseMastery.steps[0], sectionIndex: 99 }, ...baseMastery.steps.slice(1)],
        },
      },
      twinkle.id,
      plan,
    )
    expect(badSection.masteryPlan).toBeUndefined()
    expect(badSection).toMatchObject({ stageIndex: 1, sectionIndex: 1, repsDone: 2, completed: false })

    // Invalid step kind / diagnosis / empty steps / invalid sourceMode / bad repsRequired -> drops masteryPlan
    const badKind = normalizeSongProgress(
      {
        ...baseProgress,
        masteryPlan: {
          ...baseMastery,
          steps: [{ ...baseMastery.steps[0], kind: 'bogus' as unknown as 'isolate' }, ...baseMastery.steps.slice(1)],
        },
      },
      twinkle.id,
      plan,
    )
    expect(badKind.masteryPlan).toBeUndefined()

    const badDiagnosis = normalizeSongProgress(
      {
        ...baseProgress,
        masteryPlan: {
          ...baseMastery,
          steps: [
            { ...baseMastery.steps[0], diagnosis: 'bogus' as unknown as 'wrong-notes' },
            ...baseMastery.steps.slice(1),
          ],
        },
      },
      twinkle.id,
      plan,
    )
    expect(badDiagnosis.masteryPlan).toBeUndefined()

    const emptySteps = normalizeSongProgress(
      { ...baseProgress, masteryPlan: { ...baseMastery, steps: [] } },
      twinkle.id,
      plan,
    )
    expect(emptySteps.masteryPlan).toBeUndefined()

    const badMode = normalizeSongProgress(
      { ...baseProgress, masteryPlan: { ...baseMastery, sourceMode: 'loop' as unknown as 'wait' } },
      twinkle.id,
      plan,
    )
    expect(badMode.masteryPlan).toBeUndefined()

    const badRepsReq = normalizeSongProgress(
      {
        ...baseProgress,
        masteryPlan: {
          ...baseMastery,
          steps: [{ ...baseMastery.steps[0], repsRequired: 0 }, ...baseMastery.steps.slice(1)],
        },
      },
      twinkle.id,
      plan,
    )
    expect(badRepsReq.masteryPlan).toBeUndefined()

    const nonFiniteStepIdx = normalizeSongProgress(
      {
        ...baseProgress,
        masteryPlan: { ...baseMastery, currentStepIndex: Number.NaN },
      },
      twinkle.id,
      plan,
    )
    expect(nonFiniteStepIdx.masteryPlan).toBeUndefined()

    // repsDone > repsRequired, negative repsDone, and currentStepIndex out of range -> clamped safely
    const clamped = normalizeSongProgress(
      {
        ...baseProgress,
        masteryPlan: {
          ...baseMastery,
          currentStepIndex: baseMastery.steps.length + 5,
          steps: baseMastery.steps.map((s, idx) =>
            idx === 0 ? { ...s, repsDone: s.repsRequired + 4 } : { ...s, repsDone: -2 },
          ),
        },
      },
      twinkle.id,
      plan,
    )
    expect(clamped.masteryPlan).toBeDefined()
    expect(clamped.masteryPlan!.currentStepIndex).toBe(baseMastery.steps.length - 1)
    expect(clamped.masteryPlan!.steps[0].repsDone).toBe(baseMastery.steps[0].repsRequired)
    expect(clamped.masteryPlan!.steps[1].repsDone).toBe(0)

    // Changed structureKey -> resets ladder progress and drops masteryPlan
    const changedSong = normalizeSongProgress(
      {
        ...baseProgress,
        structureKey: 'different-structure',
        masteryPlan: baseMastery,
      },
      twinkle.id,
      plan,
    )
    expect(changedSong.masteryPlan).toBeUndefined()
    expect(changedSong).toMatchObject({
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
    })

    // Single-stage plan -> drops masteryPlan
    const singleStagePlan = { ...plan, stages: [plan.stages[0]] }
    const singleStage = normalizeSongProgress(
      {
        ...baseProgress,
        stageIndex: 0,
        masteryPlan: baseMastery,
      },
      twinkle.id,
      singleStagePlan,
    )
    expect(singleStage.masteryPlan).toBeUndefined()
  })

  it('applies and clears parentFocus while preserving ladder progress and polishRound, and resetSongProgress clears it', async () => {
    const database = freshDb()
    const polishRound = makeRoughPolishRound()
    const baseMastery = makeMasteryPlan()
    const start = {
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      updatedAt: 50,
      polishRound,
    }
    const parentFocus: ParentFocus = {
      pinnedSections: [
        { sectionIndex: 1, strategy: 'wrong-notes' },
        { sectionIndex: 3, strategy: 'intonation' },
      ],
      coachNote: 'Count steady beats in Part 2',
      updatedAt: 120,
    }

    const applied = applyParentFocus(start, parentFocus, baseMastery, 120)
    expect(applied).toMatchObject({
      songId: twinkle.id,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      polishRound,
      parentFocus,
      masteryPlan: baseMastery,
      updatedAt: 120,
    })

    await saveSongProgress(applied, database)
    const loaded = await loadSongProgress(twinkle.id, plan, database)
    expect(loaded).toMatchObject({
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      polishRound,
      parentFocus,
      masteryPlan: baseMastery,
    })

    const clearedWithPlan = clearParentFocus(loaded, baseMastery, 200)
    expect(clearedWithPlan.parentFocus).toBeUndefined()
    expect('parentFocus' in clearedWithPlan).toBe(false)
    expect(clearedWithPlan.masteryPlan).toEqual(baseMastery)
    expect(clearedWithPlan).toMatchObject({
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      polishRound,
      updatedAt: 200,
    })

    const clearedAll = clearParentFocus(loaded, undefined, 210)
    expect(clearedAll.parentFocus).toBeUndefined()
    expect(clearedAll.masteryPlan).toBeUndefined()
    expect('parentFocus' in clearedAll).toBe(false)
    expect('masteryPlan' in clearedAll).toBe(false)
    expect(clearedAll).toMatchObject({
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      polishRound,
      updatedAt: 210,
    })

    const reset = await resetSongProgress(twinkle.id, plan, 300, database)
    expect(reset.parentFocus).toBeUndefined()
    expect('parentFocus' in reset).toBe(false)
    expect(reset).toMatchObject({
      stageIndex: 0,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
      updatedAt: 300,
    })
  })

  it('normalizes parentFocus by dropping malformed values, filtering/capping pins, trimming coachNote, and resetting on structureKey mismatch', () => {
    const baseProgress = {
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 1,
      repsDone: 2,
      completed: false,
      updatedAt: 50,
    }

    // Filters out-of-range, negative, non-integer, invalid-strategy, and duplicate pins, caps at 3, trims & slices coachNote
    const longNote = `   ${'a'.repeat(MASTERY_COACH_NOTE_MAX_LEN + 25)}   `
    const normalized = normalizeSongProgress(
      {
        ...baseProgress,
        parentFocus: {
          pinnedSections: [
            { sectionIndex: -1, strategy: 'auto' },
            { sectionIndex: 99, strategy: 'auto' },
            { sectionIndex: 1.5, strategy: 'auto' },
            { sectionIndex: 2, strategy: 'bogus' as unknown as 'auto' },
            { sectionIndex: 1, strategy: 'wrong-notes' },
            { sectionIndex: 1, strategy: 'intonation' }, // duplicate sectionIndex -> ignored
            { sectionIndex: 0, strategy: 'transition' },
            { sectionIndex: 3, strategy: 'reinforce' },
            { sectionIndex: 4, strategy: 'auto' }, // 4th distinct valid pin -> capped at 3
          ],
          coachNote: longNote,
          updatedAt: 77,
        },
      },
      twinkle.id,
      plan,
    )
    expect(normalized.parentFocus).toEqual({
      pinnedSections: [
        { sectionIndex: 1, strategy: 'wrong-notes' },
        { sectionIndex: 0, strategy: 'transition' },
        { sectionIndex: 3, strategy: 'reinforce' },
      ],
      coachNote: 'a'.repeat(MASTERY_COACH_NOTE_MAX_LEN),
      updatedAt: 77,
    })

    // Whitespace-only coachNote is dropped; if pins remain, parentFocus is kept without coachNote
    const whitespaceNoteWithPin = normalizeSongProgress(
      {
        ...baseProgress,
        parentFocus: {
          pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }],
          coachNote: '   \t\n  ',
          updatedAt: 88,
        },
      },
      twinkle.id,
      plan,
    )
    expect(whitespaceNoteWithPin.parentFocus).toEqual({
      pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }],
      updatedAt: 88,
    })
    expect('coachNote' in whitespaceNoteWithPin.parentFocus!).toBe(false)

    // Empty pins + whitespace-only coachNote -> omits parentFocus completely
    const emptyFocus = normalizeSongProgress(
      {
        ...baseProgress,
        parentFocus: {
          pinnedSections: [{ sectionIndex: 99, strategy: 'auto' }],
          coachNote: '   ',
          updatedAt: 88,
        },
      },
      twinkle.id,
      plan,
    )
    expect(emptyFocus.parentFocus).toBeUndefined()
    expect('parentFocus' in emptyFocus).toBe(false)

    // Malformed parentFocus (non-object, non-array pinnedSections, non-finite updatedAt, non-string coachNote) -> dropped
    for (const bad of [
      'not-an-object',
      { pinnedSections: 'not-an-array', updatedAt: 1 },
      { pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }], updatedAt: Number.NaN },
      { pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }], coachNote: 42, updatedAt: 1 },
    ]) {
      const res = normalizeSongProgress(
        {
          ...baseProgress,
          parentFocus: bad as unknown as ParentFocus,
        },
        twinkle.id,
        plan,
      )
      expect(res.parentFocus).toBeUndefined()
      expect('parentFocus' in res).toBe(false)
      expect(res).toMatchObject({ stageIndex: 1, sectionIndex: 1, repsDone: 2, completed: false })
    }

    // 1-stage song -> omits parentFocus
    const singleStagePlan = { ...plan, stages: [plan.stages[0]] }
    const singleStage = normalizeSongProgress(
      {
        ...baseProgress,
        stageIndex: 0,
        parentFocus: {
          pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }],
          coachNote: 'Keep steady bow',
          updatedAt: 90,
        },
      },
      twinkle.id,
      singleStagePlan,
    )
    expect(singleStage.parentFocus).toBeUndefined()
    expect('parentFocus' in singleStage).toBe(false)

    // Changed structureKey -> resets ladder progress and omits parentFocus
    const changedSong = normalizeSongProgress(
      {
        ...baseProgress,
        structureKey: 'different-structure',
        parentFocus: {
          pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }],
          coachNote: 'Keep steady bow',
          updatedAt: 90,
        },
      },
      twinkle.id,
      plan,
    )
    expect(changedSong.parentFocus).toBeUndefined()
    expect('parentFocus' in changedSong).toBe(false)
    expect(changedSong).toMatchObject({
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
    })
  })
})
