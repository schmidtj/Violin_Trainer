import { afterEach, describe, expect, it } from 'vitest'
import { midi } from '../../music/pitch'
import type { SkillId } from '../../music/skills'
import { FINGER_SPOTS, type FingerSpot, type SpotId } from '../../music/violin'
import { ViolinDb, type CardMode, type NoteCard } from '../../store/db'
import {
  accidentalChoices,
  cheer,
  findMarks,
  judgeFind,
  judgeName,
  judgePlay,
  knownInBox,
  learnedOptionalSpots,
  nameMarks,
  nextQuestion,
  playMarks,
  reduceRound,
  roundPraise,
  spokenName,
  spotEnabled,
  starsFor,
  type Question,
  type RoundState,
} from './round'

const opened: ViolinDb[] = []

function freshDb(): ViolinDb {
  const database = new ViolinDb(`games-${Math.random().toString(36).slice(2)}`)
  opened.push(database)
  return database
}

afterEach(() => {
  for (const database of opened) database.close()
  opened.length = 0
})

function question(note: number, spelling: string): Question {
  return { midi: midi(note), spelling }
}

function finger(id: SpotId): FingerSpot {
  const found = FINGER_SPOTS.find((spot) => spot.id === id)
  if (!found) throw new Error(`missing spot ${id}`)
  return found
}

function card(mode: CardMode, note: number, box: number): NoteCard {
  return {
    key: `${mode}:${note}`,
    mode,
    midi: midi(note),
    box,
    dueAt: 0,
    correct: 0,
    wrong: 0,
    lastSeenAt: 0,
  }
}

const a = question(69, 'A4')
const b = question(71, 'B4')
const csharp = question(73, 'C#5')
const e = question(76, 'E5')

describe('round engine', () => {
  it('starts on the first question and ignores events that are not an answer', () => {
    const asking = reduceRound({ status: 'idle' }, { type: 'ask', question: a })
    expect(asking).toEqual({
      status: 'asking',
      index: 0,
      question: a,
      score: 0,
      streak: 0,
      bestStreak: 0,
      misses: [],
    })
    expect(reduceRound(asking, { type: 'ask', question: b })).toBe(asking)
    expect(reduceRound(asking, { type: 'next', question: b })).toBe(asking)
    expect(reduceRound(asking, { type: 'again' })).toBe(asking)
    expect(reduceRound({ status: 'idle' }, { type: 'answer', correct: true })).toEqual({ status: 'idle' })
  })

  it('scores right and wrong answers, keeps one miss, and ends when the deck runs out', () => {
    let state = reduceRound({ status: 'idle' }, { type: 'ask', question: a })
    state = reduceRound(state, { type: 'answer', correct: true })
    expect(state).toEqual({
      status: 'feedback',
      index: 0,
      question: a,
      correct: true,
      score: 1,
      streak: 1,
      bestStreak: 1,
      misses: [],
    })
    expect(reduceRound(state, { type: 'answer', correct: false })).toBe(state)

    state = reduceRound(state, { type: 'next', question: b })
    state = reduceRound(state, { type: 'answer', correct: false })
    state = reduceRound(state, { type: 'next', question: b })
    state = reduceRound(state, { type: 'answer', correct: false })
    state = reduceRound(state, { type: 'next', question: null })
    expect(state).toEqual({
      status: 'done',
      score: 1,
      streak: 0,
      bestStreak: 1,
      misses: [b],
      total: 3,
    })
    expect(reduceRound(state, { type: 'again' })).toEqual({ status: 'idle' })
  })

  it('finishes a round of 10 and does not ask an 11th note', () => {
    const questions = [
      question(69, 'A4'),
      question(71, 'B4'),
      question(73, 'C#5'),
      question(74, 'D5'),
      question(76, 'E5'),
      question(78, 'F#5'),
      question(80, 'G#5'),
      question(81, 'A5'),
      question(62, 'D4'),
      question(64, 'E4'),
    ]
    const correct = [true, true, false, true, true, true, true, true, true, true]
    let state: RoundState = { status: 'idle' }
    state = reduceRound(state, { type: 'ask', question: questions[0] })
    correct.forEach((ok, index) => {
      state = reduceRound(state, { type: 'answer', correct: ok })
      const upcoming = questions[index + 1] ?? question(99, 'nope')
      state = reduceRound(state, { type: 'next', question: upcoming })
    })
    expect(state).toEqual({
      status: 'done',
      score: 9,
      streak: 7,
      bestStreak: 7,
      misses: [csharp],
      total: 10,
    })
  })

  it('turns a score into stars and a spoken name', () => {
    expect(starsFor(10, 10)).toBe(3)
    expect(starsFor(9, 10)).toBe(3)
    expect(starsFor(8, 10)).toBe(2)
    expect(starsFor(7, 10)).toBe(2)
    expect(starsFor(4, 10)).toBe(1)
    expect(starsFor(3, 10)).toBe(0)
    expect(starsFor(0, 0)).toBe(0)
    expect(spokenName('C#5')).toBe('C sharp')
    expect(spokenName('Bb3')).toBe('B flat')
    expect(spokenName('A4')).toBe('A')
    expect(cheer(1)).toBe('Yes!')
    expect(cheer(2)).toBe('Nice!')
    expect(cheer(3)).toBe("You're on a roll!")
    expect(cheer(5)).toBe('Superstar!')
    expect(roundPraise(3)).toBe('You really know these notes!')
    expect(roundPraise(0)).toBe('Good start. These notes want another turn.')
  })
})

describe('how a question is answered', () => {
  it('accepts the exact letter and accidental', () => {
    expect(judgeName(csharp, { step: 'C', alter: 1 })).toBe(true)
    expect(judgeName(csharp, { step: 'C', alter: 0 })).toBe(false)
    expect(judgeName(csharp, { step: 'D', alter: 1 })).toBe(false)
    expect(judgeName(question(58, 'Bb3'), { step: 'B', alter: -1 })).toBe(true)
    expect(judgeName(question(58, 'Bb3'), { step: 'B', alter: 0 })).toBe(false)
    expect(judgeName(a, { step: 'A', alter: 0 })).toBe(true)
  })

  it('accepts every fingering that sounds the note', () => {
    expect(judgeFind(e, { string: 'E', spot: finger('open') })).toBe(true)
    expect(judgeFind(e, { string: 'A', spot: finger('4') })).toBe(true)
    expect(judgeFind(e, { string: 'A', spot: finger('open') })).toBe(false)
    expect(judgeFind(a, { string: 'A', spot: finger('open') })).toBe(true)
  })

  it('treats the same pitch class in another octave as the right note', () => {
    expect(judgePlay(a, { midi: midi(69), cents: 0 })).toBe(true)
    expect(judgePlay(a, { midi: midi(81), cents: 40 })).toBe(true)
    expect(judgePlay(a, { midi: midi(57), cents: -30 })).toBe(true)
    expect(judgePlay(a, { midi: midi(70), cents: 0 })).toBe(false)
  })

  it('marks the home spot, and the spot she played when that was a different one', () => {
    expect(nameMarks(csharp, null, 'wrong')).toEqual([{ string: 'A', spot: 'high2', tone: 'good' }])
    expect(nameMarks(e, { step: 'E', alter: 0 }, 'correct')).toEqual([])
    expect(findMarks(e, { string: 'A', spot: finger('4') }, 'correct')).toEqual([
      { string: 'A', spot: '4', tone: 'good' },
    ])
    expect(findMarks(e, { string: 'D', spot: finger('open') }, 'wrong')).toEqual([
      { string: 'E', spot: 'open', tone: 'good' },
      { string: 'D', spot: 'open', tone: 'oops' },
    ])
    expect(playMarks(a, { midi: midi(62), cents: 15 }, 'wrong')).toEqual([
      { string: 'A', spot: 'open', tone: 'good' },
      { string: 'D', spot: 'open', tone: 'oops' },
    ])
    expect(playMarks(a, { midi: midi(69), cents: 40 }, 'correct')).toEqual([])
  })

  it('shows sharp and flat toggles only when those accidentals are unlocked', () => {
    expect(accidentalChoices(['open-a-e'])).toEqual({ sharp: false, flat: false })
    expect(accidentalChoices(['a-string-high2'])).toEqual({ sharp: true, flat: false })
    expect(accidentalChoices(['low2-d-g'])).toEqual({ sharp: false, flat: true })
    expect(accidentalChoices(['a-string-high2', 'low2-d-g'])).toEqual({ sharp: true, flat: true })
  })

  it('keeps low 1 and high 3 dim until a learned note uses them', () => {
    const early: SkillId[] = ['open-a-e']
    const withLow1: SkillId[] = ['open-a-e', 'low1']
    expect([...learnedOptionalSpots(early)].sort()).toEqual([])
    expect([...learnedOptionalSpots(withLow1)].sort()).toEqual(['low1'])
    expect(spotEnabled(learnedOptionalSpots(early), 'low1')).toBe(false)
    expect(spotEnabled(learnedOptionalSpots(early), 'high3')).toBe(false)
    expect(spotEnabled(learnedOptionalSpots(early), '1')).toBe(true)
    expect(spotEnabled(learnedOptionalSpots(withLow1), 'low1')).toBe(true)
    expect(spotEnabled(learnedOptionalSpots(withLow1), 'high3')).toBe(false)
  })
})

describe('question choice', () => {
  it('uses the skill spelling and counts only cards in box 3 as known', async () => {
    const database = freshDb()
    const skills: SkillId[] = ['low2-d-g']
    expect(await nextQuestion('find', skills, null, () => 0, database)).toEqual({
      midi: midi(58),
      spelling: 'Bb3',
    })

    const started: SkillId[] = ['open-a-e', 'a-string-high2', 'e-string-high2']
    await database.noteCards.bulkPut([card('name', 69, 3), card('name', 71, 2), card('find', 69, 5)])
    expect(await knownInBox('name', started, database)).toEqual({ known: 1, total: 8 })
    expect(await knownInBox('find', started, database)).toEqual({ known: 1, total: 8 })
    expect(await knownInBox('play', started, database)).toEqual({ known: 0, total: 8 })
    expect(await nextQuestion('name', started, null, () => 0, database)).toEqual({
      midi: midi(73),
      spelling: 'C#5',
    })
  })
})
