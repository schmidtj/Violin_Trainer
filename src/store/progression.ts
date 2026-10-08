import { midiOf, parsePitch } from '../music/pitch'
import { SKILL_BY_ID, SKILLS, nextSkill, type SkillId } from '../music/skills'
import type { Song, SongId } from '../music/song'
import {
  db,
  type CardMode,
  type NoteCard,
  type Profile,
  type SongAttempt,
  type ViolinDb,
} from './db'
import { cardKey } from './leitner'
import { loadProfile, updateProfile } from './profile'

const MODES = ['name', 'find', 'play'] as const satisfies readonly CardMode[]
const BOX_NEEDED: Record<CardMode, number> = { name: 3, find: 3, play: 2 }
const SONG_ATTEMPTS = 3
const SONG_ACCURACY = 0.85

export interface SkillMastery {
  score: number
  mastered: boolean
  reasons: string[]
}

export interface MasteryInput {
  cards: readonly NoteCard[]
  attempts: readonly SongAttempt[]
  songs: readonly Song[]
}

function formatAccuracy(value: number): string {
  return String(Math.round(value * 1000) / 1000)
}

function meetsAccuracy(value: number): boolean {
  return value + 1e-9 >= SONG_ACCURACY
}

function songsInPlay(given: readonly Song[], stored: readonly Song[]): Song[] {
  const byId = new Map<string, Song>()
  // Caller wins on a shared id. Saved songs only fill ids they left out.
  for (const song of stored) byId.set(song.id, song)
  for (const song of given) byId.set(song.id, song)
  return [...byId.values()]
}

function recentAttempts(attempts: readonly SongAttempt[], songId: SongId): SongAttempt[] {
  return attempts
    .map((attempt, index) => ({ attempt, index }))
    .filter((row) => row.attempt.songId === songId && !row.attempt.measures)
    .sort((a, b) => b.attempt.startedAt - a.attempt.startedAt || b.index - a.index)
    .slice(0, SONG_ATTEMPTS)
    .map((row) => row.attempt)
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function skillMastery(skillId: SkillId, input: MasteryInput): SkillMastery {
  const skill = SKILL_BY_ID[skillId]
  const byKey = new Map<string, NoteCard>()
  for (const card of input.cards) byKey.set(cardKey(card.mode, card.midi), card)

  let met = 0
  const cardGaps: string[] = []
  for (const note of skill.notes) {
    const pitch = midiOf(parsePitch(note))
    for (const mode of MODES) {
      const need = BOX_NEEDED[mode]
      const card = byKey.get(cardKey(mode, pitch))
      if (card !== undefined && card.box >= need) {
        met += 1
      } else if (card === undefined) {
        cardGaps.push(`${note} ${mode} has no card yet, needs box ${need}.`)
      } else {
        cardGaps.push(`${note} ${mode} is box ${card.box}, needs box ${need}.`)
      }
    }
  }
  const cardScore = skill.notes.length === 0 ? 0 : met / (skill.notes.length * MODES.length)
  const cardsMastered = skill.notes.length > 0 && cardGaps.length === 0

  const songRows = input.songs
    .filter((song) => song.skills.includes(skillId))
    .map((song) => ({ song, attempts: recentAttempts(input.attempts, song.id) }))
  const perSong = songRows.map((row) => average(row.attempts.map((attempt) => attempt.accuracy)))
  const songScore = perSong.length === 0 ? 0 : average(perSong)
  const songsMastered =
    songRows.length > 0 &&
    songRows.every((row) => row.attempts.length >= SONG_ATTEMPTS) &&
    meetsAccuracy(songScore)

  const songGaps: string[] = []
  if (songRows.length > 0 && !songsMastered) {
    const short = songRows.filter((row) => row.attempts.length < SONG_ATTEMPTS)
    if (short.length > 0) {
      for (const row of short) {
        songGaps.push(`${row.song.title} has ${row.attempts.length} of ${SONG_ATTEMPTS} attempts.`)
      }
    } else {
      songGaps.push(`Songs average ${formatAccuracy(songScore)} accuracy, need ${formatAccuracy(SONG_ACCURACY)}.`)
    }
  }

  const reasons: string[] = []
  if (cardsMastered) reasons.push('Name, find, and play cards are all in the right boxes.')
  if (songsMastered) {
    reasons.push(`Songs average ${formatAccuracy(songScore)} accuracy over the last ${SONG_ATTEMPTS} attempts.`)
  }
  if (!cardsMastered && !songsMastered) reasons.push(...cardGaps, ...songGaps)

  return {
    score: Math.max(cardScore, songScore),
    mastered: cardsMastered || songsMastered,
    reasons,
  }
}

export function unlocksDue(
  profile: Pick<Profile, 'unlockedSkills'>,
  mastery: Partial<Record<SkillId, { mastered: boolean }>>,
): SkillId | null {
  const ready = profile.unlockedSkills.every((id) => mastery[id]?.mastered === true)
  if (!ready) return null
  return nextSkill(profile.unlockedSkills)?.id ?? null
}

export async function checkAndApplyUnlocks(songs: readonly Song[], database: ViolinDb = db): Promise<SkillId | null> {
  return database.transaction(
    'rw',
    database.profile,
    database.noteCards,
    database.songAttempts,
    database.userSongs,
    async () => {
      const profile = await loadProfile(database)
      if (!profile.autoUnlock) return null
      const [cards, attempts, storedSongs] = await Promise.all([
        database.noteCards.toArray(),
        database.songAttempts.toArray(),
        database.userSongs.toArray(),
      ])
      const playing = songsInPlay(songs, storedSongs)
      const mastery: Partial<Record<SkillId, { mastered: boolean }>> = {}
      for (const skill of SKILLS) {
        mastery[skill.id] = skillMastery(skill.id, { cards, attempts, songs: playing })
      }
      const next = unlocksDue(profile, mastery)
      if (!next) return null
      await updateProfile({ unlockedSkills: [...profile.unlockedSkills, next] }, database)
      return next
    },
  )
}

export async function setUnlockedSkills(ids: readonly SkillId[], database: ViolinDb = db): Promise<void> {
  await updateProfile({ unlockedSkills: [...ids] }, database)
}
