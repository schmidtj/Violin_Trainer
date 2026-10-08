import { db, type PracticeSession, type SongAttempt, type ViolinDb } from './db'

function requireId(id: number | undefined): number {
  if (id === undefined) throw new Error('Record was not stored')
  return id
}

export async function recordSession(session: PracticeSession, database: ViolinDb = db): Promise<number> {
  return requireId(await database.sessions.add(session))
}

export async function recordSongAttempt(attempt: SongAttempt, database: ViolinDb = db): Promise<number> {
  return requireId(await database.songAttempts.add(attempt))
}
