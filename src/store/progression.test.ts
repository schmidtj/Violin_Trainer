import { afterEach, describe, expect, it } from 'vitest'
import { midi } from '../music/pitch'
import { SKILLS, type SkillId } from '../music/skills'
import { parseMeasures, type Song, type SongId } from '../music/song'
import { ViolinDb, type CardMode, type NoteCard, type SongAttempt } from './db'
import { DEFAULT_PROFILE, loadProfile } from './profile'
import { checkAndApplyUnlocks, setUnlockedSkills, skillMastery, unlocksDue } from './progression'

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

function card(mode: CardMode, note: number, box: number): NoteCard {
  return {
    key: `${mode}:${note}`,
    mode,
    midi: midi(note),
    box,
    dueAt: 0,
    correct: box,
    wrong: 0,
    lastSeenAt: 1,
  }
}

function openAECards(): NoteCard[] {
  const notes = [69, 76]
  return notes.flatMap((note) => [card('name', note, 3), card('find', note, 3), card('play', note, 2)])
}

function makeSong(id: string, title: string, skills: SkillId[]): Song {
  return {
    id: id as SongId,
    title,
    source: 'builtin',
    key: 'D',
    timeSignature: [4, 4],
    tempoBpm: 72,
    measures: parseMeasures('A4:q E5:q'),
    skills,
    order: 1,
  }
}

function attempt(songId: string, startedAt: number, accuracy: number): SongAttempt {
  return {
    songId: songId as SongId,
    startedAt,
    durationMs: 1000,
    mode: 'play-through',
    results: [],
    accuracy,
  }
}

describe('skillMastery', () => {
  it('masters a skill when every note is in the right box', () => {
    expect(skillMastery('open-a-e', { cards: openAECards(), attempts: [], songs: [] })).toEqual({
      score: 1,
      mastered: true,
      reasons: ['Name, find, and play cards are all in the right boxes.'],
    })
  })

  it('scores the fraction of card checks that pass', () => {
    const cards = [card('name', 69, 3), card('find', 69, 3), card('play', 69, 2), card('name', 76, 2)]
    expect(skillMastery('open-a-e', { cards, attempts: [], songs: [] })).toEqual({
      score: 0.5,
      mastered: false,
      reasons: [
        'E5 name is box 2, needs box 3.',
        'E5 find has no card yet, needs box 3.',
        'E5 play has no card yet, needs box 2.',
      ],
    })
  })

  it('masters from the last 3 attempts when they average at least 0.85', () => {
    const song = makeSong('twinkle', 'Twinkle', ['open-a-e'])
    const attempts = [0.8, 0.85, 0.85, 0.85].map((accuracy, index) => attempt('twinkle', index, accuracy))
    expect(skillMastery('open-a-e', { cards: [], attempts, songs: [song] })).toEqual({
      score: 0.85,
      mastered: true,
      reasons: ['Songs average 0.85 accuracy over the last 3 attempts.'],
    })
  })

  it('waits for 3 attempts on every song that needs the skill', () => {
    const twinkle = makeSong('twinkle', 'Twinkle', ['open-a-e'])
    const row = makeSong('row', 'Lightly Row', ['open-a-e'])
    const attempts = [
      attempt('twinkle', 1, 0.9),
      attempt('twinkle', 2, 0.9),
      attempt('twinkle', 3, 0.9),
      attempt('row', 4, 1),
    ]
    expect(skillMastery('open-a-e', { cards: [], attempts, songs: [twinkle, row] })).toEqual({
      score: 0.95,
      mastered: false,
      reasons: [
        'A4 name has no card yet, needs box 3.',
        'A4 find has no card yet, needs box 3.',
        'A4 play has no card yet, needs box 2.',
        'E5 name has no card yet, needs box 3.',
        'E5 find has no card yet, needs box 3.',
        'E5 play has no card yet, needs box 2.',
        'Lightly Row has 1 of 3 attempts.',
      ],
    })
  })

  it('reports a low song average once every song has 3 attempts', () => {
    const song = makeSong('twinkle', 'Twinkle', ['open-a-e'])
    const attempts = [0.75, 0.75, 0.75].map((accuracy, index) => attempt('twinkle', index, accuracy))
    expect(skillMastery('open-a-e', { cards: [], attempts, songs: [song] }).score).toBe(0.75)
    expect(skillMastery('open-a-e', { cards: [], attempts, songs: [song] }).mastered).toBe(false)
    expect(skillMastery('open-a-e', { cards: [], attempts, songs: [song] }).reasons.at(-1)).toBe(
      'Songs average 0.75 accuracy, need 0.85.',
    )
  })
})

describe('unlocksDue', () => {
  it('returns the next skill only when every unlocked skill is mastered', () => {
    expect(unlocksDue({ unlockedSkills: [] }, {})).toBe('open-a-e')
    expect(unlocksDue({ unlockedSkills: ['open-a-e'] }, { 'open-a-e': { mastered: false } })).toBeNull()
    expect(
      unlocksDue({ unlockedSkills: ['open-a-e', 'e-string-high2'] }, {
        'open-a-e': { mastered: true },
        'e-string-high2': { mastered: true },
      }),
    ).toBe('a-string-high2')
    const all = SKILLS.map((skill) => skill.id)
    const mastery = Object.fromEntries(all.map((id) => [id, { mastered: true }]))
    expect(unlocksDue({ unlockedSkills: all }, mastery)).toBeNull()
  })
})

describe('unlock db', () => {
  it('unlocks the next skill from cards when autoUnlock is on', async () => {
    const database = freshDb()
    await database.profile.put({ ...DEFAULT_PROFILE, unlockedSkills: ['open-a-e'], createdAt: 1 })
    await database.noteCards.bulkPut(openAECards())
    expect(await checkAndApplyUnlocks([], database)).toBe('a-string-high2')
    expect((await loadProfile(database)).unlockedSkills).toEqual(['open-a-e', 'a-string-high2'])
    expect(await checkAndApplyUnlocks([], database)).toBeNull()
  })

  it('does not unlock when autoUnlock is off', async () => {
    const database = freshDb()
    await database.profile.put({
      ...DEFAULT_PROFILE,
      unlockedSkills: ['open-a-e'],
      autoUnlock: false,
      createdAt: 1,
    })
    await database.noteCards.bulkPut(openAECards())
    expect(await checkAndApplyUnlocks([], database)).toBeNull()
    expect((await loadProfile(database)).unlockedSkills).toEqual(['open-a-e'])
  })

  it('counts a user song that the caller did not pass', async () => {
    const database = freshDb()
    await database.profile.put({ ...DEFAULT_PROFILE, unlockedSkills: ['open-a-e'], createdAt: 1 })
    await database.userSongs.put(makeSong('twinkle', 'Twinkle', ['open-a-e']))
    await database.songAttempts.bulkAdd([0.9, 0.9, 0.9].map((accuracy, index) => attempt('twinkle', index, accuracy)))
    expect(await checkAndApplyUnlocks([], database)).toBe('a-string-high2')
  })

  it('replaces unlocked skills from the parent override', async () => {
    const database = freshDb()
    await setUnlockedSkills(['g-string-high2'], database)
    expect((await loadProfile(database)).unlockedSkills).toEqual(['g-string-high2'])
    expect((await loadProfile(database)).autoUnlock).toBe(true)
  })

  it('treats a saved profile without autoUnlock as on', async () => {
    const database = freshDb()
    const legacy = { ...DEFAULT_PROFILE, name: 'Ada', createdAt: 5 }
    delete (legacy as { autoUnlock?: boolean }).autoUnlock
    await database.profile.put(legacy)
    expect((await loadProfile(database)).autoUnlock).toBe(true)
    expect((await database.profile.get('me'))?.autoUnlock).toBe(true)
    expect((await loadProfile(database)).name).toBe('Ada')
  })
})
