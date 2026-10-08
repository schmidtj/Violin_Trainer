import { Link } from 'react-router-dom'
import { skillMastery } from '../../store/progression'
import { usePracticeCalendar } from '../../store/stats'
import { nextSkill } from '../../music/skills'
import { useProfile } from '../../store/profile'
import { db } from '../../store/db'
import { useAllSongs } from '../../songs/useSongs'
import { useLiveQuery } from 'dexie-react-hooks'
import { buildHomePlan, countDueCards, statsBySong } from './plan'
import './home.css'

const EMOJI: Record<string, string> = {
  'Warm up': '🎻',
  'Note game': '🎵',
  "Today's song": '⭐',
  Review: '🔁',
}

export default function HomePage() {
  const profile = useProfile()
  const songs = useAllSongs()
  const calendar = usePracticeCalendar(1)
  const bundle = useLiveQuery(async () => {
    const [cards, attempts] = await Promise.all([db.noteCards.toArray(), db.songAttempts.toArray()])
    return { cards, attempts, now: Date.now() }
  })

  if (!profile || !songs || !calendar || !bundle) {
    return <p className="home-loading">Getting your practice ready…</p>
  }

  const upcoming = nextSkill(profile.unlockedSkills)
  const nextMastery = upcoming
    ? skillMastery(upcoming.id, { cards: bundle.cards, attempts: bundle.attempts, songs }).score
    : 0
  const plan = buildHomePlan({
    name: profile.name,
    streak: calendar.streak,
    unlocked: profile.unlockedSkills,
    songs,
    assignedIds: profile.assignedSongIds,
    stats: statsBySong(bundle.attempts),
    dueByMode: countDueCards(bundle.cards, bundle.now),
    nextMastery,
  })
  const progress = Math.round(plan.nextProgress * 100)

  return (
    <div className="home">
      <h1>{plan.greeting}</h1>
      <p className="home-streak">
        {plan.streak > 0
          ? `${plan.streak} ${plan.streak === 1 ? 'day' : 'days'} streak 🔥`
          : 'Practice today and start a streak'}
      </p>
      <section className="home-level card">
        <p>
          You're on <strong>{plan.levelTitle}</strong>
        </p>
        {plan.nextTitle ? (
          <>
            <p>Next up: {plan.nextTitle}</p>
            <div
              className="home-bar"
              role="meter"
              aria-label={`Progress toward ${plan.nextTitle}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <span style={{ width: `${progress}%` }} />
            </div>
          </>
        ) : (
          <p>You unlocked every skill on this path.</p>
        )}
      </section>
      <div className="home-tiles">
        {plan.tiles.map((tile) => (
          <Link key={tile.kicker} className="home-tile" data-tile={tile.kicker} to={tile.to}>
            <span className="home-emoji" aria-hidden="true">
              {EMOJI[tile.kicker]}
            </span>
            <small>{tile.kicker}</small>
            {tile.label}
          </Link>
        ))}
      </div>
    </div>
  )
}
