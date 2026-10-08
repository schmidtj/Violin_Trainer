import { describe, expect, it } from 'vitest'
import { midiToHz } from '../music/pitch'
import { createSegmenter } from './segmenter'
import type { SegmenterEvent } from './types'

const FRAME_SECONDS = 0.02
const A4 = 440
const E5 = midiToHz(76)
const FS5 = midiToHz(78)

type Sample = { hz: number | null; rms: number }

const tone = (hz: number, frames: number, rms = 0.2): Sample[] => Array.from({ length: frames }, () => ({ hz, rms }))
const silence = (frames: number): Sample[] => Array.from({ length: frames }, () => ({ hz: null, rms: 0.001 }))
/** A real bow change: the level sags, pitch tracking drops out for a frame, and the new stroke swells back. */
const bowChange = (hz: number): Sample[] => [
  { hz, rms: 0.06 },
  { hz: null, rms: 0.01 },
  { hz, rms: 0.08 },
]

function feed(...parts: Sample[][]): SegmenterEvent[] {
  const segmenter = createSegmenter()
  return parts.flat().flatMap((s, i) => segmenter.push({ time: i * FRAME_SECONDS, clarity: 0.95, ...s }))
}

const round = (n: number) => Math.round(n * 100) / 100

function summary(events: SegmenterEvent[]) {
  return events
    .filter((e) => e.type !== 'note-update')
    .map((e) => [e.type, e.note.midi, round(e.note.startTime), round(e.note.endTime)])
}

const endedMidis = (events: SegmenterEvent[]) => events.filter((e) => e.type === 'note-end').map((e) => e.note.midi)

describe('createSegmenter', () => {
  it('starts a held note once it is stable for 80 ms and ends it on silence', () => {
    expect(summary(feed(tone(A4, 20), silence(3)))).toEqual([
      ['note-start', 69, 0, 0.08],
      ['note-end', 69, 0, 0.4],
    ])
  })

  it('reports the median pitch so a wild attack does not skew the tuning', () => {
    const events = feed(tone(470, 1), tone(452, 1), tone(442, 12), tone(441, 3), silence(2))
    const end = events.find((e) => e.type === 'note-end')!.note
    expect(round(end.hz)).toBe(442)
    expect(round(end.cents)).toBe(7.85)
  })

  it('ignores a note shorter than 80 ms', () => {
    expect(feed(tone(A4, 4), silence(3))).toEqual([])
  })

  it('emits throttled updates while the note sounds', () => {
    const updates = feed(tone(A4, 20), silence(2)).filter((e) => e.type === 'note-update')
    expect(updates.map((e) => round(e.note.endTime))).toEqual([0.18, 0.28, 0.38])
  })

  it('ends the old note and starts the new one when another pitch takes over', () => {
    expect(summary(feed(tone(A4, 15), tone(E5, 15), silence(2)))).toEqual([
      ['note-start', 69, 0, 0.08],
      ['note-end', 69, 0, 0.3],
      ['note-start', 76, 0.3, 0.38],
      ['note-end', 76, 0.3, 0.6],
    ])
  })

  it('splits a repeated pitch at a bow change', () => {
    expect(summary(feed(tone(A4, 15), bowChange(A4), tone(A4, 15), silence(2)))).toEqual([
      ['note-start', 69, 0, 0.08],
      ['note-end', 69, 0, 0.3],
      ['note-start', 69, 0.36, 0.44],
      ['note-end', 69, 0.36, 0.66],
    ])
  })

  it('splits a repeated pitch at a single silent frame', () => {
    expect(endedMidis(feed(tone(A4, 15), silence(1), tone(A4, 15), silence(2)))).toEqual([69, 69])
  })

  it('splits a repeated pitch at a level dip that keeps its pitch', () => {
    const dip = [{ hz: A4, rms: 0.07 }, { hz: A4, rms: 0.05 }]
    expect(endedMidis(feed(tone(A4, 15), dip, tone(A4, 15), silence(2)))).toEqual([69, 69])
  })

  it('hears the opening of Twinkle as seven notes', () => {
    const notes = [A4, A4, E5, E5, FS5, FS5, E5]
    const parts = notes.flatMap((hz, i) => [tone(hz, 20), i < notes.length - 1 ? bowChange(hz) : silence(2)])
    expect(endedMidis(feed(...parts))).toEqual([69, 69, 76, 76, 78, 78, 76])
  })

  it('keeps one note through a single wrong-pitch frame', () => {
    expect(summary(feed(tone(A4, 10), tone(466.16, 1), tone(A4, 10), silence(2)))).toEqual([
      ['note-start', 69, 0, 0.08],
      ['note-end', 69, 0, 0.42],
    ])
  })

  it('keeps one note through a loud frame the detector could not pitch', () => {
    const scratch = [{ hz: null, rms: 0.2 }]
    expect(endedMidis(feed(tone(A4, 10), scratch, tone(A4, 10), silence(2)))).toEqual([69])
  })

  it('folds octave errors into the sounding note', () => {
    const events = feed(tone(A4, 8), tone(880, 1), tone(A4, 3), tone(220, 2), tone(A4, 3), tone(880, 3), tone(A4, 3), silence(2))
    expect(summary(events)).toEqual([
      ['note-start', 69, 0, 0.08],
      ['note-end', 69, 0, 0.46],
    ])
    expect(events.at(-1)!.note.hz).toBe(440)
  })

  it('holds a note played near a semitone boundary together', () => {
    const sharp = midiToHz(69.45)
    const sharper = midiToHz(69.55)
    const wobble = Array.from({ length: 10 }, () => [...tone(sharp, 2), ...tone(sharper, 2)]).flat()
    expect(endedMidis(feed(wobble, silence(2)))).toEqual([69])
  })

  it('does not split a long diminuendo followed by a crescendo', () => {
    const fade = Array.from({ length: 40 }, (_, i) => ({ hz: A4, rms: 0.2 - i * 0.0035 }))
    const swell = Array.from({ length: 20 }, (_, i) => ({ hz: A4, rms: 0.06 + i * 0.007 }))
    expect(endedMidis(feed(tone(A4, 5), fade, swell, silence(2)))).toEqual([69])
  })

  it('does not split when a quieter stretch outlasts a bow change and then swells', () => {
    expect(endedMidis(feed(tone(A4, 10), tone(A4, 15, 0.06), tone(A4, 10), silence(2)))).toEqual([69])
  })

  it('forgets the sounding note on reset', () => {
    const segmenter = createSegmenter()
    const frames = [...tone(A4, 10), ...silence(2)].map((s, i) => ({ time: i * FRAME_SECONDS, clarity: 0.95, ...s }))
    frames.slice(0, 10).forEach((f) => segmenter.push(f))
    segmenter.reset()
    expect(frames.slice(10).flatMap((f) => segmenter.push(f))).toEqual([])
    expect(summary(frames.flatMap((f) => segmenter.push({ ...f, time: f.time + 1 })))).toEqual([
      ['note-start', 69, 1, 1.08],
      ['note-end', 69, 1, 1.2],
    ])
  })
})
