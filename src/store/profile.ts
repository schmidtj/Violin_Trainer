import { useLiveQuery } from 'dexie-react-hooks'
import { DEFAULT_MIC_SETTINGS } from '../audio/types'
import { db, type Profile } from './db'

export const DEFAULT_PROFILE: Profile = {
  id: 'me',
  name: '',
  parentPin: '',
  centsTolerance: 25,
  unlockedSkills: ['open-a-e', 'a-string-high2', 'e-string-high2'],
  assignedSongIds: [],
  mic: DEFAULT_MIC_SETTINGS,
  createdAt: 0,
}

export async function loadProfile(): Promise<Profile> {
  const existing = await db.profile.get('me')
  if (existing) return existing
  const fresh = { ...DEFAULT_PROFILE, createdAt: Date.now() }
  await db.profile.put(fresh)
  return fresh
}

export async function updateProfile(patch: Partial<Omit<Profile, 'id'>>): Promise<void> {
  await loadProfile()
  await db.profile.update('me', patch)
}

/** The profile, or undefined while IndexedDB is loading. `main.tsx` creates it before first render. */
export function useProfile(): Profile | undefined {
  return useLiveQuery(() => db.profile.get('me'))
}
