import { describe, expect, it } from 'vitest'
import { parsePitch } from '../music/pitch'
import { parseMeasures, playableNotes, type Song, type SongId } from '../music/song'
import {
  fingeringNumber,
  lineMeasureIndexes,
  measuresPerLine,
  noteFingering,
  notePaint,
  playableIndexGrid,
  vexKey,
} from './notation'

const measures = parseMeasures('A4:q r:q C#5:8 D5:8 E5:q | F5:8 F#5:8 G#5:h A5:q')

function song(): Song {
  return {
    id: 'layout' as SongId,
    title: 'Layout',
    source: 'user',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 80,
    measures,
    skills: [],
    order: 0,
  }
}

describe('staff layout', () => {
  it('fits more measures as the staff gets wider, and stops at four', () => {
    expect(measuresPerLine(400)).toBe(1)
    expect(measuresPerLine(720)).toBe(2)
    expect(measuresPerLine(1020)).toBe(3)
    expect(measuresPerLine(1400)).toBe(4)
    expect(measuresPerLine(2000)).toBe(4)
  })

  it('splits measures into lines without dropping or repeating one', () => {
    expect(lineMeasureIndexes(5, 2)).toEqual([[0, 1], [2, 3], [4]])
  })

  it('numbers sounding notes the same way playableNotes does, and leaves rests empty', () => {
    const grid = playableIndexGrid(measures)
    const notes = playableNotes(song())
    expect(grid).toEqual([
      [0, null, 1, 2, 3],
      [4, 5, 6, 7],
    ])
    for (const note of notes) {
      expect(grid[note.measureIndex]?.[note.noteIndex]).toBe(note.index)
    }
  })

  it('spells a VexFlow key with the accidental in the note name', () => {
    expect(vexKey(parsePitch('C#5'))).toBe('c#/5')
    expect(vexKey(parsePitch('Bb3'))).toBe('bb/3')
    expect(vexKey(parsePitch('F5'))).toBe('f/5')
  })

  it('uses an open string as finger 0, and a written hint over the primary fingering', () => {
    const openA = measures[0]?.[0]
    const highTwo = measures[0]?.[2]
    expect(openA && fingeringNumber(openA)).toBe(0)
    expect(highTwo && fingeringNumber(highTwo)).toBe(2)
    expect(
      fingeringNumber({
        pitch: parsePitch('E5'),
        duration: 'q',
        fingering: { string: 'A', spot: '4' },
      }),
    ).toBe(4)
  })

  it('identifies the string along with the finger for all four strings and explicit hints', () => {
    expect(noteFingering({ pitch: parsePitch('A3'), duration: 'q' })).toEqual({ string: 'G', finger: 1 })
    expect(noteFingering({ pitch: parsePitch('F#4'), duration: 'q' })).toEqual({ string: 'D', finger: 2 })
    expect(noteFingering({ pitch: parsePitch('B4'), duration: 'q' })).toEqual({ string: 'A', finger: 1 })
    expect(noteFingering({ pitch: parsePitch('E5'), duration: 'q' })).toEqual({ string: 'E', finger: 0 })
    expect(
      noteFingering({
        pitch: parsePitch('E5'),
        duration: 'q',
        fingering: { string: 'A', spot: '4' },
      }),
    ).toEqual({ string: 'A', finger: 4 })
  })

  it('keeps the current note purple even when that note already has a verdict', () => {
    expect(notePaint(4, 4, { 4: 'correct' })).toBe('current')
    expect(notePaint(1, 4, { 1: 'out-of-tune' })).toBe('out-of-tune')
    expect(notePaint(2, 4, { 2: 'wrong-note' })).toBe('wrong-note')
    expect(notePaint(3, undefined, { 3: 'missed' })).toBe('missed')
    expect(notePaint(null, 0, { 0: 'correct' })).toBe('plain')
    expect(notePaint(7, 4, {})).toBe('plain')
  })

  it('dims notes outside the active noteRange', () => {
    expect(notePaint(0, 2, {}, [2, 5])).toBe('outside')
    expect(notePaint(6, 2, {}, [2, 5])).toBe('outside')
    expect(notePaint(2, 2, {}, [2, 5])).toBe('current')
    expect(notePaint(3, 2, { 3: 'correct' }, [2, 5])).toBe('correct')
  })
})
