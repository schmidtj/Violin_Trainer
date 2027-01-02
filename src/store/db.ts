import Dexie, { type EntityTable } from 'dexie'
import type { MicSettings } from '../audio/types'
import type { Midi } from '../music/pitch'
import type { NoteResult, PracticeMode } from '../music/results'
import type { SkillId } from '../music/skills'
import type { Song, SongId } from '../music/song'
import type { MasteryPlan, ParentFocus } from '../music/masteryAnalysis'
import type { PolishRound } from '../music/songAnalysis'

export interface Profile {
  id: 'me'
  name: string
  /** Four digits, gates the parent area. Empty until the parent sets one. */
  parentPin: string
  /** A note within this many cents counts as in tune. */
  centsTolerance: number
  unlockedSkills: SkillId[]
  /** When true, mastering every unlocked skill unlocks the next one on the path. */
  autoUnlock: boolean
  /** Songs the teacher assigned, shown first in kid mode. */
  assignedSongIds: SongId[]
  mic: MicSettings
  createdAt: number
}

export type CardMode = 'name' | 'find' | 'play'

/** A Leitner flashcard: one note in one game mode. */
export interface NoteCard {
  /** `${mode}:${midi}` */
  key: string
  mode: CardMode
  midi: Midi
  /** Leitner box 1..5. Higher means better known and reviewed less often. */
  box: number
  dueAt: number
  correct: number
  wrong: number
  lastSeenAt: number
}

export type ActivityKind = 'game' | 'song' | 'explore'

/** One stretch of practice, used for the calendar and minutes on the dashboard. */
export interface PracticeSession {
  id?: number
  kind: ActivityKind
  startedAt: number
  endedAt: number
  /** Game mode or song id, for display. */
  detail: string
  /** 0..1 */
  score: number
}

export interface SongAttempt {
  id?: number
  songId: SongId
  startedAt: number
  durationMs: number
  mode: PracticeMode
  /** Measure range practiced, inclusive. Whole song when absent. */
  measures?: readonly [from: number, to: number]
  results: NoteResult[]
  /** Fraction of notes judged correct. */
  accuracy: number
}

/** Where the learner stands on a song's progressive section-by-section ladder. */
export interface SongProgress {
  songId: SongId
  /** Structural fingerprint of the song's notes so edited songs reset stale progress safely. */
  structureKey: string
  /** Current unlocked stage index (0 = shortest sections, last = full song). */
  stageIndex: number
  /** Current unlocked section index within `stageIndex`. */
  sectionIndex: number
  /** Good reps completed so far on `(stageIndex, sectionIndex)`. */
  repsDone: number
  /** True once the learner has finished the full-song stage at least once. */
  completed: boolean
  updatedAt: number
  /** Active or recently completed Suzuki-style polish round derived from a full-song run. */
  polishRound?: PolishRound
  /** Active or recently completed historical-analysis Mastery Plan. */
  masteryPlan?: MasteryPlan
  /** Parent-configured section pins and optional weekly coach note steering the Mastery Plan. */
  parentFocus?: ParentFocus
}

export class ViolinDb extends Dexie {
  profile!: EntityTable<Profile, 'id'>
  noteCards!: EntityTable<NoteCard, 'key'>
  sessions!: EntityTable<PracticeSession, 'id'>
  songAttempts!: EntityTable<SongAttempt, 'id'>
  userSongs!: EntityTable<Song, 'id'>
  songProgress!: EntityTable<SongProgress, 'songId'>

  constructor(name = 'violin-practice') {
    super(name)
    this.version(1).stores({
      profile: 'id',
      noteCards: 'key, mode, dueAt',
      sessions: '++id, startedAt, kind',
      songAttempts: '++id, songId, startedAt',
      userSongs: 'id',
    })
    this.version(2).stores({
      profile: 'id',
      noteCards: 'key, mode, dueAt',
      sessions: '++id, startedAt, kind',
      songAttempts: '++id, songId, startedAt',
      userSongs: 'id',
      songProgress: 'songId',
    })
  }
}

export const db = new ViolinDb()
