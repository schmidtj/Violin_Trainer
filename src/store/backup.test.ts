import { afterEach, describe, expect, it } from 'vitest'
import {
  analyzeSongHistory,
  buildMasteryPlan,
  type MasteryPlan,
  type ParentFocus,
} from '../music/masteryAnalysis'
import { midi } from '../music/pitch'
import type { NoteResult } from '../music/results'
import { buildSongPlan } from '../music/sections'
import { parseMeasures, playableNotes, type SongId } from '../music/song'
import { buildPolishRound } from '../music/songAnalysis'
import { BUILTIN_SONGS } from '../songs/library'
import { ViolinDb } from './db'
import { exportBackup, importBackup } from './backup'
import { DEFAULT_PROFILE } from './profile'
import { recordSession } from './history'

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

describe('backup', () => {
  it('round-trips every table and keeps the autoincrement going', async () => {
    const database = freshDb()
    const measures = parseMeasures('A4:q. r:q | E5:h')
    measures[0][0].fingering = { string: 'A', spot: 'open' }
    await database.profile.put({
      ...DEFAULT_PROFILE,
      name: 'Ada',
      parentPin: '1234',
      autoUnlock: false,
      assignedSongIds: ['twinkle' as SongId],
      createdAt: 5,
    })
    await database.noteCards.put({
      key: 'name:69',
      mode: 'name',
      midi: midi(69),
      box: 3,
      dueAt: 10,
      correct: 4,
      wrong: 1,
      lastSeenAt: 9,
    })
    await database.sessions.add({
      kind: 'game',
      startedAt: 1,
      endedAt: 2,
      detail: 'name',
      score: 0.5,
    })
    await database.songAttempts.add({
      songId: 'twinkle' as SongId,
      startedAt: 3,
      durationMs: 1000,
      mode: 'loop',
      measures: [0, 1],
      results: [
        {
          index: 0,
          expected: midi(69),
          played: null,
          cents: null,
          verdict: 'missed',
          wrongTries: [midi(71)],
        },
      ],
      accuracy: 0,
    })
    await database.userSongs.put({
      id: 'mine' as SongId,
      title: 'Mine',
      composer: 'Ada',
      source: 'user',
      key: 'D',
      timeSignature: [4, 4],
      tempoBpm: 80,
      measures,
      skills: ['open-a-e'],
      order: 4,
    })

    const json = await exportBackup(database)
    const body = JSON.parse(json) as { version: number; profile: { name: string; autoUnlock: boolean }[] }
    expect(body.version).toBe(1)
    expect(body.profile).toEqual([
      expect.objectContaining({ name: 'Ada', autoUnlock: false, parentPin: '1234' }),
    ])

    const restored = freshDb()
    await importBackup(json, restored)
    expect(await restored.profile.get('me')).toMatchObject({ name: 'Ada', autoUnlock: false, createdAt: 5 })
    expect(await restored.noteCards.get('name:69')).toMatchObject({ box: 3, correct: 4 })
    expect(await restored.sessions.get(1)).toMatchObject({ id: 1, detail: 'name', score: 0.5 })
    expect(await restored.songAttempts.get(1)).toMatchObject({
      songId: 'twinkle',
      mode: 'loop',
      measures: [0, 1],
      accuracy: 0,
    })
    expect(await restored.userSongs.get('mine' as SongId)).toEqual({
      id: 'mine',
      title: 'Mine',
      composer: 'Ada',
      source: 'user',
      key: 'D',
      timeSignature: [4, 4],
      tempoBpm: 80,
      measures,
      skills: ['open-a-e'],
      order: 4,
    })
    expect(await recordSession({ kind: 'explore', startedAt: 8, endedAt: 9, detail: '', score: 0 }, restored)).toBe(2)

    const parsed = JSON.parse(json) as { profile: { autoUnlock?: boolean }[]; version: number }
    delete parsed.profile[0].autoUnlock
    const filled = freshDb()
    await filled.profile.put({ ...DEFAULT_PROFILE, name: 'Keep', createdAt: 1 })
    await importBackup(JSON.stringify(parsed), filled)
    expect((await filled.profile.get('me'))?.autoUnlock).toBe(true)
    expect((await filled.profile.get('me'))?.name).toBe('Ada')
  })

  it('rejects a bad file without replacing what is already stored', async () => {
    const database = freshDb()
    await database.profile.put({ ...DEFAULT_PROFILE, name: 'Ada', createdAt: 1 })
    const json = await exportBackup(database)
    await expect(importBackup('nope', database)).rejects.toThrow('Invalid backup')
    await expect(importBackup('{"version":1}', database)).rejects.toThrow('Invalid backup')
    const parsed = JSON.parse(json) as { version: number }
    parsed.version = 2
    await expect(importBackup(JSON.stringify(parsed), database)).rejects.toThrow('Invalid backup')
    expect((await database.profile.get('me'))?.name).toBe('Ada')

    const empty = freshDb()
    await importBackup(await exportBackup(empty), database)
    expect(await database.profile.count()).toBe(0)
    expect(await database.noteCards.count()).toBe(0)
    expect(await database.sessions.count()).toBe(0)
    expect(await database.songAttempts.count()).toBe(0)
    expect(await database.userSongs.count()).toBe(0)
  })

  it('round-trips polishRound in songProgress and imports legacy v1 backups without polishRound', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const notes = playableNotes(twinkle)
    const results: NoteResult[] = notes.map((n, i) =>
      i === 0
        ? {
            index: n.index,
            expected: n.midi,
            played: midi(n.midi + 1),
            cents: null,
            verdict: 'wrong-note',
            wrongTries: [midi(n.midi + 1)],
          }
        : {
            index: n.index,
            expected: n.midi,
            played: n.midi,
            cents: 0,
            verdict: 'correct',
            wrongTries: [],
          },
    )
    const polishRound = buildPolishRound(twinkle, plan, results, {
      now: 456,
      sourceMode: 'play-through',
      previousRoughCount: 3,
      previousRoundNumber: 1,
    })!
    expect(polishRound).not.toBeNull()

    const database = freshDb()
    await database.songProgress.put({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      updatedAt: 500,
      polishRound,
    })

    const json = await exportBackup(database)
    const restored = freshDb()
    await importBackup(json, restored)
    expect(await restored.songProgress.get(twinkle.id)).toEqual({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      updatedAt: 500,
      polishRound,
    })

    // Legacy v1 JSON backup whose songProgress entries omit polishRound
    const legacyJson = JSON.stringify({
      version: 1,
      profile: [],
      noteCards: [],
      sessions: [],
      songAttempts: [],
      userSongs: [],
      songProgress: [
        {
          songId: twinkle.id,
          structureKey: plan.structureKey,
          stageIndex: 0,
          sectionIndex: 1,
          repsDone: 2,
          completed: false,
          updatedAt: 300,
        },
      ],
    })
    const legacyRestored = freshDb()
    await importBackup(legacyJson, legacyRestored)
    const legacyEntry = await legacyRestored.songProgress.get(twinkle.id)
    expect(legacyEntry).toEqual({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 1,
      repsDone: 2,
      completed: false,
      updatedAt: 300,
    })
    expect(legacyEntry?.polishRound).toBeUndefined()
  })

  it('round-trips masteryPlan in songProgress and imports legacy v1 backups without masteryPlan', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const notes = playableNotes(twinkle)
    const runResults: NoteResult[] = notes.map((n, i) => {
      if (i < 4) {
        return {
          index: n.index,
          expected: n.midi,
          played: midi(n.midi + 1),
          cents: null,
          verdict: 'wrong-note',
          wrongTries: [midi(n.midi + 1)],
        }
      }
      if (i >= 16 && i < 24) {
        return {
          index: n.index,
          expected: n.midi,
          played: n.midi,
          cents: -22,
          verdict: 'out-of-tune',
          wrongTries: [],
        }
      }
      return {
        index: n.index,
        expected: n.midi,
        played: n.midi,
        cents: 0,
        verdict: 'correct',
        wrongTries: [],
      }
    })
    const analysis = analyzeSongHistory(twinkle, plan, [
      { startedAt: 100, mode: 'wait', results: runResults, accuracy: 0.7 },
      { startedAt: 200, mode: 'play-through', results: runResults, accuracy: 0.7 },
      { startedAt: 300, mode: 'play-through', results: runResults, accuracy: 0.7 },
    ])
    const generated = buildMasteryPlan(twinkle, plan, analysis, {
      now: 400,
      sourceMode: 'play-through',
    })!
    expect(generated).not.toBeNull()

    const masteryPlan: MasteryPlan = {
      ...generated,
      steps: generated.steps.map((s, idx) =>
        idx === 0
          ? {
              ...s,
              suggestSlow: true,
              tuningCue: 'Keep 1st finger slightly higher',
              groupId: 0,
              targetSectionIndices: [0, 1],
            }
          : s,
      ),
    }

    const database = freshDb()
    await database.songProgress.put({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      updatedAt: 500,
      masteryPlan,
    })

    const json = await exportBackup(database)
    const restored = freshDb()
    await importBackup(json, restored)
    const restoredEntry = await restored.songProgress.get(twinkle.id)
    expect(restoredEntry).toEqual({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      completed: false,
      updatedAt: 500,
      masteryPlan,
    })
    expect(restoredEntry?.masteryPlan?.baselineTiers).toEqual(masteryPlan.baselineTiers)
    expect(restoredEntry?.masteryPlan?.steps[0].targetSectionIndices).toEqual([0, 1])
    expect(restoredEntry?.masteryPlan?.steps[0].suggestSlow).toBe(true)
    expect(restoredEntry?.masteryPlan?.steps[0].tuningCue).toBe('Keep 1st finger slightly higher')

    // Legacy v1 JSON backup whose songProgress omits masteryPlan (and polishRound)
    const legacyJson = JSON.stringify({
      version: 1,
      profile: [],
      noteCards: [],
      sessions: [],
      songAttempts: [],
      userSongs: [],
      songProgress: [
        {
          songId: twinkle.id,
          structureKey: plan.structureKey,
          stageIndex: 0,
          sectionIndex: 1,
          repsDone: 2,
          completed: false,
          updatedAt: 300,
        },
      ],
    })
    const legacyRestored = freshDb()
    await importBackup(legacyJson, legacyRestored)
    const legacyEntry = await legacyRestored.songProgress.get(twinkle.id)
    expect(legacyEntry).toEqual({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 1,
      repsDone: 2,
      completed: false,
      updatedAt: 300,
    })
    expect(legacyEntry?.masteryPlan).toBeUndefined()
  })

  it('round-trips parentFocus and MasteryStep.pinned in songProgress and imports legacy v1 backups without them', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const notes = playableNotes(twinkle)
    const runResults: NoteResult[] = notes.map((n, i) =>
      i < 4
        ? {
            index: n.index,
            expected: n.midi,
            played: midi(n.midi + 1),
            cents: null,
            verdict: 'wrong-note',
            wrongTries: [midi(n.midi + 1)],
          }
        : {
            index: n.index,
            expected: n.midi,
            played: n.midi,
            cents: 0,
            verdict: 'correct',
            wrongTries: [],
          },
    )
    const analysis = analyzeSongHistory(twinkle, plan, [
      { startedAt: 100, mode: 'wait', results: runResults, accuracy: 0.8 },
      { startedAt: 200, mode: 'play-through', results: runResults, accuracy: 0.8 },
    ])
    const parentFocus: ParentFocus = {
      pinnedSections: [
        { sectionIndex: 0, strategy: 'wrong-notes' },
        { sectionIndex: 2, strategy: 'intonation' },
      ],
      coachNote: 'Slow down before Part 3',
      updatedAt: 350,
    }
    const masteryPlan = buildMasteryPlan(twinkle, plan, analysis, {
      now: 400,
      sourceMode: 'play-through',
      parentFocus,
    })!
    expect(masteryPlan).not.toBeNull()
    expect(masteryPlan.steps.some((s) => s.pinned === true)).toBe(true)

    const database = freshDb()
    await database.songProgress.put({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 0,
      repsDone: 2,
      completed: false,
      updatedAt: 410,
      masteryPlan,
      parentFocus,
    })

    const json = await exportBackup(database)
    const restored = freshDb()
    await importBackup(json, restored)
    const restoredEntry = await restored.songProgress.get(twinkle.id)
    expect(restoredEntry).toEqual({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 0,
      repsDone: 2,
      completed: false,
      updatedAt: 410,
      masteryPlan,
      parentFocus,
    })
    expect(restoredEntry?.parentFocus).toEqual(parentFocus)
    expect(restoredEntry?.masteryPlan?.steps.some((s) => s.pinned === true)).toBe(true)

    // Legacy v1 JSON backup whose songProgress omits parentFocus and MasteryStep.pinned
    const legacyMasteryPlan: MasteryPlan = {
      ...masteryPlan,
      steps: masteryPlan.steps.map(({ pinned: _pinned, ...step }) => step),
    }
    const legacyJson = JSON.stringify({
      version: 1,
      profile: [],
      noteCards: [],
      sessions: [],
      songAttempts: [],
      userSongs: [],
      songProgress: [
        {
          songId: twinkle.id,
          structureKey: plan.structureKey,
          stageIndex: 0,
          sectionIndex: 1,
          repsDone: 2,
          completed: false,
          updatedAt: 300,
          masteryPlan: legacyMasteryPlan,
        },
      ],
    })
    const legacyRestored = freshDb()
    await importBackup(legacyJson, legacyRestored)
    const legacyEntry = await legacyRestored.songProgress.get(twinkle.id)
    expect(legacyEntry).toEqual({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 1,
      repsDone: 2,
      completed: false,
      updatedAt: 300,
      masteryPlan: legacyMasteryPlan,
    })
    expect(legacyEntry?.parentFocus).toBeUndefined()
    expect(legacyEntry?.masteryPlan?.steps.every((s) => s.pinned === undefined)).toBe(true)
  })
})
