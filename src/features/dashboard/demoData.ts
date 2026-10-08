import { midi, midiOf, parsePitch, pitchText, type Midi } from '../../music/pitch'
import type { NoteResult, NoteVerdict } from '../../music/results'
import { SKILLS } from '../../music/skills'
import { playableNotes, type Song } from '../../music/song'
import { primaryPlacement } from '../../music/violin'
import { BUILTIN_SONGS } from '../../songs/library'
import {
  db,
  type CardMode,
  type NoteCard,
  type PracticeSession,
  type SongAttempt,
} from '../../store/db'

const GAPS = new Set([5, 9, 10, 16, 22])

function at(now: number, daysAgo: number, hour: number): number {
  const date = new Date(now)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysAgo, hour, 10, 0, 0).getTime()
}

function builtin(id: string): Song {
  const song = BUILTIN_SONGS.find((item) => item.id === id)
  if (!song) throw new Error(`Missing built-in song ${id}`)
  return song
}

function grade(song: Song, extraWrong: boolean): { results: NoteResult[]; accuracy: number } {
  let good = 0
  const results: NoteResult[] = []
  for (const note of playableNotes(song)) {
    const place = primaryPlacement(note.midi)
    let verdict: NoteVerdict = 'correct'
    let cents = 2
    let played: Midi = note.midi
    if (place?.spot.id === 'high2') {
      verdict = 'out-of-tune'
      cents = 18
    } else if (pitchText(note.pitch) === 'B4' || (extraWrong && note.index % 2 === 0)) {
      verdict = 'wrong-note'
      cents = 0
      played = midi(note.midi + 1)
    }
    if (verdict === 'correct') good += 1
    results.push({
      index: note.index,
      expected: note.midi,
      played,
      cents,
      verdict,
      wrongTries: [],
    })
  }
  return { results, accuracy: results.length === 0 ? 0 : good / results.length }
}

function buildSessions(now: number): PracticeSession[] {
  const sessions: PracticeSession[] = []
  const kinds = ['song', 'game', 'explore'] as const
  for (let ago = 0; ago < 28; ago += 1) {
    if (GAPS.has(ago)) continue
    const minutes = 6 + ((ago * 3) % 17)
    const startedAt = at(now, ago, 16)
    sessions.push({
      kind: kinds[ago % kinds.length],
      startedAt,
      endedAt: startedAt + minutes * 60_000,
      detail: kinds[ago % kinds.length] === 'song' ? 'twinkle' : 'name',
      score: 0.8,
    })
    if (ago % 4 === 0) {
      const earlier = at(now, ago, 9)
      sessions.push({
        kind: 'game',
        startedAt: earlier,
        endedAt: earlier + 4 * 60_000,
        detail: 'find',
        score: 0.7,
      })
    }
  }
  return sessions
}

function buildAttempts(now: number): SongAttempt[] {
  const twinkle = builtin('twinkle')
  const lightly = builtin('lightly-row')
  const attempts: SongAttempt[] = []
  for (let i = 0; i < 6; i += 1) {
    const when = at(now, 5 - i, 16)
    const twinkleGrade = grade(twinkle, i < 3)
    const lightlyGrade = grade(lightly, i >= 3)
    attempts.push(
      {
        songId: twinkle.id,
        startedAt: when,
        durationMs: 4 * 60_000,
        mode: 'play-through',
        results: twinkleGrade.results,
        accuracy: twinkleGrade.accuracy,
      },
      {
        songId: lightly.id,
        startedAt: when + 60_000,
        durationMs: 3 * 60_000,
        mode: 'play-through',
        results: lightlyGrade.results,
        accuracy: lightlyGrade.accuracy,
      },
    )
  }
  return attempts
}

function card(mode: CardMode, note: Midi, box: number, now: number): NoteCard {
  return {
    key: `${mode}:${note}`,
    mode,
    midi: note,
    box,
    dueAt: now - 60_000,
    correct: box,
    wrong: 0,
    lastSeenAt: now - 60_000,
  }
}

function buildCards(now: number): NoteCard[] {
  const cards: NoteCard[] = []
  for (const skill of SKILLS) {
    if (skill.id !== 'open-a-e' && skill.id !== 'a-string-high2' && skill.id !== 'e-string-high2') continue
    const boxes: Record<CardMode, number> =
      skill.id === 'open-a-e' ? { name: 4, find: 3, play: 2 } : { name: 2, find: 1, play: 1 }
    for (const spelled of skill.notes) {
      const note = midiOf(parsePitch(spelled))
      cards.push(card('name', note, boxes.name, now))
      cards.push(card('find', note, boxes.find, now))
      cards.push(card('play', note, boxes.play, now))
    }
  }
  return cards
}

/** Clears practice rows, then writes the sample. A second click replaces the sample instead of stacking it. */
export async function seedDemoData(now = Date.now()): Promise<void> {
  const sessions = buildSessions(now)
  const attempts = buildAttempts(now)
  const cards = buildCards(now)
  await db.transaction('rw', db.sessions, db.songAttempts, db.noteCards, async () => {
    await db.sessions.clear()
    await db.songAttempts.clear()
    await db.noteCards.clear()
    await db.sessions.bulkAdd(sessions)
    await db.songAttempts.bulkAdd(attempts)
    await db.noteCards.bulkAdd(cards)
  })
}
