import { describe, expect, it } from 'vitest'
import { midi } from '../../music/pitch'
import type { NoteResult } from '../../music/results'
import { buildSongPlan } from '../../music/sections'
import { playableNotes, type SongId } from '../../music/song'
import { BUILTIN_SONGS } from '../../songs/library'
import type { SongAttempt } from '../../store/db'
import { buildSongDiagnostics } from './songAnalysisView'

const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
const plan = buildSongPlan(twinkle)
const notes = playableNotes(twinkle)

function makeAttempt(
  startedAt: number,
  options: {
    songId?: SongId
    mode?: SongAttempt['mode']
    measures?: readonly [number, number]
    durationMs?: number
    customize?: (note: (typeof notes)[number], idx: number) => Partial<NoteResult>
  } = {},
): SongAttempt {
  const { songId = twinkle.id, mode = 'wait', measures, durationMs = 5000, customize } = options
  const slice = measures
    ? notes.filter((n) => n.measureIndex >= measures[0] && n.measureIndex <= measures[1])
    : notes
  const results: NoteResult[] = slice.map((n, idx) => ({
    index: n.index,
    expected: n.midi,
    played: n.midi,
    cents: 0,
    verdict: 'correct',
    wrongTries: [],
    ...(customize?.(n, idx) ?? {}),
  }))
  const correctCount = results.filter((r) => r.verdict === 'correct' && r.wrongTries.length === 0).length
  return {
    songId,
    startedAt,
    durationMs,
    mode,
    ...(measures ? { measures } : {}),
    results,
    accuracy: results.length > 0 ? correctCount / results.length : 1,
  }
}

describe('buildSongDiagnostics', () => {
  it('returns empty collections when there are 0 attempts', () => {
    const diag = buildSongDiagnostics(twinkle, plan, [])
    expect(diag.fullSongRuns).toEqual([])
    expect(diag.latestFullVerdicts).toEqual({})
    expect(diag.troubleNotes).toEqual([])
    expect(diag.intonationSpots).toEqual([])
    expect(diag.stats).toEqual({ attempts: 0, best: null, recent: null, trend: 'none' })
    expect(diag.analysis.fullSongRunCount).toBe(0)
    expect(diag.analysis.unlocked).toBe(false)
  })

  it('filters out stale MIDI-mismatched attempts and other songs', () => {
    const valid = makeAttempt(2000)
    const mismatched: SongAttempt = {
      ...makeAttempt(3000),
      results: [
        {
          index: 0,
          expected: midi(notes[0].midi + 2),
          played: midi(notes[0].midi + 2),
          cents: 25,
          verdict: 'wrong-note',
          wrongTries: [midi(notes[0].midi + 2)],
        },
      ],
      accuracy: 0,
    }
    const otherSong = makeAttempt(4000, { songId: 'lightly-row' as SongId })

    const diag = buildSongDiagnostics(twinkle, plan, [otherSong, mismatched, valid])
    expect(diag.fullSongRuns).toHaveLength(1)
    expect(diag.fullSongRuns[0].startedAt).toBe(2000)
    expect(diag.stats.attempts).toBe(1)
    expect(diag.analysis.fullSongRunCount).toBe(1)
    expect(diag.troubleNotes).toEqual([])
    expect(diag.intonationSpots).toEqual([])
    expect(diag.latestFullVerdicts[0]).toBe('correct')
  })

  it('produces chronological fullSongRuns capped at last 12 with smoothness, roughSectionCount, and newest verdicts', () => {
    const attempts: SongAttempt[] = []
    for (let i = 0; i < 15; i += 1) {
      attempts.push(
        makeAttempt(1000 + i * 100, {
          mode: i % 2 === 0 ? 'wait' : 'play-through',
          durationMs: 4000 + i * 100,
          customize: (n) => {
            if (i === 14 && n.index === 4) {
              return { played: midi(n.midi + 1), verdict: 'wrong-note', wrongTries: [midi(n.midi + 1)] }
            }
            if (i === 14 && n.index === 14) {
              return { verdict: 'out-of-tune', cents: 15 }
            }
            return {}
          },
        }),
      )
    }
    // Drill attempt should not appear in fullSongRuns or overwrite latestFullVerdicts
    attempts.push(
      makeAttempt(9999, {
        measures: [0, 1],
        mode: 'loop',
        customize: (n) => (n.index === 0 ? { verdict: 'missed', played: null, cents: null } : {}),
      }),
    )

    // Pass unsorted to verify chronological ordering
    const diag = buildSongDiagnostics(twinkle, plan, [...attempts].reverse())
    expect(diag.fullSongRuns).toHaveLength(12)
    expect(diag.fullSongRuns.map((r) => r.startedAt)).toEqual(
      Array.from({ length: 12 }, (_, idx) => 1000 + (idx + 3) * 100),
    )

    const newest = diag.fullSongRuns[11]
    expect(newest.startedAt).toBe(2400)
    expect(newest.mode).toBe('wait')
    expect(newest.durationMs).toBe(5400)
    expect(newest.accuracy).toBeCloseTo(40 / 42)
    expect(newest.smoothness).toBeCloseTo(40.5 / 42)
    expect(newest.roughSectionCount).toBe(2)

    expect(diag.latestFullVerdicts[0]).toBe('correct')
    expect(diag.latestFullVerdicts[4]).toBe('wrong-note')
    expect(diag.latestFullVerdicts[14]).toBe('out-of-tune')
    expect(Object.keys(diag.latestFullVerdicts)).toHaveLength(notes.length)
  })

  it('ranks troubleNotes by total descending including wait-mode hesitations and caps at 5', () => {
    const attempt = makeAttempt(1000, {
      customize: (n) => {
        // E5 (index 2,3,6): 2 wrong + 1 hesitation = 3
        if (n.index === 2 || n.index === 3) {
          return { played: midi(n.midi + 1), verdict: 'wrong-note', wrongTries: [midi(n.midi + 1)] }
        }
        if (n.index === 6) {
          return { verdict: 'correct', wrongTries: [midi(n.midi - 1)] }
        }
        // D5 (index 7,8,16,17): 2 missed + 2 hesitations = 4
        if (n.index === 7 || n.index === 8) {
          return { played: null, cents: null, verdict: 'missed' }
        }
        if (n.index === 16 || n.index === 17) {
          return { verdict: 'correct', wrongTries: [midi(n.midi + 1)] }
        }
        // C#5 (index 9,10): 2 hesitations = 2
        if (n.index === 9 || n.index === 10) {
          return { verdict: 'correct', wrongTries: [midi(n.midi - 1)] }
        }
        // F#5 (index 4): 1 wrong = 1
        if (n.index === 4) {
          return { played: midi(n.midi + 1), verdict: 'wrong-note', wrongTries: [midi(n.midi + 1)] }
        }
        // B4 (index 11): 1 missed = 1
        if (n.index === 11) {
          return { played: null, cents: null, verdict: 'missed' }
        }
        // A4 (index 0): 1 hesitation = 1 (6th note, should be dropped by top-5 cap)
        if (n.index === 0) {
          return { verdict: 'correct', wrongTries: [midi(n.midi + 2)] }
        }
        return {}
      },
    })

    const diag = buildSongDiagnostics(twinkle, plan, [attempt])
    expect(diag.troubleNotes).toHaveLength(5)
    expect(diag.troubleNotes[0]).toEqual({ midi: 74, wrong: 0, missed: 2, hesitations: 2, total: 4 })
    expect(diag.troubleNotes[1]).toEqual({ midi: 76, wrong: 2, missed: 0, hesitations: 1, total: 3 })
    expect(diag.troubleNotes[2]).toEqual({ midi: 73, wrong: 0, missed: 0, hesitations: 2, total: 2 })
    expect(diag.troubleNotes[3]).toEqual({ midi: 78, wrong: 1, missed: 0, hesitations: 0, total: 1 })
    expect(diag.troubleNotes[4]).toEqual({ midi: 71, wrong: 0, missed: 1, hesitations: 0, total: 1 })
  })

  it('includes both fingered and open-string intonationSpots with count >= 3 and |avgCents| >= 8', () => {
    const attempt = makeAttempt(1000, {
      customize: (n) => {
        // Open A string (index 0,1,13): 3+ samples, avg -12 cents -> included (isOpen: true)
        if (n.index === 0 || n.index === 1 || n.index === 13) return { cents: -12 }
        // F#5 (E string finger 1, index 4,5,32,33): 4 samples, avg +10 cents -> included (isOpen: false)
        if (n.index === 4 || n.index === 5 || n.index === 32 || n.index === 33) return { cents: 10 }
        // C#5 (A string high2, index 9,10): only 2 samples at +20 cents -> excluded (count < 3)
        if (n.index === 9 || n.index === 10) return { cents: 20 }
        // Wait: ensure other A4/F#5/C#5 notes have null cents so averages match cleanly
        if (n.midi === 69 || n.midi === 78 || n.midi === 73) return { cents: null }
        // B4 (A string finger 1): avg +5 cents -> excluded (|avgCents| < 8)
        if (n.midi === 71) return { cents: 5 }
        return { cents: 0 }
      },
    })

    const diag = buildSongDiagnostics(twinkle, plan, [attempt])
    expect(diag.intonationSpots).toEqual([
      { string: 'A', spot: 'open', avgCents: -12, count: 3, isOpen: true },
      { string: 'E', spot: '1', avgCents: 10, count: 4, isOpen: false },
    ])
  })
})
