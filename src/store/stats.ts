import { useLiveQuery } from 'dexie-react-hooks'
import type { Midi } from '../music/pitch'
import { midi } from '../music/pitch'
import type { NoteResult } from '../music/results'
import type { Song, SongId } from '../music/song'
import { playableNotes } from '../music/song'
import { primaryPlacement, STRINGS, FINGER_SPOTS, type SpotId, type ViolinString } from '../music/violin'
import { db, type PracticeSession, type SongAttempt } from './db'

const RECENT_ATTEMPTS = 30
const TREND_ATTEMPTS = 6
const TREND_DELTA = 0.05

export interface DayMinutes {
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string
  minutes: number
}

export interface PracticeCalendar {
  days: DayMinutes[]
  streak: number
}

export type AccuracyTrend = 'up' | 'down' | 'flat' | 'none'

export interface SongStat {
  attempts: number
  best: number | null
  recent: number | null
  /** Newer half of the last 6 attempts compared with the older half. */
  trend: AccuracyTrend
}

export interface MissedNote {
  midi: Midi
  wrong: number
  missed: number
}

export interface TroubleMeasure {
  /** Index into `song.measures`. */
  measure: number
  count: number
}

export interface IntonationSpot {
  string: ViolinString
  spot: SpotId
  /** Positive is sharp, negative is flat. */
  avgCents: number
  count: number
}

interface DateParts {
  year: number
  month: number
  day: number
}

function countsAsPractice(session: PracticeSession): boolean {
  return session.endedAt > session.startedAt
}

function localDateParts(ms: number): DateParts {
  const date = new Date(ms)
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }
}

function dateKey(parts: DateParts): string {
  const month = String(parts.month).padStart(2, '0')
  const day = String(parts.day).padStart(2, '0')
  return `${parts.year}-${month}-${day}`
}

function shiftLocalDate(ms: number, deltaDays: number): DateParts {
  const date = new Date(ms)
  const shifted = new Date(date.getFullYear(), date.getMonth(), date.getDate() + deltaDays)
  return { year: shifted.getFullYear(), month: shifted.getMonth() + 1, day: shifted.getDate() }
}

export function practiceMinutesByDay(
  sessions: readonly PracticeSession[],
  days: number,
  now: number,
): DayMinutes[] {
  const count = Math.max(0, Math.floor(days))
  const totals = new Map<string, number>()
  for (const session of sessions) {
    if (!countsAsPractice(session)) continue
    const key = dateKey(localDateParts(session.startedAt))
    const minutes = (session.endedAt - session.startedAt) / 60_000
    totals.set(key, (totals.get(key) ?? 0) + minutes)
  }
  const out: DayMinutes[] = []
  for (let ago = count - 1; ago >= 0; ago -= 1) {
    const key = dateKey(shiftLocalDate(now, -ago))
    out.push({ date: key, minutes: totals.get(key) ?? 0 })
  }
  return out
}

export function currentStreak(sessions: readonly PracticeSession[], now: number): number {
  const practiced = new Set(
    sessions.filter(countsAsPractice).map((session) => dateKey(localDateParts(session.startedAt))),
  )
  // Today stays open until it ends, so yesterday's streak still counts this morning.
  let delta = practiced.has(dateKey(localDateParts(now))) ? 0 : -1
  let streak = 0
  while (practiced.has(dateKey(shiftLocalDate(now, delta)))) {
    streak += 1
    delta -= 1
  }
  return streak
}

function chronological(attempts: readonly SongAttempt[]): SongAttempt[] {
  return attempts
    .map((attempt, index) => ({ attempt, index }))
    .sort((a, b) => a.attempt.startedAt - b.attempt.startedAt || a.index - b.index)
    .map((row) => row.attempt)
}

function average(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function trendOf(ordered: readonly SongAttempt[]): AccuracyTrend {
  if (ordered.length < 2) return 'none'
  const mid = Math.floor(ordered.length / 2)
  const delta = average(ordered.slice(mid).map((attempt) => attempt.accuracy)) -
    average(ordered.slice(0, mid).map((attempt) => attempt.accuracy))
  if (delta >= TREND_DELTA) return 'up'
  if (delta <= -TREND_DELTA) return 'down'
  return 'flat'
}

/** Whole-song attempts only, so a single practiced measure can't stand in for the song's score. */
export function songStats(attempts: readonly SongAttempt[]): SongStat {
  const whole = attempts.filter((attempt) => !attempt.measures)
  if (whole.length === 0) return { attempts: 0, best: null, recent: null, trend: 'none' }
  const ordered = chronological(whole)
  return {
    attempts: ordered.length,
    best: Math.max(...ordered.map((attempt) => attempt.accuracy)),
    recent: ordered[ordered.length - 1].accuracy,
    trend: trendOf(ordered.slice(-TREND_ATTEMPTS)),
  }
}

export function mostMissedNotes(attempts: readonly SongAttempt[], limit: number): MissedNote[] {
  const recent = attempts
    .map((attempt, index) => ({ attempt, index }))
    .sort((a, b) => b.attempt.startedAt - a.attempt.startedAt || b.index - a.index)
    .slice(0, RECENT_ATTEMPTS)
  const counts = new Map<number, { wrong: number; missed: number }>()
  for (const row of recent) {
    for (const result of row.attempt.results) {
      if (result.verdict !== 'wrong-note' && result.verdict !== 'missed') continue
      const tally = counts.get(result.expected) ?? { wrong: 0, missed: 0 }
      if (result.verdict === 'wrong-note') tally.wrong += 1
      else tally.missed += 1
      counts.set(result.expected, tally)
    }
  }
  return [...counts.entries()]
    .map(([note, tally]) => ({ midi: midi(note), wrong: tally.wrong, missed: tally.missed }))
    .sort((a, b) => b.wrong + b.missed - (a.wrong + a.missed) || b.wrong - a.wrong || a.midi - b.midi)
    .slice(0, Math.max(0, limit))
}

export function troubleMeasures(song: Song, attempts: readonly SongAttempt[]): TroubleMeasure[] {
  const measureOf = new Map(playableNotes(song).map((note) => [note.index, note.measureIndex]))
  const counts = new Map<number, number>()
  for (const attempt of attempts) {
    if (attempt.songId !== song.id) continue
    for (const result of attempt.results) {
      if (result.verdict === 'correct') continue
      const measure = measureOf.get(result.index)
      if (measure === undefined) continue
      counts.set(measure, (counts.get(measure) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([measure, count]) => ({ measure, count }))
    .sort((a, b) => b.count - a.count || a.measure - b.measure)
}

function spotOrder(spot: SpotId): number {
  return FINGER_SPOTS.findIndex((finger) => finger.id === spot)
}

function placementOf(song: Song | undefined, result: NoteResult): { string: ViolinString; spot: SpotId } | undefined {
  if (song) {
    const played = playableNotes(song).find((note) => note.index === result.index)
    const raw = played ? song.measures[played.measureIndex]?.[played.noteIndex] : undefined
    if (raw?.fingering) return raw.fingering
  }
  const placement = primaryPlacement(result.expected)
  if (!placement) return undefined
  return { string: placement.string, spot: placement.spot.id }
}

export function intonationByPlacement(attempts: readonly SongAttempt[], songs: readonly Song[]): IntonationSpot[] {
  const byId = new Map(songs.map((song) => [song.id, song]))
  const groups = new Map<string, { string: ViolinString; spot: SpotId; sum: number; count: number }>()
  for (const attempt of attempts) {
    const song = byId.get(attempt.songId)
    for (const result of attempt.results) {
      if (result.cents === null) continue
      const where = placementOf(song, result)
      if (!where) continue
      const key = `${where.string}:${where.spot}`
      const group = groups.get(key) ?? { string: where.string, spot: where.spot, sum: 0, count: 0 }
      group.sum += result.cents
      group.count += 1
      groups.set(key, group)
    }
  }
  return [...groups.values()]
    .map((group) => ({
      string: group.string,
      spot: group.spot,
      avgCents: group.sum / group.count,
      count: group.count,
    }))
    .sort((a, b) => {
      const byCents = Math.abs(b.avgCents) - Math.abs(a.avgCents)
      if (byCents !== 0) return byCents
      const byString = STRINGS.indexOf(a.string) - STRINGS.indexOf(b.string)
      if (byString !== 0) return byString
      return spotOrder(a.spot) - spotOrder(b.spot)
    })
}

function withUserSongs(given: readonly Song[], stored: readonly Song[]): Song[] {
  const byId = new Map<string, Song>()
  // Saved copy wins. The song list closed over on subscribe can be older than the table.
  for (const song of given) byId.set(song.id, song)
  for (const song of stored) byId.set(song.id, song)
  return [...byId.values()]
}

export function usePracticeCalendar(days: number): PracticeCalendar | undefined {
  return useLiveQuery(async () => {
    const sessions = await db.sessions.toArray()
    const now = Date.now()
    return { days: practiceMinutesByDay(sessions, days, now), streak: currentStreak(sessions, now) }
  }, [days])
}

export function useSongStats(songId: SongId): SongStat | undefined {
  return useLiveQuery(async () => {
    const attempts = await db.songAttempts.where('songId').equals(songId).toArray()
    return songStats(attempts)
  }, [songId])
}

export function useSongAttempts(songId: SongId): SongAttempt[] | undefined {
  return useLiveQuery(() => db.songAttempts.where('songId').equals(songId).toArray(), [songId])
}

export function useMostMissedNotes(limit: number): MissedNote[] | undefined {
  return useLiveQuery(async () => mostMissedNotes(await db.songAttempts.toArray(), limit), [limit])
}

export function useTroubleMeasures(song: Song | undefined): TroubleMeasure[] | undefined {
  const songId = song?.id
  const measuresKey = song ? JSON.stringify(song.measures) : ''
  return useLiveQuery(async () => {
    if (!song || !songId) return []
    const attempts = await db.songAttempts.where('songId').equals(songId).toArray()
    return troubleMeasures(song, attempts)
  }, [songId, measuresKey])
}

export function useIntonation(songs: readonly Song[]): IntonationSpot[] | undefined {
  // Id list, not array identity, so a catalog rebuilt each render does not resubscribe.
  const catalogKey = songs.map((song) => song.id).join('\0')
  return useLiveQuery(async () => {
    const [attempts, stored] = await Promise.all([db.songAttempts.toArray(), db.userSongs.toArray()])
    return intonationByPlacement(attempts, withUserSongs(songs, stored))
  }, [catalogKey])
}
