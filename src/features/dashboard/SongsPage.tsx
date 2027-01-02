import { Link } from 'react-router-dom'
import type { SongId } from '../../music/song'
import { loadProfile, updateProfile, useProfile } from '../../store/profile'
import { useAllSongs } from '../../songs/useSongs'
import { skillTitles } from './songDraft'

export default function SongsPage() {
  const profile = useProfile()
  const songs = useAllSongs()
  if (!profile || !songs) return <p className="parent-loading">Loading songs…</p>

  async function setAssigned(id: SongId, on: boolean) {
    const current = await loadProfile()
    const ids = new Set(current.assignedSongIds)
    if (on) ids.add(id)
    else ids.delete(id)
    await updateProfile({ assignedSongIds: [...ids] })
  }

  return (
    <div className="parent-songs">
      <div className="parent-songs-head">
        <h1>Songs</h1>
        <Link className="parent-add" to="/parent/songs/new">
          Add a song
        </Link>
      </div>
      <ul className="song-list">
        {songs.map((song) => (
          <li key={song.id} className="card song-row">
            <div>
              <strong>{song.title}</strong>
              <span className="song-source">{song.source === 'user' ? 'Yours' : 'Built-in'}</span>
              <p className="parent-muted">{skillTitles(song.skills).join(', ') || 'No path skills yet'}</p>
            </div>
            <label className="assign-toggle">
              <input
                type="checkbox"
                checked={profile.assignedSongIds.includes(song.id)}
                onChange={(event) => {
                  void setAssigned(song.id, event.target.checked)
                }}
              />
              Assigned by teacher
            </label>
            <div className="song-row-actions">
              <Link to={`/parent/songs/${encodeURIComponent(song.id)}/analysis`}>Analyze</Link>
              {song.source === 'user' && (
                <Link to={`/parent/songs/${encodeURIComponent(song.id)}/edit`}>Edit</Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
