import { afterEach, describe, expect, it } from 'vitest'
import { midi } from '../music/pitch'
import type { SongId } from '../music/song'
import { ViolinDb } from './db'
import { recordSession, recordSongAttempt } from './history'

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

describe('history', () => {
  it('stores a practice session and a song attempt', async () => {
    const database = freshDb()
    const sessionId = await recordSession(
      { kind: 'game', startedAt: 10, endedAt: 70, detail: 'name', score: 1 },
      database,
    )
    expect(sessionId).toBe(1)
    expect(await database.sessions.get(1)).toEqual({
      id: 1,
      kind: 'game',
      startedAt: 10,
      endedAt: 70,
      detail: 'name',
      score: 1,
    })

    const attemptId = await recordSongAttempt(
      {
        songId: 'twinkle' as SongId,
        startedAt: 80,
        durationMs: 1000,
        mode: 'wait',
        measures: [1, 2],
        results: [
          {
            index: 0,
            expected: midi(69),
            played: midi(69),
            cents: 4,
            verdict: 'correct',
            wrongTries: [],
          },
        ],
        accuracy: 1,
      },
      database,
    )
    expect(attemptId).toBe(1)
    expect(await database.songAttempts.get(1)).toMatchObject({
      id: 1,
      songId: 'twinkle',
      accuracy: 1,
      mode: 'wait',
      measures: [1, 2],
    })
  })
})
