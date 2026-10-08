import { afterEach, describe, expect, it } from 'vitest'
import type { SongId } from '../music/song'
import { ViolinDb } from './db'
import { importLocalSongs, type LocalSongFile } from './localSongs'

const opened: ViolinDb[] = []

function freshDb(): ViolinDb {
  const database = new ViolinDb(`test-${Math.random().toString(36).slice(2)}`)
  opened.push(database)
  return database
}

function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  }
}

afterEach(() => {
  for (const database of opened) database.close()
  opened.length = 0
})

const SONG: LocalSongFile = { title: 'My Tune', key: 'A', tempo: 60, notes: 'A4:q B4:q C#5:h' }
const ID = 'my-tune' as SongId

describe('importLocalSongs', () => {
  it('adds a new song as a user song', async () => {
    const database = freshDb()
    await importLocalSongs([SONG], database, memoryStorage())
    const song = await database.userSongs.get(ID)
    expect(song?.source).toBe('user')
    expect(song?.tempoBpm).toBe(60)
    expect(song?.timeSignature).toEqual([4, 4])
    expect(song?.measures[0]).toHaveLength(3)
  })

  it('picks up changes to the file when the parent has not edited the song', async () => {
    const database = freshDb()
    const storage = memoryStorage()
    await importLocalSongs([SONG], database, storage)
    const order = (await database.userSongs.get(ID))!.order
    await importLocalSongs([{ ...SONG, notes: 'A4:w' }], database, storage)
    const song = await database.userSongs.get(ID)
    expect(song?.measures[0]).toHaveLength(1)
    expect(song?.order).toBe(order)
  })

  it('leaves a song the parent edited', async () => {
    const database = freshDb()
    const storage = memoryStorage()
    await importLocalSongs([SONG], database, storage)
    await database.userSongs.update(ID, { tempoBpm: 90 })
    await importLocalSongs([{ ...SONG, notes: 'A4:w' }], database, storage)
    const song = await database.userSongs.get(ID)
    expect(song?.tempoBpm).toBe(90)
    expect(song?.measures[0]).toHaveLength(3)
  })

  it('does not bring back a song the parent deleted', async () => {
    const database = freshDb()
    const storage = memoryStorage()
    await importLocalSongs([SONG], database, storage)
    await database.userSongs.delete(ID)
    await importLocalSongs([SONG], database, storage)
    expect(await database.userSongs.get(ID)).toBeUndefined()
  })

  it('does not overwrite a song the parent made with the same title', async () => {
    const database = freshDb()
    await importLocalSongs([SONG], database, memoryStorage())
    await database.userSongs.update(ID, { tempoBpm: 100 })
    await importLocalSongs([{ ...SONG, notes: 'A4:w' }], database, memoryStorage())
    expect((await database.userSongs.get(ID))?.tempoBpm).toBe(100)
  })

  it('skips unreadable files and built-in names without stopping', async () => {
    const database = freshDb()
    await importLocalSongs(
      [{ ...SONG, title: 'Broken', notes: 'Z9:q' }, { ...SONG, title: 'Twinkle' }, SONG],
      database,
      memoryStorage(),
    )
    expect(await database.userSongs.get('broken' as SongId)).toBeUndefined()
    expect(await database.userSongs.get(ID)).toBeDefined()
  })
})
