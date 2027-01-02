import {
  analyzeSongHistory,
  isAlignedAttempt,
  type SongMasteryAnalysis,
} from '../../music/masteryAnalysis'
import type { Midi } from '../../music/pitch'
import type { NoteVerdict, PracticeMode } from '../../music/results'
import type { SongPlan } from '../../music/sections'
import type { Song } from '../../music/song'
import { analyzeRunBySection, smoothnessScore } from '../../music/songAnalysis'
import type { SongAttempt } from '../../store/db'
import {
  intonationByPlacement,
  songStats,
  type IntonationSpot,
  type SongStat,
} from '../../store/stats'

const MAX_FULL_SONG_RUNS = 12
const MAX_TROUBLE_NOTES = 5
const MIN_INTONATION_SAMPLES = 3
const MIN_INTONATION_CENTS = 8

export interface FullSongRunPoint {
  startedAt: number
  mode: PracticeMode
  accuracy: number
  smoothness: number
  roughSectionCount: number
  durationMs: number
}

export interface SongTroubleNote {
  midi: Midi
  wrong: number
  missed: number
  hesitations: number
  total: number
}

export type SongIntonationItem = IntonationSpot & { isOpen: boolean }

export interface SongDiagnostics {
  analysis: SongMasteryAnalysis
  stats: SongStat
  fullSongRuns: FullSongRunPoint[]
  latestFullVerdicts: Partial<Record<number, NoteVerdict>>
  troubleNotes: SongTroubleNote[]
  intonationSpots: SongIntonationItem[]
}

/** Builds per-song diagnostics from aligned attempts for the parent Song Analysis view. */
export function buildSongDiagnostics(
  song: Song,
  plan: SongPlan,
  attempts: readonly SongAttempt[],
): SongDiagnostics {
  const validAttempts = attempts
    .map((attempt, index) => ({ attempt, index }))
    .filter(({ attempt }) => attempt.songId === song.id && isAlignedAttempt(song, attempt))
    .sort((a, b) => a.attempt.startedAt - b.attempt.startedAt || a.index - b.index)
    .map(({ attempt }) => attempt)

  const analysis = analyzeSongHistory(song, plan, validAttempts)
  const stats = songStats(validAttempts)

  const wholeRuns = validAttempts.filter((a) => !a.measures)
  const fullSongRuns: FullSongRunPoint[] = wholeRuns.slice(-MAX_FULL_SONG_RUNS).map((a) => ({
    startedAt: a.startedAt,
    mode: a.mode,
    accuracy: a.accuracy,
    smoothness: smoothnessScore(a.results),
    roughSectionCount: analyzeRunBySection(song, plan, a.results).filter((s) => s.issueScore > 0)
      .length,
    durationMs: a.durationMs,
  }))

  const latestFullVerdicts: Partial<Record<number, NoteVerdict>> = {}
  const newestFull = wholeRuns.at(-1)
  if (newestFull) {
    for (const r of newestFull.results) {
      latestFullVerdicts[r.index] = r.verdict
    }
  }

  const troubleCounts = new Map<
    Midi,
    { wrong: number; missed: number; hesitations: number }
  >()
  for (const attempt of validAttempts) {
    for (const r of attempt.results) {
      if (r.verdict === 'wrong-note') {
        const entry = troubleCounts.get(r.expected) ?? { wrong: 0, missed: 0, hesitations: 0 }
        entry.wrong += 1
        troubleCounts.set(r.expected, entry)
      } else if (r.verdict === 'missed') {
        const entry = troubleCounts.get(r.expected) ?? { wrong: 0, missed: 0, hesitations: 0 }
        entry.missed += 1
        troubleCounts.set(r.expected, entry)
      } else if (r.wrongTries.length > 0) {
        const entry = troubleCounts.get(r.expected) ?? { wrong: 0, missed: 0, hesitations: 0 }
        entry.hesitations += 1
        troubleCounts.set(r.expected, entry)
      }
    }
  }

  const troubleNotes: SongTroubleNote[] = [...troubleCounts.entries()]
    .map(([noteMidi, tally]) => ({
      midi: noteMidi,
      wrong: tally.wrong,
      missed: tally.missed,
      hesitations: tally.hesitations,
      total: tally.wrong + tally.missed + tally.hesitations,
    }))
    .sort((a, b) => b.total - a.total || b.wrong - a.wrong || b.missed - a.missed || a.midi - b.midi)
    .slice(0, MAX_TROUBLE_NOTES)

  const intonationSpots: SongIntonationItem[] = intonationByPlacement(validAttempts, [song])
    .filter((s) => s.count >= MIN_INTONATION_SAMPLES && Math.abs(s.avgCents) >= MIN_INTONATION_CENTS)
    .map((s) => ({ ...s, isOpen: s.spot === 'open' }))

  return {
    analysis,
    stats,
    fullSongRuns,
    latestFullVerdicts,
    troubleNotes,
    intonationSpots,
  }
}
