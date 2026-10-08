import type { CardMode, NoteCard, SongAttempt } from '../../store/db'
import { songStats, type SongStat } from '../../store/stats'
import { SKILLS, nextSkill, type SkillId } from '../../music/skills'
import { isSongUnlocked } from '../../songs/useSongs'
import type { Song } from '../../music/song'

const GAME_ORDER = ['name', 'find', 'play'] as const satisfies readonly CardMode[]

const GAME_LABEL: Record<CardMode, string> = {
  name: 'Name the notes',
  find: 'Find the notes',
  play: 'Play the notes',
}

const MASTERED_ATTEMPTS = 3
const MASTERED_ACCURACY = 0.85

export interface PlanTile {
  to: string
  kicker: string
  label: string
}

export interface HomePlan {
  greeting: string
  streak: number
  levelTitle: string
  nextTitle: string | null
  nextProgress: number
  tiles: readonly [PlanTile, PlanTile, PlanTile, PlanTile]
}

export interface HomePlanInput {
  name: string
  streak: number
  unlocked: readonly SkillId[]
  songs: readonly Song[]
  assignedIds: readonly string[]
  stats: Readonly<Record<string, SongStat>>
  dueByMode: Readonly<Record<CardMode, number>>
  nextMastery: number
}

export function countDueCards(cards: readonly NoteCard[], now: number): Record<CardMode, number> {
  const counts: Record<CardMode, number> = { name: 0, find: 0, play: 0 }
  for (const card of cards) {
    if (card.dueAt <= now) counts[card.mode] += 1
  }
  return counts
}

export function statsBySong(attempts: readonly SongAttempt[]): Record<string, SongStat> {
  const groups = new Map<string, SongAttempt[]>()
  for (const attempt of attempts) {
    const list = groups.get(attempt.songId) ?? []
    list.push(attempt)
    groups.set(attempt.songId, list)
  }
  const stats: Record<string, SongStat> = {}
  for (const [id, list] of groups) stats[id] = songStats(list)
  return stats
}

function gameMode(dueByMode: Readonly<Record<CardMode, number>>): CardMode {
  let best: CardMode = 'name'
  for (const mode of GAME_ORDER) {
    if (dueByMode[mode] > dueByMode[best]) best = mode
  }
  return best
}

function mastered(stat: SongStat | undefined): boolean {
  return stat !== undefined && stat.attempts >= MASTERED_ATTEMPTS && stat.recent !== null && stat.recent >= MASTERED_ACCURACY
}

export function buildHomePlan(input: HomePlanInput): HomePlan {
  const name = input.name.trim()
  const ordered = [...input.songs].sort((a, b) => a.order - b.order)
  const playable = ordered.filter((song) => isSongUnlocked(song, input.unlocked))
  let chosen = playable.find((song) => !mastered(input.stats[song.id])) ?? playable[0]
  for (const id of input.assignedIds) {
    const song = ordered.find((item) => item.id === id)
    if (song && isSongUnlocked(song, input.unlocked)) {
      chosen = song
      break
    }
  }
  const reviewPool = playable.filter((song) => song.id !== chosen?.id && (input.stats[song.id]?.attempts ?? 0) > 0)
  reviewPool.sort((a, b) => (input.stats[a.id]?.recent ?? 1) - (input.stats[b.id]?.recent ?? 1) || a.order - b.order)
  const review = reviewPool[0]
  const mode = gameMode(input.dueByMode)
  const level = [...SKILLS].reverse().find((skill) => input.unlocked.includes(skill.id))
  const upcoming = nextSkill(input.unlocked)
  const nextProgress = Math.min(1, Math.max(0, input.nextMastery))
  return {
    greeting: name ? `Hi ${name}!` : 'Hi violinist!',
    streak: input.streak,
    levelTitle: level?.title ?? 'Just starting',
    nextTitle: upcoming?.title ?? null,
    nextProgress,
    tiles: [
      { to: '/explore', kicker: 'Warm up', label: 'Tune the strings' },
      { to: `/games/${mode}`, kicker: 'Note game', label: GAME_LABEL[mode] },
      {
        to: chosen ? `/songs/${chosen.id}` : '/songs',
        kicker: "Today's song",
        label: chosen?.title ?? 'Pick a song',
      },
      {
        to: review ? `/songs/${review.id}` : '/songs',
        kicker: 'Review',
        label: review?.title ?? 'Song list',
      },
    ],
  }
}
