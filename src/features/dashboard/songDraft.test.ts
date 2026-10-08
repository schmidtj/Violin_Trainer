import { describe, expect, it } from 'vitest'
import type { SongId } from '../../music/song'
import { EMPTY_DRAFT, songIdForTitle, viewDraft } from './songDraft'

const fresh = { existingIds: [] as string[], editing: null, nextOrder: 4 }

describe('song draft', () => {
  it('rejects a token with no duration', () => {
    const view = viewDraft({ ...EMPTY_DRAFT, title: 'X', notes: 'nope' }, fresh)
    expect(view.notesError).toBe('Missing duration in token: nope')
    expect(view.saved).toBeNull()
    expect(view.preview).toBeNull()
  })

  it('warns when a note is outside first position and still builds the song', () => {
    const view = viewDraft({ ...EMPTY_DRAFT, title: 'Low', notes: 'F3:q' }, fresh)
    expect(view.notesError).toBeNull()
    expect(view.warnings).toEqual(['F3 is outside first position.'])
    expect(view.saved?.title).toBe('Low')
    expect(view.saved?.skills).toEqual([])
    expect(view.saved?.source).toBe('user')
  })

  it('keeps the saved id when the title changes', () => {
    const view = viewDraft(
      { ...EMPTY_DRAFT, title: 'New name', notes: 'A4:q' },
      { existingIds: ['twinkle'], editing: { id: 'my-song' as SongId, order: 20 }, nextOrder: 99 },
    )
    expect(view.saved?.id).toBe('my-song')
    expect(view.saved?.order).toBe(20)
  })

  it('adds a suffix when the title slug is taken', () => {
    expect(songIdForTitle('My Song', [])).toBe('my-song')
    expect(songIdForTitle('My Song', ['my-song'])).toBe('my-song-2')
    expect(songIdForTitle('!!!', [])).toBe('song')
  })
})
