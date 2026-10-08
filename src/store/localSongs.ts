import { nextSongOrder, isKeyChoice, slugifyTitle, TIME_SIGNATURES, viewDraft } from '../features/dashboard/songDraft'
import type { Song, SongId } from '../music/song'
import { BUILTIN_SONGS } from '../songs/library'
import { db, type ViolinDb } from './db'

/** One file in the git-ignored `local-songs/` folder. */
export interface LocalSongFile {
  title: string
  key: string
  /** Like "4/4". Defaults to 4/4. */
  time?: string
  tempo: number
  pickup?: number
  notes: string
}

const IMPORTED_KEY = 'violin.localSongsImported'

type ImportedRecord = Record<string, string>

function loadRecord(storage: Storage): ImportedRecord {
  try {
    return JSON.parse(storage.getItem(IMPORTED_KEY) ?? '{}') as ImportedRecord
  } catch {
    return {}
  }
}

function songFromFile(file: LocalSongFile, order: number): Song {
  if (!isKeyChoice(file.key)) throw new Error(`Unsupported key ${file.key}`)
  const signature = TIME_SIGNATURES.find((item) => item.label === (file.time ?? '4/4'))
  if (!signature) throw new Error(`Unsupported time signature ${file.time}`)
  const id = slugifyTitle(file.title) as SongId
  const view = viewDraft(
    {
      title: file.title,
      key: file.key,
      beats: signature.beats,
      beatValue: signature.beatValue,
      tempo: String(file.tempo),
      pickup: file.pickup ? String(file.pickup) : '',
      notes: file.notes,
    },
    { existingIds: [], editing: { id, order }, nextOrder: order },
  )
  const problem = view.notesError ?? view.titleError ?? view.tempoError ?? view.pickupError
  if (problem || !view.saved) throw new Error(problem ?? 'Could not read the song')
  return view.saved
}

function sameNotes(a: Song, b: Song): boolean {
  return JSON.stringify({ ...a, order: 0 }) === JSON.stringify({ ...b, order: 0 })
}

/**
 * Adds songs from local files to the user's songs. A song the parent has since edited or
 * deleted in the dashboard is left alone; an untouched one picks up changes to its file.
 */
export async function importLocalSongs(
  files: readonly LocalSongFile[],
  database: ViolinDb = db,
  storage: Storage = localStorage,
): Promise<void> {
  const record = loadRecord(storage)
  const builtinIds = new Set<string>(BUILTIN_SONGS.map((song) => song.id))
  for (const file of files) {
    const id = slugifyTitle(file.title) as SongId
    if (builtinIds.has(id)) {
      console.warn(`Local song "${file.title}" has the same name as a built-in song; skipped.`)
      continue
    }
    const existing = await database.userSongs.get(id)
    const previous = record[id] ? (JSON.parse(record[id]) as Song) : null
    if (previous && !existing) continue
    if (previous && existing && !sameNotes(existing, previous)) continue
    if (!previous && existing) continue

    let song: Song
    try {
      const order = existing?.order ?? nextSongOrder(await database.userSongs.toArray())
      song = songFromFile(file, order)
    } catch (error) {
      console.warn(`Local song "${file.title}" could not be read:`, error)
      continue
    }
    if (existing && sameNotes(existing, song)) continue
    await database.userSongs.put(song)
    record[id] = JSON.stringify(song)
  }
  storage.setItem(IMPORTED_KEY, JSON.stringify(record))
}
