import { describe, expect, it } from 'vitest'
import { midi } from '../../music/pitch'
import type { NoteResult } from '../../music/results'
import { buildSongPlan } from '../../music/sections'
import { playableNotes } from '../../music/song'
import { BUILTIN_SONGS } from '../../songs/library'
import {
  attemptFrom,
  cleanRepScore,
  initPractice,
  isCleanRep,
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
})
