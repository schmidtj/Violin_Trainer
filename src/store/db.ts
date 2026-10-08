import Dexie, { type EntityTable } from 'dexie'
import type { MicSettings } from '../audio/types'
import type { Midi } from '../music/pitch'
import type { NoteResult, PracticeMode } from '../music/results'
import type { SkillId } from '../music/skills'
import type { Song, SongId } from '../music/song'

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

export class ViolinDb extends Dexie {
  profile!: EntityTable<Profile, 'id'>
  noteCards!: EntityTable<NoteCard, 'key'>
  sessions!: EntityTable<PracticeSession, 'id'>
  songAttempts!: EntityTable<SongAttempt, 'id'>
  userSongs!: EntityTable<Song, 'id'>

  constructor(name = 'violin-practice') {
    super(name)
    this.version(1).stores({
      profile: 'id',
      noteCards: 'key, mode, dueAt',
      sessions: '++id, startedAt, kind',
      songAttempts: '++id, songId, startedAt',
      userSongs: 'id',
    })
  }
}

export const db = new ViolinDb()
