import { afterEach, describe, expect, it } from 'vitest'
import { midi, type Midi } from '../music/pitch'
import { ViolinDb, type CardMode, type NoteCard } from './db'
import { loadCards, newCard, pickNextCard, recordAnswer, reviewCard } from './leitner'

const opened: ViolinDb[] = []

function freshDb(): ViolinDb {
  const database = new ViolinDb(`test-${Math.random().toString(36).slice(2)}`)
  opened.push(database)
  return database
}

afterEach(() => {
  for (const database of opened) database.close()
  opened.length = 0
})

function card(mode: CardMode, note: number, box: number, dueAt: number): NoteCard {
  return {
    key: `${mode}:${note}`,
    mode,
    midi: midi(note),
    box,
    dueAt,
    correct: box,
    wrong: 0,
    lastSeenAt: 1,
  }
}

describe('leitner cards', () => {
  it('starts a card in box 1, due immediately, never reviewed', () => {
    expect(newCard('name', midi(69), 50)).toEqual({
      key: 'name:69',
      mode: 'name',
      midi: 69,
      box: 1,
      dueAt: 50,
      correct: 0,
      wrong: 0,
      lastSeenAt: 0,
    })
  })

  it('moves a correct answer up a box and schedules the next gap', () => {
    const original = newCard('find', midi(60), 50)
    expect(reviewCard(original, true, 50)).toEqual({
      key: 'find:60',
      mode: 'find',
      midi: 60,
      box: 2,
      dueAt: 50 + 600_000,
      correct: 1,
      wrong: 0,
      lastSeenAt: 50,
    })
    expect(original.box).toBe(1)

    const day = 86_400_000
    const mastered = reviewCard(card('play', 64, 5, 0), true, 1_000_000)
    expect(mastered.box).toBe(5)
    expect(mastered.dueAt).toBe(1_000_000 + 7 * day)
    expect(mastered.correct).toBe(6)
  })

  it('drops a miss back to box 1, due now', () => {
    expect(reviewCard(card('name', 64, 4, 9_000), false, 5_000)).toEqual({
      key: 'name:64',
      mode: 'name',
      midi: 64,
      box: 1,
      dueAt: 5_000,
      correct: 4,
      wrong: 1,
      lastSeenAt: 5_000,
    })
  })
})

describe('pickNextCard', () => {
  const now = 10_000
  const due = [
    card('name', 60, 1, 0),
    card('name', 62, 2, 0),
    card('play', 60, 1, 0),
  ]

  it('returns null for an empty pool and keeps the only note even when it was just asked', () => {
    expect(
      pickNextCard({ mode: 'name', midis: [], cards: [], now, lastMidi: null, random: () => 0 }),
    ).toBeNull()
    expect(
      pickNextCard({
        mode: 'name',
        midis: [midi(60), midi(60)],
        cards: [],
        now,
        lastMidi: midi(60),
        random: () => 0,
      }),
    ).toBe(60)
  })

  it('introduces an unseen note ahead of a due card when the roll lands on it', () => {
    const midis: Midi[] = [midi(60), midi(62), midi(64)]
    const input = { mode: 'name' as const, midis, cards: due, now, lastMidi: null, random: () => 0 }
    expect(pickNextCard(input)).toBe(64)
    expect(pickNextCard({ ...input, random: () => 0.5 })).toBe(60)
    expect(pickNextCard({ ...input, random: () => 0.99 })).toBe(62)
  })

  it('does not repeat the previous note while another choice exists', () => {
    const midis: Midi[] = [midi(60), midi(62), midi(64)]
    expect(
      pickNextCard({ mode: 'name', midis, cards: due, now, lastMidi: midi(64), random: () => 0 }),
    ).toBe(60)
  })

  it('skips a card that is not due yet while an unseen note is waiting', () => {
    expect(
      pickNextCard({
        mode: 'name',
        midis: [midi(60), midi(62)],
        cards: [card('name', 60, 5, 99_999)],
        now,
        lastMidi: null,
        random: () => 0.99,
      }),
    ).toBe(62)
  })

  it('falls back to the lower box when nothing is due', () => {
    const cards = [card('name', 60, 5, 99_999), card('name', 62, 1, 99_999)]
    expect(
      pickNextCard({
        mode: 'name',
        midis: [midi(60), midi(62)],
        cards,
        now,
        lastMidi: null,
        random: () => 0,
      }),
    ).toBe(62)
    expect(
      pickNextCard({
        mode: 'name',
        midis: [midi(60), midi(62)],
        cards,
        now,
        lastMidi: midi(62),
        random: () => 0,
      }),
    ).toBe(60)
  })

  it('treats a card from another mode as unseen', () => {
    expect(
      pickNextCard({
        mode: 'play',
        midis: [midi(60), midi(62)],
        cards: [card('name', 62, 1, 0)],
        now,
        lastMidi: null,
        random: () => 0,
      }),
    ).toBe(60)
  })
})

describe('leitner db', () => {
  it('stores the first answer and the review after it', async () => {
    const database = freshDb()
    const first = await recordAnswer('name', midi(69), true, 1_000_000, database)
    expect(first).toEqual({
      key: 'name:69',
      mode: 'name',
      midi: 69,
      box: 2,
      dueAt: 1_000_000 + 600_000,
      correct: 1,
      wrong: 0,
      lastSeenAt: 1_000_000,
    })
    expect(await database.noteCards.get('name:69')).toEqual(first)

    const second = await recordAnswer('name', midi(69), false, 2_000_000, database)
    expect(second.box).toBe(1)
    expect(second.wrong).toBe(1)
    expect(second.dueAt).toBe(2_000_000)
    expect(await loadCards('name', [midi(69), midi(71)], database)).toEqual([second])
    expect(await loadCards('find', [midi(69)], database)).toEqual([])
    expect(await loadCards('name', [], database)).toEqual([])
  })
})
