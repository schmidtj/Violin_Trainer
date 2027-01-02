import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { starsFor } from '../../music/feedback'
import { analyzeSongHistory, hasActiveParentPins } from '../../music/masteryAnalysis'
import { buildSongPlan } from '../../music/sections'
import { SKILL_BY_ID, type SkillId } from '../../music/skills'
import type { Song } from '../../music/song'
import { remainingPolishDrillSteps } from '../../music/songAnalysis'
import { isSongUnlocked, useAllSongs } from '../../songs/useSongs'
import { useProfile } from '../../store/profile'
import { useSongProgress } from '../../store/songProgress'
import { songStats, useSongAttempts } from '../../store/stats'
import { StarRow } from './ResultsCard'
import './practice.css'

export default function SongListPage() {
  const songs = useAllSongs()
  const profile = useProfile()
  if (!songs || !profile) return <p className="practice-wait">Getting your songs ready…</p>

  const assigned = profile.assignedSongIds.flatMap((id) => songs.filter((s) => s.id === id))
  const rest = songs.filter((s) => !profile.assignedSongIds.includes(s.id))
  const unlocked = rest.filter((s) => isSongUnlocked(s, profile.unlockedSkills))
  const locked = rest.filter((s) => !isSongUnlocked(s, profile.unlockedSkills))
  const neededSkill = (song: Song) => song.skills.find((s) => !profile.unlockedSkills.includes(s))

  return (
    <div className="song-list">
      <h1>Pick a song 🎶</h1>
      {assigned.length > 0 && <SongShelf title="From your teacher" songs={assigned} />}
      {unlocked.length > 0 && <SongShelf title="Your songs" songs={unlocked} />}
      {locked.length > 0 && (
        <section aria-label="Coming soon">
          <h2>Coming soon</h2>
          <ul className="song-grid">
            {locked.map((song) => (
              <li key={song.id}>
                <LockedSong song={song} skill={neededSkill(song)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function SongShelf({ title, songs }: { title: string; songs: readonly Song[] }) {
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      <ul className="song-grid">
        {songs.map((song) => (
          <li key={song.id}>
            <SongCard song={song} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function SongCard({ song }: { song: Song }) {
  const plan = useMemo(() => buildSongPlan(song), [song])
  const progress = useSongProgress(song.id, plan)
  const attempts = useSongAttempts(song.id)
  const stats = useMemo(() => (attempts ? songStats(attempts) : undefined), [attempts])
  const masteryAnalysis = useMemo(
    () => analyzeSongHistory(song, plan, attempts ?? []),
    [song, plan, attempts],
  )
  const showFocusPlan =
    !masteryAnalysis.unlocked && hasActiveParentPins(progress?.parentFocus) && plan.stages.length > 1
  const inProgress =
    progress && !progress.completed && (progress.stageIndex > 0 || progress.sectionIndex > 0 || progress.repsDone > 0)
  const currentStage = progress ? plan.stages[progress.stageIndex] : undefined
  const activePolish =
    progress?.polishRound && !progress.polishRound.completed ? progress.polishRound : undefined
  const spotsLeft = activePolish
    ? activePolish.steps.filter((s) => s.kind === 'isolate' && !s.completed).length
    : 0
  const drillsLeft = activePolish ? remainingPolishDrillSteps(activePolish) : 0
  const polishLabel =
    spotsLeft > 0
      ? `✨ ${spotsLeft} ${spotsLeft === 1 ? 'spot' : 'spots'} to polish`
      : drillsLeft > 0
        ? `✨ ${drillsLeft} ${drillsLeft === 1 ? 'step' : 'steps'} to polish`
        : '✨ Full song ready'

  return (
    <Link to={`/songs/${song.id}`} className="card song-card">
      <span className="song-card-title">{song.title}</span>
      {stats?.best != null ? (
        <StarRow stars={starsFor(stats.best)} />
      ) : inProgress && currentStage ? (
        <span className="song-card-progress">
          Stage {progress.stageIndex + 1}/{plan.stages.length} · {currentStage.title}
        </span>
      ) : (
        <span className="song-card-new">New!</span>
      )}
      {activePolish && <span className="song-card-polish">{polishLabel}</span>}
      {masteryAnalysis.unlocked && plan.stages.length > 1 ? (
        <span className={masteryAnalysis.allMastered ? 'song-card-mastery is-mastered' : 'song-card-mastery'}>
          {masteryAnalysis.allMastered
            ? '🏆 Mastered'
            : `🎯 ${masteryAnalysis.masteredCount}/${masteryAnalysis.totalSections} mastered`}
        </span>
      ) : (
        showFocusPlan && <span className="song-card-mastery">🎯 Focus plan</span>
      )}
    </Link>
  )
}

function LockedSong({ song, skill }: { song: Song; skill: SkillId | undefined }) {
  return (
    <div className="card song-card is-locked" aria-disabled>
      <span className="song-card-title">
        <span aria-hidden>🔒 </span>
        {song.title}
      </span>
      {skill && <span className="song-card-need">Learn {SKILL_BY_ID[skill].title} first</span>}
    </div>
  )
}
