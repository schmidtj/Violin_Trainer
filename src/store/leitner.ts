import { db, type CardMode, type NoteCard, type ViolinDb } from './db'
import type { Midi } from '../music/pitch'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** Index is the box. Slot 0 is unused so box 1 reads `DUE_AFTER_MS[1]`. */
const DUE_AFTER_MS = [0, 0, 10 * MINUTE, DAY, 3 * DAY, 7 * DAY]

/** One step heavier than a due box-1 card, so a new note shows up without blocking review. */
const UNSEEN_WEIGHT = 6

export function cardKey(mode: CardMode, note: Midi): string {
  return `${mode}:${note}`
}

export function newCard(mode: CardMode, note: Midi, now: number): NoteCard {
  return {
    key: cardKey(mode, note),
    mode,
    midi: note,
    box: 1,
    dueAt: now,
    correct: 0,
    wrong: 0,
    lastSeenAt: 0,
  }
}

export function reviewCard(card: NoteCard, correct: boolean, now: number): NoteCard {
  const box = correct ? Math.min(5, Math.max(card.box, 1) + 1) : 1
  return {
    ...card,
    box,
    dueAt: now + (DUE_AFTER_MS[box] ?? 0),
    correct: card.correct + (correct ? 1 : 0),
    wrong: card.wrong + (correct ? 0 : 1),
    lastSeenAt: now,
  }
}

export interface PickNextCardInput {
  mode: CardMode
  midis: readonly Midi[]
  cards: readonly NoteCard[]
  now: number
  lastMidi: Midi | null
  random: () => number
}

interface Candidate {
  midi: Midi
  weight: number
  urgent: boolean
}

function boxWeight(box: number): number {
  return Math.max(1, 6 - box)
}

function uniqueMidis(midis: readonly Midi[]): Midi[] {
  const seen = new Set<number>()
  const notes: Midi[] = []
  for (const note of midis) {
    if (seen.has(note)) continue
    seen.add(note)
    notes.push(note)
  }
  return notes
}

function pickWeighted(pool: readonly Candidate[], random: () => number): Midi {
  const ordered = [...pool].sort((a, b) => b.weight - a.weight || a.midi - b.midi)
  const total = ordered.reduce((sum, candidate) => sum + candidate.weight, 0)
  let roll = random() * total
  for (const candidate of ordered) {
    roll -= candidate.weight
    if (roll < 0) return candidate.midi
  }
  return ordered[ordered.length - 1].midi
}

/** Midi to quiz, or null when `midis` is empty. */
export function pickNextCard(input: PickNextCardInput): Midi | null {
  const byMidi = new Map<number, NoteCard>()
  for (const card of input.cards) {
    if (card.mode === input.mode) byMidi.set(card.midi, card)
  }

  const notes = uniqueMidis(input.midis)
  const available =
    notes.length > 1 && input.lastMidi !== null ? notes.filter((note) => note !== input.lastMidi) : notes
  if (available.length === 0) return null

  const candidates: Candidate[] = available.map((note) => {
    const card = byMidi.get(note)
    const unseen = card === undefined
    return {
      midi: note,
      weight: unseen ? UNSEEN_WEIGHT : boxWeight(card.box),
      urgent: unseen || card.dueAt <= input.now,
    }
  })

  const urgent = candidates.filter((candidate) => candidate.urgent)
  return pickWeighted(urgent.length > 0 ? urgent : candidates, input.random)
}

export async function loadCards(
  mode: CardMode,
  notes: readonly Midi[],
  database: ViolinDb = db,
): Promise<NoteCard[]> {
  if (notes.length === 0) return []
  const rows = await database.noteCards.bulkGet(notes.map((note) => cardKey(mode, note)))
  return rows.filter((row): row is NoteCard => row !== undefined)
}

export async function recordAnswer(
  mode: CardMode,
  note: Midi,
  correct: boolean,
  now = Date.now(),
  database: ViolinDb = db,
): Promise<NoteCard> {
  const existing = (await database.noteCards.get(cardKey(mode, note))) ?? newCard(mode, note, now)
  const updated = reviewCard(existing, correct, now)
  await database.noteCards.put(updated)
  return updated
}
