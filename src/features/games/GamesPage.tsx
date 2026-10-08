import { useLiveQuery } from 'dexie-react-hooks'
import { Link, Route, Routes } from 'react-router-dom'
import { useProfile } from '../../store/profile'
import { GameRound } from './GameRound'
import { GAMES } from './modes'
import { knownInBox } from './round'
import './games.css'

const GAME_ORDER = [GAMES.name, GAMES.find, GAMES.play] as const

function knowLine(row: { known: number; total: number } | undefined): string {
  if (!row) return 'Counting your notes...'
  if (row.total === 0) return 'No notes yet'
  return `You know ${row.known} of ${row.total} notes`
}

function GamePicker() {
  const profile = useProfile()
  const stats = useLiveQuery(async () => {
    if (!profile) return null
    const name = await knownInBox('name', profile.unlockedSkills)
    const find = await knownInBox('find', profile.unlockedSkills)
    const play = await knownInBox('play', profile.unlockedSkills)
    return { name, find, play }
  }, [profile])

  if (!profile) return <p className="game-wait">Getting your notes...</p>

  return (
    <div className="game-picker-page">
      <h1>Games</h1>
      <p className="picker-intro">Pick a game.</p>
      <div className="game-picker">
        {GAME_ORDER.map((game) => (
          <Link key={game.mode} to={game.mode} className="game-card">
            <h2>{game.title}</h2>
            <p>{game.blurb}</p>
            <p className="know-count">{knowLine(stats?.[game.mode])}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}

export default function GamesPage() {
  return (
    <Routes>
      <Route index element={<GamePicker />} />
      <Route path="name" element={<GameRound game={GAMES.name} />} />
      <Route path="find" element={<GameRound game={GAMES.find} />} />
      <Route path="play" element={<GameRound game={GAMES.play} />} />
    </Routes>
  )
}
