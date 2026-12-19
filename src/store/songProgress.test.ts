import { afterEach, describe, expect, it } from 'vitest'
import { buildSongPlan } from '../music/sections'
import type { SongId } from '../music/song'
import { BUILTIN_SONGS } from '../songs/library'
import { exportBackup, importBackup } from './backup'
import { ViolinDb } from './db'
import {
  advanceSongProgress,
  initialSongProgress,
  loadSongProgress,
  normalizeSongProgress,
  overallProgressFraction,
  resetSongProgress,
  saveSongProgress,
  sectionStatus,
  stageStatus,
} from './songProgress'

const opened: ViolinDb[] = []

function freshDb(): ViolinDb {
  const database = new ViolinDb(`progress-test-${Math.random().toString(36).slice(2)}`)
  opened.push(database)
  return database
}

afterEach(() => {
  for (const database of opened) database.close()
  opened.length = 0
})

describe('songProgress', () => {
  const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
  const plan = buildSongPlan(twinkle)

  it('progresses rep by rep, section by section, and stage by stage until full song completion', () => {
    let progress = initialSongProgress(twinkle.id, plan, 1)
    expect(overallProgressFraction(progress, plan)).toBe(0)
    expect(sectionStatus(progress, 0, 0)).toBe('current')
    expect(sectionStatus(progress, 0, 1)).toBe('locked')
    expect(stageStatus(progress, 1)).toBe('locked')

    // Complete Stage 0 (6 short sections, 3 reps each)
    for (let sec = 0; sec < 6; sec += 1) {
      const r1 = advanceSongProgress(progress, plan, 0, sec, 10)
      expect(r1.kind).toBe('rep')
      progress = r1.progress
      expect(progress.repsDone).toBe(1)

      const r2 = advanceSongProgress(progress, plan, 0, sec, 20)
      expect(r2.kind).toBe('rep')
      progress = r2.progress
      expect(progress.repsDone).toBe(2)

      const r3 = advanceSongProgress(progress, plan, 0, sec, 30)
      progress = r3.progress
      if (sec < 5) {
        expect(r3.kind).toBe('section-done')
        expect(progress.stageIndex).toBe(0)
        expect(progress.sectionIndex).toBe(sec + 1)
        expect(progress.repsDone).toBe(0)
      } else {
        expect(r3.kind).toBe('stage-done')
        expect(progress.stageIndex).toBe(1)
        expect(progress.sectionIndex).toBe(0)
        expect(progress.repsDone).toBe(0)
      }
    }

    expect(stageStatus(progress, 0)).toBe('done')
    expect(stageStatus(progress, 1)).toBe('current')
    expect(stageStatus(progress, 2)).toBe('locked')

    // Revisiting an already-completed short section does not rewind frontier progress
    const revisit = advanceSongProgress(progress, plan, 0, 0, 40)
    expect(revisit.kind).toBe('section-done')
    expect(revisit.progress.stageIndex).toBe(1)
    expect(revisit.progress.sectionIndex).toBe(0)

    // Complete Stage 1 (3 longer sections, 3 reps each)
    for (let sec = 0; sec < 3; sec += 1) {
      for (let rep = 0; rep < 3; rep += 1) {
        progress = advanceSongProgress(progress, plan, 1, sec, 100 + sec * 10 + rep).progress
      }
    }
    expect(progress.stageIndex).toBe(2)
    expect(progress.sectionIndex).toBe(0)
    expect(progress.completed).toBe(false)

    // Complete Stage 2 (Full song, 1 rep)
    const finish = advanceSongProgress(progress, plan, 2, 0, 200)
    expect(finish.kind).toBe('song-done')
    expect(finish.progress.completed).toBe(true)
    expect(overallProgressFraction(finish.progress, plan)).toBe(1)
    expect(sectionStatus(finish.progress, 0, 0)).toBe('done')
    expect(sectionStatus(finish.progress, 2, 0)).toBe('done')
  })

  it('persists, resets, and survives backup export/import cleanly', async () => {
    const database = freshDb()
    const started = advanceSongProgress(initialSongProgress(twinkle.id, plan, 1), plan, 0, 0, 10).progress
    await saveSongProgress(started, database)

    const loaded = await loadSongProgress(twinkle.id, plan, database)
    expect(loaded).toMatchObject({ songId: twinkle.id, stageIndex: 0, sectionIndex: 0, repsDone: 1 })

    // Backup round-trip includes songProgress
    const json = await exportBackup(database)
    const restored = freshDb()
    await importBackup(json, restored)
    expect(await loadSongProgress(twinkle.id, plan, restored)).toMatchObject({
      songId: twinkle.id,
      repsDone: 1,
    })

    // Resetting puts progress back at Stage 0 Section 0
    const cleared = await resetSongProgress(twinkle.id, plan, 50, database)
    expect(cleared).toMatchObject({ stageIndex: 0, sectionIndex: 0, repsDone: 0, completed: false })
  })

  it('resets stale progress safely when a song structure changes', () => {
    const stale = {
      songId: 'custom' as SongId,
      structureKey: 'old-key',
      stageIndex: 3,
      sectionIndex: 4,
      repsDone: 2,
      completed: true,
      updatedAt: 1,
    }
    const normalized = normalizeSongProgress(stale, 'custom' as SongId, plan)
    expect(normalized).toMatchObject({
      songId: 'custom',
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
    })
  })
})
