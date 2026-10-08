import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Staff } from '../../components/Staff'
import { db } from '../../store/db'
import { loadProfile, updateProfile } from '../../store/profile'
import { useAllSongs } from '../../songs/useSongs'
import {
  EMPTY_DRAFT,
  NOTE_EXAMPLE,
  TIME_SIGNATURES,
  KEYS,
  draftFromSong,
  isKeyChoice,
  nextSongOrder,
  skillTitles,
  viewDraft,
  type SongDraft,
} from './songDraft'

export default function SongEditorPage() {
  const params = useParams()
  const editingId = params.id
  const navigate = useNavigate()
  const songs = useAllSongs()
  const existing = editingId ? songs?.find((song) => song.id === editingId) : undefined
  const [draft, setDraft] = useState<SongDraft>(EMPTY_DRAFT)
  const [seeded, setSeeded] = useState(editingId === undefined)
  const [submitted, setSubmitted] = useState(false)
  const seededId = useRef<string | null>(null)

  useEffect(() => {
    if (!editingId || !existing || existing.source !== 'user') return
    if (seededId.current === editingId) return
    seededId.current = editingId
    setDraft(draftFromSong(existing))
    setSeeded(true)
  }, [editingId, existing])

  const context = useMemo(() => {
    if (!songs) return null
    return {
      existingIds: songs.map((song) => song.id).filter((id) => id !== existing?.id),
      editing: existing && existing.source === 'user' ? { id: existing.id, order: existing.order } : null,
      nextOrder: nextSongOrder(songs.filter((song) => song.source === 'user')),
    }
  }, [songs, existing])

  if (!songs) return <p className="parent-loading">Loading song…</p>
  if (editingId && !existing) {
    return (
      <>
        <h1>Song not found</h1>
        <Link to="/parent/songs">All songs</Link>
      </>
    )
  }
  if (existing?.source === 'builtin') {
    return (
      <>
        <h1>Built-in song</h1>
        <p>Built-in songs stay as they are. Add your own song if you want different notes.</p>
        <Link to="/parent/songs">All songs</Link>
      </>
    )
  }
  if (editingId && !seeded) return <p className="parent-loading">Loading song…</p>

  const view = context ? viewDraft(draft, context) : null
  const notesMessage = view?.notesError && (submitted || draft.notes.trim()) ? view.notesError : null
  const titleMessage = submitted ? view?.titleError : null

  function patch(next: Partial<SongDraft>) {
    setDraft((current) => ({ ...current, ...next }))
  }

  async function save() {
    setSubmitted(true)
    if (!view?.saved) return
    await db.userSongs.put(view.saved)
    navigate('/parent/songs')
  }

  async function remove() {
    if (!existing) return
    if (!window.confirm(`Delete ${existing.title}? This cannot be undone.`)) return
    await db.userSongs.delete(existing.id)
    const current = await loadProfile()
    if (current.assignedSongIds.includes(existing.id)) {
      await updateProfile({
        assignedSongIds: current.assignedSongIds.filter((id) => id !== existing.id),
      })
    }
    navigate('/parent/songs')
  }

  const signature = `${draft.beats}/${draft.beatValue}`

  return (
    <div className="editor">
      <form
        className="card editor-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <h1>{existing ? 'Edit song' : 'New song'}</h1>
        <Link to="/parent/songs">All songs</Link>
        <label className="parent-field" htmlFor="song-title">
          Title
        </label>
        <input
          id="song-title"
          value={draft.title}
          onChange={(event) => patch({ title: event.target.value })}
        />
        {titleMessage && <p role="alert">{titleMessage}</p>}

        <label className="parent-field" htmlFor="song-key">
          Key
        </label>
        <select
          id="song-key"
          value={draft.key}
          onChange={(event) => {
            if (isKeyChoice(event.target.value)) patch({ key: event.target.value })
          }}
        >
          {KEYS.map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </select>

        <label className="parent-field" htmlFor="song-time">
          Time signature
        </label>
        <select
          id="song-time"
          value={signature}
          onChange={(event) => {
            const match = TIME_SIGNATURES.find((item) => item.label === event.target.value)
            if (!match) return
            patch({ beats: match.beats, beatValue: match.beatValue })
          }}
        >
          {TIME_SIGNATURES.map((item) => (
            <option key={item.label} value={item.label}>
              {item.label}
            </option>
          ))}
        </select>

        <label className="parent-field" htmlFor="song-tempo">
          Tempo
        </label>
        <input
          id="song-tempo"
          inputMode="numeric"
          value={draft.tempo}
          onChange={(event) => patch({ tempo: event.target.value })}
        />
        {view?.tempoError && <p role="alert">{view.tempoError}</p>}

        <label className="parent-field" htmlFor="song-pickup">
          Pickup beats
        </label>
        <input
          id="song-pickup"
          inputMode="decimal"
          placeholder="None"
          value={draft.pickup}
          onChange={(event) => patch({ pickup: event.target.value })}
        />
        {view?.pickupError && <p role="alert">{view.pickupError}</p>}

        <label className="parent-field" htmlFor="song-notes">
          Notes
        </label>
        <textarea
          id="song-notes"
          rows={8}
          spellCheck={false}
          value={draft.notes}
          onChange={(event) => patch({ notes: event.target.value })}
        />
        {notesMessage && <p role="alert">{notesMessage}</p>}
        {view && view.warnings.length > 0 && (
          <ul className="editor-warnings">
            {view.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
        {view?.preview && (
          <p className="parent-muted">
            Skills: {skillTitles(view.preview.skills).join(', ') || 'none of these notes are on the path yet'}
          </p>
        )}

        <div className="editor-help">
          <p>
            Each note looks like A4:q. Write the pitch, a colon, then w, h, q, 8, or 16. A trailing dot makes it
            dotted. r is a rest. Put | between measures.
          </p>
          <p>Twinkle's first line:</p>
          <code>{NOTE_EXAMPLE}</code>
          <button type="button" className="secondary" onClick={() => patch({ notes: NOTE_EXAMPLE })}>
            Paste the example
          </button>
        </div>

        <div className="editor-actions">
          <button type="submit">Save song</button>
          {existing && (
            <button type="button" className="danger" onClick={() => void remove()}>
              Delete song
            </button>
          )}
        </div>
      </form>
      <div className="card editor-preview">
        <h2>Preview</h2>
        {view?.preview ? (
          <Staff song={view.preview} showFingerings showNoteNames />
        ) : (
          <p className="parent-empty">The staff shows up when the notes can be read.</p>
        )}
      </div>
    </div>
  )
}
