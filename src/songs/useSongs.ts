import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import type { Song } from '../music/song'
import { db } from '../store/db'
import { BUILTIN_SONGS } from './library'

/** Built-in and user songs sorted by `order`, or undefined while IndexedDB loads. */
export function useAllSongs(): Song[] | undefined {
  const userSongs = useLiveQuery(() => db.userSongs.toArray())
  return useMemo(
    () => userSongs && [...BUILTIN_SONGS, ...userSongs].sort((a, b) => a.order - b.order),
    [userSongs],
  )
}

/** A song is playable once every skill it needs is unlocked. */
export function isSongUnlocked(song: Song, unlockedSkills: readonly string[]): boolean {
  return song.skills.every((s) => unlockedSkills.includes(s))
}
