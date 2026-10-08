import { describe, expect, it } from 'vitest'
import { midi, midiOf, nearestNote, parsePitch, pitchText, spell } from './pitch'
import { midisForSkills, nextSkill } from './skills'
import { parseMeasures, playableNotes, type Song, type SongId } from './song'
import { placementsFor, primaryPlacement } from './violin'

describe('pitch', () => {
  it('round-trips spelled pitches through midi', () => {
    expect(midiOf(parsePitch('A4'))).toBe(69)
    expect(midiOf(parsePitch('C#5'))).toBe(73)
    expect(midiOf(parsePitch('Bb3'))).toBe(58)
    expect(pitchText(spell(midi(73)))).toBe('C#5')
    expect(pitchText(spell(midi(58), true))).toBe('Bb3')
    expect(pitchText(spell(midi(60)))).toBe('C4')
  })

  it('finds the nearest note and cents offset', () => {
    expect(nearestNote(440)).toEqual({ midi: 69, cents: 0 })
    const flatA = nearestNote(435)
    expect(flatA.midi).toBe(69)
    expect(Math.round(flatA.cents)).toBe(-20)
  })
})

describe('violin fingering', () => {
  it('places Book 1 notes on the expected string and finger', () => {
    const where = (p: string) => {
      const pl = primaryPlacement(midiOf(parsePitch(p)))
      return pl && `${pl.string}:${pl.spot.id}`
    }
    expect(where('A4')).toBe('A:open')
    expect(where('C#5')).toBe('A:high2')
    expect(where('C5')).toBe('A:low2')
    expect(where('D5')).toBe('A:3')
    expect(where('F#5')).toBe('E:1')
    expect(where('G3')).toBe('G:open')
    expect(where('B5')).toBe('E:4')
    expect(where('F3')).toBeUndefined()
  })

  it('lists the open string and the fourth finger for shared notes', () => {
    const spots = placementsFor(midiOf(parsePitch('E5'))).map((p) => `${p.string}:${p.spot.id}`)
    expect(spots).toEqual(['A:4', 'E:open'])
  })
})

describe('songs', () => {
  it('flattens measures into playable notes, skipping rests', () => {
    const song: Song = {
      id: 'test' as SongId,
      title: 'Test',
      source: 'user',
      key: 'A',
      timeSignature: [4, 4],
      tempoBpm: 80,
      measures: parseMeasures('A4:q A4:q E5:h | r:q F#5:8 F#5:8 E5:h'),
      skills: ['open-a-e'],
      order: 0,
    }
    const notes = playableNotes(song)
    expect(notes.map((n) => `${n.midi}@${n.startBeat}`)).toEqual([
      '69@0', '69@1', '76@2', '78@5', '78@5.5', '76@6',
    ])
    expect(notes[3]).toMatchObject({ measureIndex: 1, noteIndex: 1, index: 3 })
  })
})

describe('skills', () => {
  it('unlocks notes and the next skill in teaching order', () => {
    expect(midisForSkills(['open-a-e'])).toEqual([69, 76])
    expect(nextSkill(['open-a-e'])?.id).toBe('a-string-high2')
    expect(nextSkill([])?.id).toBe('open-a-e')
  })
})
