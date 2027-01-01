import { describe, expect, it } from 'vitest'
import { midi } from '../../music/pitch'
import type { NoteResult } from '../../music/results'
import { buildSongPlan } from '../../music/sections'
import { playableNotes } from '../../music/song'
import { buildPolishRound, type PolishRound } from '../../music/songAnalysis'
import { BUILTIN_SONGS } from '../../songs/library'
import {
  activePolishStep,
  activeSection,
  activeStage,
  attemptFrom,
  cleanRepScore,
  initPractice,
  isCleanRep,
  MIN_JUDGED_NOTES,
  practiceNotes,
  practiceReducer,
  repMilestoneText,
} from './practiceState'

function noteResult(overrides: Partial<NoteResult> = {}): NoteResult {
  return {
    index: 0,
    expected: midi(69),
    played: midi(69),
    cents: 0,
    verdict: 'correct',
    wrongTries: [],
    ...overrides,
  }
}

describe('practiceState', () => {
  it('scores clean reps fairly so minor hiccups pass while heavy stumbling asks for another try', () => {
    const clean = [noteResult(), noteResult(), noteResult(), noteResult()]
    expect(cleanRepScore(clean)).toBe(1)
    expect(isCleanRep(clean)).toBe(true)

    // 1 fixed wrong note + 1 out-of-tune out of 4 notes => (2 + 0.5 + 0.5) / 4 = 0.75 => passes
    const minor = [
      noteResult(),
      noteResult(),
      noteResult({ wrongTries: [midi(71)] }),
      noteResult({ verdict: 'out-of-tune', cents: 35 }),
    ]
    expect(cleanRepScore(minor)).toBeCloseTo(0.75)
    expect(isCleanRep(minor)).toBe(true)

    // 3 of 4 notes stumbled => (1 + 1.5) / 4 = 0.625 => asks to replay smoothly
    const shaky = [
      noteResult(),
      noteResult({ wrongTries: [midi(71)] }),
      noteResult({ wrongTries: [midi(71)] }),
      noteResult({ wrongTries: [midi(71)] }),
    ]
    expect(cleanRepScore(shaky)).toBeCloseTo(0.625)
    expect(isCleanRep(shaky)).toBe(false)
  })

  it('slices follower notes to the selected stage section and records partial measures vs whole-song attempts', () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const allNotes = playableNotes(twinkle)
    const plan = buildSongPlan(twinkle)

    // Stage 0, Section 0 = notes 0..6 (measures 0..1)
    let state = initPractice(allNotes, plan, { mode: 'guided', stageIndex: 0, sectionIndex: 0 }, 25)
    expect(state.follower.notes).toHaveLength(7)
    expect(state.follower.mode).toBe('loop')

    for (const n of state.follower.notes) {
      state = practiceReducer(state, {
        type: 'note-start',
        note: { midi: n.midi, cents: 0, startTime: 0, endTime: 0.2, hz: 440 },
      })
    }
    expect(state.follower.status).toBe('finished')
    const partial = attemptFrom(state, twinkle.id, 0, 5000)
    expect(partial?.attempt.measures).toEqual([0, 1])
    expect(partial?.attempt.mode).toBe('loop')

    // Final stage (Full song) = all 42 notes, measures undefined when completed
    let full = initPractice(allNotes, plan, { mode: 'guided', stageIndex: 2, sectionIndex: 0 }, 25)
    expect(full.follower.notes).toHaveLength(42)
    expect(full.follower.mode).toBe('wait')
    for (const n of full.follower.notes) {
      full = practiceReducer(full, {
        type: 'note-start',
        note: { midi: n.midi, cents: 0, startTime: 0, endTime: 0.2, hz: 440 },
      })
    }
    const whole = attemptFrom(full, twinkle.id, 0, 20000)
    expect(whole?.attempt.measures).toBeUndefined()
    expect(whole?.attempt.mode).toBe('wait')
  })

  it('formats encouraging rep milestone copy', () => {
    expect(repMilestoneText(1, 3)).toBe('Nice! 1 of 3 — play it again!')
    expect(repMilestoneText(2, 3)).toBe('Awesome! 2 of 3 — one more time!')
  })

  function makeTwinklePolishRound(sourceMode: 'wait' | 'play-through'): PolishRound {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const allNotes = playableNotes(twinkle)
    const plan = buildSongPlan(twinkle)
    // Put a wrong note in Stage 0 section 1 so we get isolate -> stitch -> full-song
    const sec1 = plan.stages[0].sections[1]
    const results = allNotes.map((n, i) =>
      noteResult({
        index: n.index,
        expected: n.midi,
        played: i === sec1.startIndex ? midi(n.midi + 1) : n.midi,
        verdict: i === sec1.startIndex ? 'wrong-note' : 'correct',
      }),
    )
    const round = buildPolishRound(twinkle, plan, results, { now: 1000, sourceMode })
    if (!round) throw new Error('Expected a PolishRound for twinkle')
    return round
  }

  it('slices polish isolate step to the Stage 0 section, uses loop mode, and records measures', () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const allNotes = playableNotes(twinkle)
    const plan = buildSongPlan(twinkle)
    const round = makeTwinklePolishRound('wait')
    const isolateIndex = round.steps.findIndex((s) => s.kind === 'isolate')
    expect(isolateIndex).toBeGreaterThanOrEqual(0)
    const isolateStep = round.steps[isolateIndex]
    const shortSection = plan.stages[0].sections[isolateStep.sectionIndex]

    let state = initPractice(allNotes, plan, { mode: 'polish', stepIndex: isolateIndex }, 25, round)
    expect(state.follower.mode).toBe('loop')
    expect(state.follower.notes).toEqual(allNotes.slice(shortSection.startIndex, shortSection.endIndex + 1))

    for (const n of state.follower.notes) {
      state = practiceReducer(state, {
        type: 'note-start',
        note: { midi: n.midi, cents: 0, startTime: 0, endTime: 0.2, hz: 440 },
      })
    }
    expect(state.follower.status).toBe('finished')
    const recorded = attemptFrom(state, twinkle.id, 0, 4000)
    expect(recorded?.attempt.mode).toBe('loop')
    expect(recorded?.attempt.measures).toEqual(shortSection.measureRange)
  })

  it('slices polish stitch step to the Stage 1 phrase section, uses loop mode, and records measures', () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const allNotes = playableNotes(twinkle)
    const plan = buildSongPlan(twinkle)
    const round = makeTwinklePolishRound('wait')
    const stitchIndex = round.steps.findIndex((s) => s.kind === 'stitch')
    expect(stitchIndex).toBeGreaterThanOrEqual(0)
    const stitchStep = round.steps[stitchIndex]
    const phraseSection = plan.stages[1].sections[stitchStep.sectionIndex]

    let state = initPractice(allNotes, plan, { mode: 'polish', stepIndex: stitchIndex }, 25, round)
    expect(state.follower.mode).toBe('loop')
    expect(state.follower.notes).toEqual(allNotes.slice(phraseSection.startIndex, phraseSection.endIndex + 1))

    for (const n of state.follower.notes) {
      state = practiceReducer(state, {
        type: 'note-start',
        note: { midi: n.midi, cents: 0, startTime: 0, endTime: 0.2, hz: 440 },
      })
    }
    expect(state.follower.status).toBe('finished')
    const recorded = attemptFrom(state, twinkle.id, 0, 7000)
    expect(recorded?.attempt.mode).toBe('loop')
    expect(recorded?.attempt.measures).toEqual(phraseSection.measureRange)
  })

  it('runs polish full-song step in sourceMode, omits measures when completed, and records partial measures when stopped early', () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const allNotes = playableNotes(twinkle)
    const plan = buildSongPlan(twinkle)

    for (const sourceMode of ['wait', 'play-through'] as const) {
      const round = makeTwinklePolishRound(sourceMode)
      const fullIndex = round.steps.findIndex((s) => s.kind === 'full-song')
      expect(fullIndex).toBeGreaterThanOrEqual(0)

      let state = initPractice(allNotes, plan, { mode: 'polish', stepIndex: fullIndex }, 25, round)
      expect(state.follower.mode).toBe(sourceMode)
      expect(state.follower.notes).toHaveLength(allNotes.length)

      // Play MIN_JUDGED_NOTES + 1 notes and stop early -> partial [from, to] measures
      const earlyCount = MIN_JUDGED_NOTES + 1
      for (const n of state.follower.notes.slice(0, earlyCount)) {
        state = practiceReducer(state, {
          type: 'note-start',
          note: { midi: n.midi, cents: 0, startTime: 0, endTime: 0.2, hz: 440 },
        })
      }
      expect(state.follower.status).toBe('playing')
      const partial = attemptFrom(state, twinkle.id, 0, 3000)
      expect(partial?.attempt.mode).toBe(sourceMode)
      expect(partial?.attempt.measures).toEqual([
        allNotes[0].measureIndex,
        allNotes[earlyCount - 1].measureIndex,
      ])

      // Finish the remaining notes -> measures is undefined so songStats counts it
      for (const n of state.follower.notes.slice(earlyCount)) {
        state = practiceReducer(state, {
          type: 'note-start',
          note: { midi: n.midi, cents: 0, startTime: 0, endTime: 0.2, hz: 440 },
        })
      }
      expect(state.follower.status).toBe('finished')
      const completed = attemptFrom(state, twinkle.id, 0, 20000)
      expect(completed?.attempt.mode).toBe(sourceMode)
      expect(completed?.attempt.measures).toBeUndefined()
    }
  })

  it('handles setup action for polish mode and updates state.polishRound cleanly', () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const allNotes = playableNotes(twinkle)
    const plan = buildSongPlan(twinkle)
    const round = makeTwinklePolishRound('wait')
    const updatedRound: PolishRound = { ...round, currentStepIndex: 1, updatedAt: 2000 }

    const initial = initPractice(allNotes, plan, { mode: 'guided', stageIndex: 0, sectionIndex: 0 }, 25)
    expect(initial.polishRound).toBeUndefined()

    const inPolish = practiceReducer(initial, {
      type: 'setup',
      setup: { mode: 'polish', stepIndex: 0 },
      polishRound: round,
    })
    expect(inPolish.setup).toEqual({ mode: 'polish', stepIndex: 0 })
    expect(inPolish.polishRound).toEqual(round)
    expect(activePolishStep(inPolish.polishRound, inPolish.setup)).toEqual(round.steps[0])
    expect(activeStage(plan, inPolish.setup, inPolish.polishRound)?.index).toBe(round.steps[0].stageIndex)
    expect(activeSection(plan, inPolish.setup, inPolish.polishRound)?.index).toBe(round.steps[0].sectionIndex)
    expect(practiceNotes(allNotes, plan, inPolish.setup, inPolish.polishRound)).toEqual(inPolish.follower.notes)

    const stepped = practiceReducer(inPolish, {
      type: 'setup',
      setup: { mode: 'polish', stepIndex: 1 },
      polishRound: updatedRound,
    })
    expect(stepped.setup).toEqual({ mode: 'polish', stepIndex: 1 })
    expect(stepped.polishRound).toEqual(updatedRound)
    expect(stepped.follower.notes).toEqual(practiceNotes(allNotes, plan, stepped.setup, updatedRound))

    const backToGuided = practiceReducer(stepped, {
      type: 'setup',
      setup: { mode: 'guided', stageIndex: 0, sectionIndex: 0 },
      polishRound: undefined,
    })
    expect(backToGuided.setup).toEqual({ mode: 'guided', stageIndex: 0, sectionIndex: 0 })
    expect(backToGuided.polishRound).toBeUndefined()
  })
})
