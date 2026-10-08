import { describe, expect, it } from 'vitest'
import { pitchText } from '../music/pitch'
import { midisForSkills } from '../music/skills'
import { noteBeats, parseMeasures, playableNotes, type Song, type SongId } from '../music/song'
import { primaryPlacement } from '../music/violin'
import { BUILTIN_SONGS, skillsForMeasures, songById } from './library'

function measureLength(song: Song): number {
  const [beats, beatValue] = song.timeSignature
  return (beats * 4) / beatValue
}

describe('built-in song library', () => {
  it.each(BUILTIN_SONGS.map((s) => [s.id, s] as const))('%s stays in first position', (_, song) => {
    const outside = playableNotes(song)
      .filter((n) => !primaryPlacement(n.midi))
      .map((n) => pitchText(n.pitch))
    expect(outside).toEqual([])
  })

  it.each(BUILTIN_SONGS.map((s) => [s.id, s] as const))('%s fills every measure', (_, song) => {
    const full = measureLength(song)
    const pickup = song.pickupBeats
    const expected = song.measures.map((_, i) => {
      if (pickup === undefined) return full
      if (i === 0) return pickup
      if (i === song.measures.length - 1) return full - pickup
      return full
    })
    expect(song.measures.map((m) => m.reduce((sum, n) => sum + noteBeats(n), 0))).toEqual(expected)
  })

  it.each(BUILTIN_SONGS.map((s) => [s.id, s] as const))('%s lists skills that teach all its notes', (_, song) => {
    const taught = new Set(midisForSkills(song.skills))
    const untaught = playableNotes(song)
      .filter((n) => !taught.has(n.midi))
      .map((n) => pitchText(n.pitch))
    expect(untaught).toEqual([])
  })

  it('has unique ids and strictly increasing order', () => {
    const ids = BUILTIN_SONGS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    const orders = BUILTIN_SONGS.map((s) => s.order)
    expect(orders.every((o, i) => i === 0 || o > orders[i - 1])).toBe(true)
    expect(BUILTIN_SONGS[0].id).toBe('open-strings')
    expect(BUILTIN_SONGS[0].order).toBe(0)
  })

  it('derives each song’s skills from its notes', () => {
    expect(Object.fromEntries(BUILTIN_SONGS.map((s) => [s.id, s.skills]))).toEqual({
      'open-strings': ['open-a-e'],
      twinkle: ['open-a-e', 'a-string-high2', 'e-string-high2'],
      'lightly-row': ['open-a-e', 'a-string-high2'],
      'song-of-the-wind': ['open-a-e', 'a-string-high2', 'e-string-high2'],
      'go-tell-aunt-rhody': ['open-a-e', 'a-string-high2', 'e-string-high2'],
      'o-come-little-children': ['open-a-e', 'a-string-high2', 'e-string-high2'],
      'may-song': ['open-a-e', 'a-string-high2', 'e-string-high2'],
      'long-long-ago': ['open-a-e', 'a-string-high2', 'e-string-high2', 'd-string-high2'],
      'minuet-1': ['open-a-e', 'a-string-high2', 'd-string-high2', 'low2-a-e'],
      'minuet-2': ['open-a-e', 'a-string-high2', 'e-string-high2', 'd-string-high2', 'low2-a-e'],
      'happy-farmer': ['open-a-e', 'a-string-high2', 'd-string-high2', 'low2-a-e'],
    })
  })

  it('starts Twinkle on its familiar first phrase', () => {
    const twinkle = songById('twinkle' as SongId)!
    expect(playableNotes(twinkle).slice(0, 7).map((n) => pitchText(n.pitch))).toEqual([
      'A4', 'A4', 'E5', 'E5', 'F#5', 'F#5', 'E5',
    ])
  })

  it('finds user songs by id after built-ins', () => {
    const mine = { ...BUILTIN_SONGS[1], id: 'mine' as SongId, source: 'user' as const }
    expect(songById('mine' as SongId, [mine])?.source).toBe('user')
    expect(songById('missing' as SongId, [mine])).toBeUndefined()
  })
})

describe('skillsForMeasures', () => {
  it('returns the teaching skills in path order, ignoring rests and untaught notes', () => {
    expect(skillsForMeasures(parseMeasures('C5:q r:q E5:q B4:q | B5:w'))).toEqual([
      'open-a-e',
      'a-string-high2',
      'low2-a-e',
    ])
  })
})
