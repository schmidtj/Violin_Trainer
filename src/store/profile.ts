import { useLiveQuery } from 'dexie-react-hooks'
import { DEFAULT_MIC_SETTINGS } from '../audio/types'
import { db, type Profile, type ViolinDb } from './db'

export const DEFAULT_PROFILE: Profile = {
  id: 'me',
  name: '',
  parentPin: '',
  centsTolerance: 25,
  unlockedSkills: ['open-a-e', 'a-string-high2', 'e-string-high2'],
  autoUnlock: true,
  assignedSongIds: [],
  mic: DEFAULT_MIC_SETTINGS,
  createdAt: 0,
}

/** Fills fields that older rows, saved before `autoUnlock` existed, do not have. */
export function profileWithDefaults(row: Profile): Profile {
  return {
    ...DEFAULT_PROFILE,
    ...row,
    id: 'me',
    autoUnlock: row.autoUnlock ?? DEFAULT_PROFILE.autoUnlock,
  }
}

export async function loadProfile(database: ViolinDb = db): Promise<Profile> {
  const existing = await database.profile.get('me')
  if (existing) {
    const profile = profileWithDefaults(existing)
    if (existing.autoUnlock === undefined) await database.profile.put(profile)
    return profile
  }
  const fresh = { ...DEFAULT_PROFILE, createdAt: Date.now() }
  await database.profile.put(fresh)
  return fresh
}

export async function updateProfile(
  patch: Partial<Omit<Profile, 'id'>>,
  database: ViolinDb = db,
): Promise<void> {
  await loadProfile(database)
  await database.profile.update('me', patch)
}

/** The profile, or undefined while IndexedDB is loading. `main.tsx` creates it before first render. */
export function useProfile(): Profile | undefined {
  return useLiveQuery(async () => {
    const row = await db.profile.get('me')
    return row ? profileWithDefaults(row) : undefined
  })
}
