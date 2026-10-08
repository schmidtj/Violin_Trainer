import { describe, expect, it } from 'vitest'
import type { DetectedNote } from '../audio/types'
import { midi } from './pitch'
import type { PracticeMode } from './results'
import { accuracy, followerReducer, initFollower, type FollowerEvent, type FollowerState } from './scoreFollower'
import { parseMeasures, playableNotes, type Song, type SongId } from './song'

const A4 = 69
const B4 = 71
const C5 = 72
const E4 = 64
const E5 = 76
const F5 = 77
const FS5 = 78
const G5 = 79

function song(text: string): Song {
  return {
    id: 'test' as SongId,
    title: 'Test',
    source: 'builtin',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 80,
    measures: parseMeasures(text),
    skills: [],
    order: 0,
  }
}

const TWINKLE = playableNotes(song('A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h'))

/** A tiny player that turns pitches into segmenter events with unique start times. */
function player(mode: PracticeMode, text = 'A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h') {
  let state = initFollower(playableNotes(song(text)), { mode, centsTolerance: 15 })
  let clock = 0
  const send = (event: FollowerEvent) => (state = followerReducer(state, event))
  const detected = (m: number, cents: number, startTime: number): DetectedNote => ({
    startTime,
    endTime: startTime + 0.4,
    midi: midi(m),
    cents,
    hz: 0,
  })
  return {
    get state(): FollowerState {
      return state
    },
    /** Plays a whole note: onset cents first, then the median at release. */
    play(m: number, cents = 0, medianCents = cents) {
      clock += 1
      send({ type: 'note-start', note: detected(m, cents, clock) })
      send({ type: 'note-end', note: detected(m, medianCents, clock) })
    },
    start(m: number, cents = 0) {
      clock += 1
      send({ type: 'note-start', note: detected(m, cents, clock) })
    },
    end(m: number, cents: number) {
      send({ type: 'note-end', note: detected(m, cents, clock) })
    },
    restart() {
      send({ type: 'restart' })
    },
  }
}

const verdicts = (s: FollowerState) => s.results.map((r) => r.verdict)

describe('score follower', () => {
  it('follows the first Twinkle phrase through a wrong note, sour note, octave slip, skip, and repeat', () => {
    const p = player('play-through')
    p.play(A4, 3, 4)
    p.play(A4, 5, 22)
    p.play(A4)
    p.play(E4, -2)
    p.play(FS5, 6)
    p.play(G5, 0)
    p.play(E5, -30, -28)

    expect(verdicts(p.state)).toEqual([
      'correct',
      'out-of-tune',
      'correct',
      'missed',
      'correct',
      'wrong-note',
      'out-of-tune',
    ])
    expect(p.state.results.map((r) => r.played)).toEqual([A4, A4, E5, null, FS5, G5, E5])
    expect(p.state.results.map((r) => r.cents)).toEqual([4, 22, -2, null, 6, null, -28])
    expect(p.state.status).toBe('finished')
    expect(p.state.lastJudged).toBe(6)
    expect(accuracy(p.state)).toBe(4 / 7)
  })

  it('advances the highlight on note-start and settles in-tune vs out-of-tune on note-end', () => {
    const p = player('wait')
    p.start(A4, 4)
    expect(p.state.position).toBe(1)
    expect(p.state.results[0]).toEqual({
      index: 0,
      expected: A4,
      played: A4,
      cents: 4,
      verdict: 'correct',
      wrongTries: [],
    })
    p.end(A4, -20)
    expect(p.state.results[0].cents).toBe(-20)
    expect(p.state.results[0].verdict).toBe('out-of-tune')
  })

  it('counts a cents offset exactly at the tolerance as in tune', () => {
    const p = player('wait')
    p.play(A4, 15)
    p.play(A4, -15.5)
    expect(verdicts(p.state).slice(0, 2)).toEqual(['correct', 'out-of-tune'])
  })

  it('treats a note an octave above or below the target as the target', () => {
    const p = player('wait')
    p.play(A4 + 12)
    p.play(A4 - 12)
    p.play(E5 + 12)
    p.play(E5 + 11)
    expect(p.state.position).toBe(3)
    expect(verdicts(p.state).slice(0, 4)).toEqual(['correct', 'correct', 'correct', 'wrong-note'])
  })

  it('in wait mode holds the target on a wrong note and keeps the tries once she gets it', () => {
    const p = player('wait')
    p.play(A4)
    p.play(B4)
    expect(p.state.position).toBe(1)
    expect(p.state.lastJudged).toBe(1)
    expect(p.state.results[1]).toEqual({
      index: 1,
      expected: A4,
      played: B4,
      cents: null,
      verdict: 'wrong-note',
      wrongTries: [B4],
    })

    p.play(C5)
    p.play(A4, 2)
    expect(p.state.position).toBe(2)
    expect(p.state.results[1]).toEqual({
      index: 1,
      expected: A4,
      played: A4,
      cents: 2,
      verdict: 'correct',
      wrongTries: [B4, C5],
    })
  })

  it('in loop mode holds on wrong notes like wait mode, and restart clears the attempt', () => {
    const p = player('loop')
    p.play(A4)
    p.play(G5)
    expect(p.state.position).toBe(1)

    p.restart()
    expect(p.state.position).toBe(0)
    expect(p.state.status).toBe('playing')
    expect(p.state.lastJudged).toBe(null)
    expect(p.state.results[1]).toEqual({
      index: 1,
      expected: A4,
      played: null,
      cents: null,
      verdict: 'missed',
      wrongTries: [],
    })
  })

  it('in play-through mode judges a wrong note and moves on', () => {
    const p = player('play-through')
    p.play(B4)
    expect(p.state.position).toBe(1)
    expect(p.state.results[0].verdict).toBe('wrong-note')
    expect(p.state.results[0].played).toBe(B4)
  })

  it('in wait mode looks one note ahead for a skipped note', () => {
    const p = player('wait', 'A4:q B4:q C5:q E5:q F5:q')
    p.play(B4)
    expect(p.state.position).toBe(2)
    expect(verdicts(p.state).slice(0, 2)).toEqual(['missed', 'correct'])

    p.play(F5)
    expect(p.state.position).toBe(2)
    expect(p.state.results[2].wrongTries).toEqual([F5])
  })

  it('in play-through mode looks two notes ahead for skipped notes', () => {
    const p = player('play-through', 'A4:q B4:q C5:q E5:q F5:q')
    p.play(C5)
    expect(p.state.position).toBe(3)
    expect(verdicts(p.state).slice(0, 3)).toEqual(['missed', 'missed', 'correct'])

    p.play(F5 + 2)
    expect(p.state.position).toBe(4)
    expect(p.state.results[3].verdict).toBe('wrong-note')
  })

  it('keeps a skipped note marked wrong-note when she had tried it first', () => {
    const p = player('wait', 'A4:q B4:q C5:q')
    p.play(G5)
    p.play(B4)
    expect(verdicts(p.state)).toEqual(['wrong-note', 'correct', 'missed'])
  })

  it('prefers the current target over a matching note further ahead', () => {
    const p = player('play-through', 'A4:q B4:q A4:q')
    p.play(A4)
    expect(p.state.position).toBe(1)
    expect(verdicts(p.state)).toEqual(['correct', 'missed', 'missed'])
  })

  it('ignores a replay of the note she just got right instead of skipping to a later copy', () => {
    const p = player('wait', 'A4:q B4:q A4:q')
    p.play(A4)
    p.play(A4)
    expect(p.state.position).toBe(1)
    expect(p.state.results[1].wrongTries).toEqual([])
  })

  it('takes a repeated note as the next target when the song repeats it', () => {
    const p = player('wait')
    p.play(A4)
    p.play(A4)
    p.play(E5)
    p.play(E5)
    expect(p.state.position).toBe(4)
    expect(verdicts(p.state).slice(0, 4)).toEqual(['correct', 'correct', 'correct', 'correct'])
  })

  it('still settles the last note on note-end after finishing, and ignores notes after that', () => {
    const p = player('play-through', 'A4:q')
    p.start(A4, 2)
    expect(p.state.status).toBe('finished')
    p.end(A4, 40)
    expect(p.state.results[0].verdict).toBe('out-of-tune')
    p.play(B4)
    expect(p.state.results[0]).toEqual({
      index: 0,
      expected: A4,
      played: A4,
      cents: 40,
      verdict: 'out-of-tune',
      wrongTries: [],
    })
  })

  it('ignores a note-end that belongs to a different note', () => {
    let state = initFollower(TWINKLE, { mode: 'wait', centsTolerance: 15 })
    const note = (startTime: number, cents: number): DetectedNote => ({
      startTime,
      endTime: startTime + 1,
      midi: midi(A4),
      cents,
      hz: 440,
    })
    state = followerReducer(state, { type: 'note-start', note: note(1, 0) })
    state = followerReducer(state, { type: 'note-end', note: note(7, 45) })
    expect(state.results[0].cents).toBe(0)
    expect(state.results[0].verdict).toBe('correct')
  })

  it('scores accuracy with out-of-tune notes as half credit', () => {
    const p = player('play-through', 'A4:q B4:q C5:q E5:q')
    p.play(A4)
    p.play(B4, 30)
    p.play(F5)
    expect(accuracy(p.state)).toBe(0.375)
  })
})
