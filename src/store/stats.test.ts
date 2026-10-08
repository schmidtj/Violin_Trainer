import { describe, expect, it } from 'vitest'
import { midi } from '../music/pitch'
import type { NoteResult, NoteVerdict } from '../music/results'
import { parseMeasures, type Song, type SongId } from '../music/song'
import type { SongAttempt } from './db'
import {
  currentStreak,
  intonationByPlacement,
  mostMissedNotes,
  practiceMinutesByDay,
  songStats,
  troubleMeasures,
} from './stats'

function result(
  index: number,
  expected: number,
  verdict: NoteVerdict,
  cents: number | null,
  wrongTries: number[] = [],
): NoteResult {
  return {
    index,
    expected: midi(expected),
    played: verdict === 'missed' ? null : midi(expected + (verdict === 'wrong-note' ? 1 : 0)),
    cents,
    verdict,
    wrongTries: wrongTries.map((note) => midi(note)),
  }
}

function attempt(songId: string, startedAt: number, accuracy: number, results: NoteResult[]): SongAttempt {
  return {
    songId: songId as SongId,
    startedAt,
    durationMs: 1000,
    mode: 'wait',
    results,
    accuracy,
  }
}

describe('practice calendar', () => {
  it('sums local days and leaves gaps at zero', () => {
    const now = new Date(2026, 9, 8, 18, 0, 0).getTime()
    const yesterday = new Date(2026, 9, 7, 9, 0, 0).getTime()
    const morning = new Date(2026, 9, 8, 9, 0, 0).getTime()
    const evening = new Date(2026, 9, 8, 16, 0, 0).getTime()
    const sessions = [
      { kind: 'song' as const, startedAt: yesterday, endedAt: yesterday + 20 * 60_000, detail: 'twinkle', score: 1 },
      { kind: 'game' as const, startedAt: morning, endedAt: morning + 10 * 60_000, detail: 'name', score: 1 },
      { kind: 'game' as const, startedAt: evening, endedAt: evening + 5 * 60_000, detail: 'find', score: 1 },
      { kind: 'explore' as const, startedAt: new Date(2026, 9, 6, 12).getTime(), endedAt: new Date(2026, 9, 6, 12).getTime(), detail: '', score: 0 },
    ]
    expect(practiceMinutesByDay(sessions, 3, now)).toEqual([
      { date: '2026-10-06', minutes: 0 },
      { date: '2026-10-07', minutes: 20 },
      { date: '2026-10-08', minutes: 15 },
    ])
    expect(currentStreak(sessions, now)).toBe(2)
    expect(practiceMinutesByDay(sessions, 0, now)).toEqual([])
  })

  it('keeps a streak across the new year and drops it after a missed day', () => {
    const dec31 = new Date(2025, 11, 31, 15, 0, 0).getTime()
    const jan1 = new Date(2026, 0, 1, 8, 0, 0).getTime()
    const sessions = [
      { kind: 'song' as const, startedAt: dec31, endedAt: dec31 + 10 * 60_000, detail: '', score: 1 },
      { kind: 'song' as const, startedAt: jan1, endedAt: jan1 + 5 * 60_000, detail: '', score: 1 },
    ]
    const newYear = new Date(2026, 0, 1, 12, 0, 0).getTime()
    expect(practiceMinutesByDay(sessions, 2, newYear)).toEqual([
      { date: '2025-12-31', minutes: 10 },
      { date: '2026-01-01', minutes: 5 },
    ])
    expect(currentStreak(sessions, newYear)).toBe(2)
    expect(currentStreak(sessions, new Date(2026, 0, 2, 12).getTime())).toBe(2)
    expect(currentStreak(sessions, new Date(2026, 0, 3, 12).getTime())).toBe(0)
  })
})

describe('song stats', () => {
  it('reports best, latest, and the direction of the recent half', () => {
    expect(songStats([])).toEqual({ attempts: 0, best: null, recent: null, trend: 'none' })
    expect(songStats([attempt('twinkle', 1, 0, [])])).toEqual({
      attempts: 1,
      best: 0,
      recent: 0,
      trend: 'none',
    })
    expect(
      songStats([
        attempt('twinkle', 1, 0.5, []),
        attempt('twinkle', 2, 0.6, []),
        attempt('twinkle', 3, 0.9, []),
      ]),
    ).toEqual({ attempts: 3, best: 0.9, recent: 0.9, trend: 'up' })
    expect(songStats([attempt('twinkle', 1, 0.9, []), attempt('twinkle', 2, 0.4, [])])).toEqual({
      attempts: 2,
      best: 0.9,
      recent: 0.4,
      trend: 'down',
    })
    expect(songStats([attempt('twinkle', 1, 0.8, []), attempt('twinkle', 2, 0.82, [])])).toEqual({
      attempts: 2,
      best: 0.82,
      recent: 0.82,
      trend: 'flat',
    })
  })

  it('judges the trend from the last 6 attempts', () => {
    const accuracies = [0.1, 0.1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4]
    const attempts = accuracies.map((accuracy, index) => attempt('twinkle', index + 1, accuracy, []))
    expect(songStats(attempts)).toEqual({ attempts: 8, best: 0.9, recent: 0.4, trend: 'down' })
  })
})

describe('trouble spots', () => {
  it('counts wrong and missed notes in the newest 30 attempts', () => {
    const mixed = attempt('twinkle', 1, 0, [
      result(0, 70, 'wrong-note', null, [71, 72, 73]),
      result(1, 60, 'missed', null),
      result(2, 64, 'out-of-tune', 15),
    ])
    expect(mostMissedNotes([mixed], 2)).toEqual([
      { midi: 70, wrong: 1, missed: 0 },
      { midi: 60, wrong: 0, missed: 1 },
    ])
    expect(mostMissedNotes([mixed], 1)).toEqual([{ midi: 70, wrong: 1, missed: 0 }])

    const attempts = Array.from({ length: 31 }, (_, index) =>
      attempt('twinkle', index, 0, [result(0, index === 0 ? 50 : 69, 'missed', null)]),
    )
    expect(mostMissedNotes(attempts, 5)).toEqual([{ midi: 69, wrong: 0, missed: 30 }])
  })

  it('counts every non-correct note on its measure', () => {
    const song: Song = {
      id: 'twinkle' as SongId,
      title: 'Twinkle',
      source: 'builtin',
      key: 'D',
      timeSignature: [4, 4],
      tempoBpm: 60,
      measures: parseMeasures('A4:q A4:q | E5:q E5:q'),
      skills: ['open-a-e'],
      order: 0,
    }
    const played = attempt('twinkle', 1, 0.25, [
      result(0, 69, 'correct', 0),
      result(1, 69, 'wrong-note', null),
      result(2, 76, 'missed', null),
      result(3, 76, 'out-of-tune', 30),
      result(9, 69, 'wrong-note', null),
    ])
    expect(troubleMeasures(song, [played, attempt('other', 2, 0, [result(1, 69, 'missed', null)])])).toEqual([
      { measure: 1, count: 2 },
      { measure: 0, count: 1 },
    ])
  })

  it('averages cents by the written fingering, then the taught placement', () => {
    const song: Song = {
      id: 'twinkle' as SongId,
      title: 'Twinkle',
      source: 'builtin',
      key: 'D',
      timeSignature: [4, 4],
      tempoBpm: 60,
      measures: parseMeasures('C#5:q A4:q A4:q E5:q'),
      skills: ['a-string-high2'],
      order: 0,
    }
    song.measures[0][0].fingering = { string: 'D', spot: 'low1' }
    const played = attempt('twinkle', 1, 0.5, [
      result(0, 73, 'out-of-tune', 40),
      result(1, 69, 'correct', 10),
      result(2, 69, 'correct', 30),
      result(3, 76, 'out-of-tune', -10),
      result(4, 1, 'wrong-note', 15),
    ])
    expect(intonationByPlacement([played], [song])).toEqual([
      { string: 'D', spot: 'low1', avgCents: 40, count: 1 },
      { string: 'A', spot: 'open', avgCents: 20, count: 2 },
      { string: 'E', spot: 'open', avgCents: -10, count: 1 },
    ])
    expect(intonationByPlacement([attempt('missing', 1, 0, [result(0, 69, 'correct', 4)])], [])).toEqual([
      { string: 'A', spot: 'open', avgCents: 4, count: 1 },
    ])
  })
})
