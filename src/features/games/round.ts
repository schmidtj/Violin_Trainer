import type { FingerMark } from '../../components/Fingerboard'
import type { Alter, Midi, Step } from '../../music/pitch'
import { midiOf, parsePitch } from '../../music/pitch'
import type { SkillId } from '../../music/skills'
import { notesForSkills } from '../../music/skills'
import { STRINGS, placementsFor, placementMidi, primaryPlacement, type Placement, type SpotId, type ViolinString } from '../../music/violin'
import { db, type CardMode, type ViolinDb } from '../../store/db'
import { loadCards, pickNextCard } from '../../store/leitner'

export const ROUND_SIZE = 10

/** Picker counts box 3 as "known" for every game. Play mastery elsewhere uses box 2. */
export const KNOW_BOX = 3

export interface Question {
  midi: Midi
  /** Skill spelling such as `C#5` or `Bb3`, not a freshly spelled midi. */
  spelling: string
}

export interface NamePick {
  step: Step
  alter: Alter
}

export interface PlayPick {
  midi: Midi
  cents: number
}

export type Verdict = 'correct' | 'wrong'

interface RoundBase {
  index: number
  question: Question
  score: number
  streak: number
  bestStreak: number
  misses: Question[]
}

export type RoundState =
  | { status: 'idle' }
  | (RoundBase & { status: 'asking' })
  | (RoundBase & { status: 'feedback'; correct: boolean })
  | {
      status: 'done'
      score: number
      streak: number
      bestStreak: number
      misses: Question[]
      total: number
    }

export type RoundEvent =
  | { type: 'ask'; question: Question }
  | { type: 'answer'; correct: boolean }
  | { type: 'next'; question: Question | null }
  | { type: 'again' }

export const IDLE_ROUND: RoundState = { status: 'idle' }

function startRound(question: Question): RoundState {
  return {
    status: 'asking',
    index: 0,
    question,
    score: 0,
    streak: 0,
    bestStreak: 0,
    misses: [],
  }
}

function rememberMiss(misses: readonly Question[], question: Question): Question[] {
  if (misses.some((miss) => miss.midi === question.midi)) return [...misses]
  return [...misses, question]
}

function applyAnswer(state: RoundBase, correct: boolean): RoundState {
  const streak = correct ? state.streak + 1 : 0
  return {
    status: 'feedback',
    index: state.index,
    question: state.question,
    correct,
    score: state.score + (correct ? 1 : 0),
    streak,
    bestStreak: Math.max(state.bestStreak, streak),
    misses: correct ? state.misses : rememberMiss(state.misses, state.question),
  }
}

function advance(state: RoundBase, question: Question | null): RoundState {
  const answered = state.index + 1
  if (question === null || answered >= ROUND_SIZE) {
    return {
      status: 'done',
      score: state.score,
      streak: state.streak,
      bestStreak: state.bestStreak,
      misses: state.misses,
      total: answered,
    }
  }
  return {
    status: 'asking',
    index: answered,
    question,
    score: state.score,
    streak: state.streak,
    bestStreak: state.bestStreak,
    misses: state.misses,
  }
}

export function reduceRound(state: RoundState, event: RoundEvent): RoundState {
  switch (state.status) {
    case 'idle':
      return event.type === 'ask' ? startRound(event.question) : state
    case 'asking':
      return event.type === 'answer' ? applyAnswer(state, event.correct) : state
    case 'feedback':
      return event.type === 'next' ? advance(state, event.question) : state
    case 'done':
      return event.type === 'again' ? IDLE_ROUND : state
    default: {
      const neverState: never = state
      return neverState
    }
  }
}

export function starsFor(score: number, total: number): 0 | 1 | 2 | 3 {
  if (total <= 0) return 0
  const ratio = score / total
  if (ratio >= 0.9) return 3
  if (ratio >= 0.7) return 2
  if (ratio >= 0.4) return 1
  return 0
}

export function cheer(streak: number): string {
  if (streak >= 5) return 'Superstar!'
  if (streak >= 3) return "You're on a roll!"
  if (streak >= 2) return 'Nice!'
  return 'Yes!'
}

export function roundPraise(stars: 0 | 1 | 2 | 3): string {
  if (stars === 3) return 'You really know these notes!'
  if (stars === 2) return 'Nice practicing!'
  if (stars === 1) return 'Good try. A few notes want another look.'
  return 'Good start. These notes want another turn.'
}

export function spokenName(spelling: string): string {
  const pitch = parsePitch(spelling)
  if (pitch.alter === 1) return `${pitch.step} sharp`
  if (pitch.alter === -1) return `${pitch.step} flat`
  return pitch.step
}

export function judgeName(question: Question, pick: NamePick): boolean {
  const pitch = parsePitch(question.spelling)
  return pitch.step === pick.step && pitch.alter === pick.alter
}

export function judgeFind(question: Question, placement: Placement): boolean {
  return placementMidi(placement) === midiOf(parsePitch(question.spelling))
}

/** Same pitch class in any octave counts. Open E and a high E are one note. */
export function judgePlay(question: Question, pick: PlayPick): boolean {
  const target = midiOf(parsePitch(question.spelling))
  return ((pick.midi - target) % 12 + 12) % 12 === 0
}

function homeMark(question: Question): FingerMark | null {
  const home = primaryPlacement(midiOf(parsePitch(question.spelling)))
  if (!home) return null
  return { string: home.string, spot: home.spot.id, tone: 'good' }
}

function comparisonMarks(question: Question, played: Placement | null): FingerMark[] {
  const home = homeMark(question)
  const marks: FingerMark[] = []
  if (home) marks.push(home)
  if (played && (!home || played.string !== home.string || played.spot.id !== home.spot)) {
    marks.push({ string: played.string, spot: played.spot.id, tone: 'oops' })
  }
  return marks
}

export function nameMarks(question: Question, pick: NamePick | null, verdict: Verdict | null): FingerMark[] {
  void pick
  if (verdict !== 'wrong') return []
  return comparisonMarks(question, null)
}

export function findMarks(question: Question, pick: Placement | null, verdict: Verdict | null): FingerMark[] {
  if (verdict === 'correct' && pick) return [{ string: pick.string, spot: pick.spot.id, tone: 'good' }]
  if (verdict === 'wrong') return comparisonMarks(question, pick)
  return []
}

export function playMarks(question: Question, pick: PlayPick | null, verdict: Verdict | null): FingerMark[] {
  if (verdict !== 'wrong') return []
  const played = pick ? (primaryPlacement(pick.midi) ?? null) : null
  return comparisonMarks(question, played)
}

/**
 * Low 1 and high 3 stay dim until a learned note uses them.
 * Every other spot stays tappable, so a wrong finger is a real miss.
 */
const OPTIONAL_SPOTS = new Set<SpotId>(['low1', 'high3'])

export function learnedOptionalSpots(skills: readonly SkillId[]): Set<SpotId> {
  const learned = new Set<SpotId>()
  for (const text of notesForSkills(skills)) {
    for (const place of placementsFor(midiOf(parsePitch(text)))) {
      if (OPTIONAL_SPOTS.has(place.spot.id)) learned.add(place.spot.id)
    }
  }
  return learned
}

export function spotEnabled(learned: ReadonlySet<SpotId>, spot: SpotId): boolean {
  if (!OPTIONAL_SPOTS.has(spot)) return true
  return learned.has(spot)
}

export function enabledFor(skills: readonly SkillId[]): (string: ViolinString, spot: SpotId) => boolean {
  const learned = learnedOptionalSpots(skills)
  return (string, spot) => STRINGS.includes(string) && spotEnabled(learned, spot)
}

export function spellingsFor(skills: readonly SkillId[]): Map<Midi, string> {
  const map = new Map<Midi, string>()
  for (const text of notesForSkills(skills)) {
    const note = midiOf(parsePitch(text))
    if (!map.has(note)) map.set(note, text)
  }
  return map
}

export function accidentalChoices(skills: readonly SkillId[]): { sharp: boolean; flat: boolean } {
  let sharp = false
  let flat = false
  for (const text of notesForSkills(skills)) {
    const pitch = parsePitch(text)
    if (pitch.alter === 1) sharp = true
    if (pitch.alter === -1) flat = true
  }
  return { sharp, flat }
}

export async function nextQuestion(
  mode: CardMode,
  skills: readonly SkillId[],
  lastMidi: Midi | null,
  random: () => number = Math.random,
  database: ViolinDb = db,
): Promise<Question | null> {
  const spellings = spellingsFor(skills)
  const midis = [...spellings.keys()]
  if (midis.length === 0) return null
  const cards = await loadCards(mode, midis, database)
  const picked = pickNextCard({ mode, midis, cards, now: Date.now(), lastMidi, random })
  if (picked === null) return null
  const spelling = spellings.get(picked)
  if (spelling === undefined) return null
  return { midi: picked, spelling }
}

export async function knownInBox(
  mode: CardMode,
  skills: readonly SkillId[],
  database: ViolinDb = db,
): Promise<{ known: number; total: number }> {
  const midis = [...spellingsFor(skills).keys()]
  const cards = await loadCards(mode, midis, database)
  return { known: cards.filter((card) => card.box >= KNOW_BOX).length, total: midis.length }
}
