import { describe, expect, it } from 'vitest'
import type { DetectedNote } from '../audio/types'
import { summarizeAttempt, tuningHint, wrongNoteHint } from './feedback'
import { midi } from './pitch'
import type { PracticeMode } from './results'
import { followerReducer, initFollower } from './scoreFollower'
import { parseMeasures, playableNotes, type SongId } from './song'

const where = (p: { string: string; spot: { id: string } } | undefined) => p && `${p.string}:${p.spot.id}`

describe('wrongNoteHint', () => {
  it('tells her a same-finger slip went too high or too low', () => {
    expect(wrongNoteHint(midi(72), midi(73)).text).toBe('Your 2nd finger was too high. Slide it back next to 1.')
    expect(wrongNoteHint(midi(73), midi(72)).text).toBe('Your 2nd finger was too low. Slide it up next to 3.')
    expect(wrongNoteHint(midi(71), midi(70)).text).toBe('Your 1st finger was too low. Slide it up next to 2.')
    expect(wrongNoteHint(midi(70), midi(71)).text).toBe('Your 1st finger was too high. Slide it back toward the scroll.')
  })

  it('names the string when she played on the wrong one', () => {
    const hint = wrongNoteHint(midi(69), midi(76))
    expect(hint.text).toBe('That was the E string. This note is on the A string.')
    expect(where(hint.expectedPlacement)).toBe('A:open')
    expect(where(hint.playedPlacement)).toBe('E:open')
  })

  it('names the finger to use on the same string', () => {
    expect(wrongNoteHint(midi(74), midi(73)).text).toBe('Try your 3rd finger.')
    expect(wrongNoteHint(midi(73), midi(74)).text).toBe('Try your high 2nd finger.')
    expect(wrongNoteHint(midi(71), midi(69)).text).toBe('Try your 1st finger.')
    expect(wrongNoteHint(midi(69), midi(71)).text).toBe('Try the open A string.')
  })

  it('handles notes outside first position', () => {
    const below = wrongNoteHint(midi(55), midi(53))
    expect(below.text).toBe('That was too low. Try the open G string.')
    expect(below.playedPlacement).toBe(undefined)
    expect(where(below.expectedPlacement)).toBe('G:open')
    expect(wrongNoteHint(midi(96), midi(69)).text).toBe('Listen for C and try again.')
  })
})

describe('tuningHint', () => {
  it('stays quiet inside the tolerance and nudges outside it', () => {
    expect(tuningHint(-10, 10)).toBe(null)
    expect(tuningHint(20, 10)).toBe('A little high. Roll your finger back toward the scroll.')
    expect(tuningHint(-12, 10)).toBe('A little low. Roll your finger up toward the bridge.')
    expect(tuningHint(35, 10)).toBe('Too high. Roll your finger back toward the scroll.')
  })
})

function attempt(text: string, mode: PracticeMode, played: [number, number][]) {
  const notes = playableNotes({
    id: 'test' as SongId,
    title: 'Test',
    source: 'builtin',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 80,
    measures: parseMeasures(text),
    skills: [],
    order: 0,
  })
  let state = initFollower(notes, { mode, centsTolerance: 15 })
  played.forEach(([m, cents], i) => {
    const note: DetectedNote = { startTime: i, endTime: i + 0.5, midi: midi(m), cents, hz: 0 }
    state = followerReducer(state, { type: 'note-start', note })
    state = followerReducer(state, { type: 'note-end', note })
  })
  return summarizeAttempt(notes, state.results)
}

describe('summarizeAttempt', () => {
  it('points at the worst measure and the sharp finger spots', () => {
    const summary = attempt(
      'A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h | D5:q D5:q C#5:q C#5:q',
      'play-through',
      [
        [69, 0], [69, 0], [76, 0], [76, 0],
        [78, 18], [78, 14], [76, 0],
        [74, 0], [72, 0], [73, 25], [73, 21],
      ],
    )
    expect(summary.accuracy).toBeCloseTo(0.7727, 4)
    expect(summary.stars).toBe(2)
    expect(summary.troubleMeasures).toEqual([
      { measureIndex: 2, problems: 3 },
      { measureIndex: 1, problems: 1 },
    ])
    expect(summary.tuning).toEqual([
      { spot: 'high2', string: 'A', avgCents: 23, count: 2 },
      { spot: '1', string: 'E', avgCents: 16, count: 2 },
    ])
    expect(summary.message).toBe("Nice work! Measure 3 was tricky. Let's play it slowly 3 times.")
  })

  it('flags a measure she only got after wrong tries, even with full accuracy', () => {
    const summary = attempt('A4:q B4:q', 'wait', [[69, 0], [72, 0], [71, 0]])
    expect(summary.accuracy).toBe(1)
    expect(summary.stars).toBe(3)
    expect(summary.troubleMeasures).toEqual([{ measureIndex: 0, problems: 1 }])
    expect(summary.message).toBe("Great job! Measure 1 was tricky. Let's play it slowly 3 times.")
  })

  it('celebrates a clean run', () => {
    const summary = attempt('A4:q E5:q', 'wait', [[69, 2], [76, -3]])
    expect(summary).toEqual({
      accuracy: 1,
      stars: 3,
      troubleMeasures: [],
      tuning: [],
      message: 'Perfect! Every note was right and in tune.',
    })
  })

  it('stays encouraging when nothing was heard', () => {
    const summary = attempt('A4:q | E5:q', 'play-through', [])
    expect(summary.stars).toBe(0)
    expect(summary.message).toBe("Good start! Measure 1 was tricky. Let's play it slowly 3 times.")
  })
})
