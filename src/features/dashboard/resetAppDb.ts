import { db } from '../../store/db'
import { loadProfile } from '../../store/profile'

export async function resetAppDb(): Promise<void> {
  await db.open()
  await db.transaction('rw', [db.profile, db.noteCards, db.sessions, db.songAttempts, db.userSongs, db.songProgress], async () => {
    await db.profile.clear()
    await db.noteCards.clear()
    await db.sessions.clear()
    await db.songAttempts.clear()
    await db.userSongs.clear()
    await db.songProgress.clear()
  })
  await loadProfile()
}
