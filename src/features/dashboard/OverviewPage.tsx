import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Fingerboard } from '../../components/Fingerboard'
import { SKILLS, nextSkill } from '../../music/skills'
import type { Song } from '../../music/song'
import { db, type Profile } from '../../store/db'
import { skillMastery } from '../../store/progression'
import { useProfile } from '../../store/profile'
import {
  songStats,
  useIntonation,
  useMostMissedNotes,
  usePracticeCalendar,
  useSongStats,
  useTroubleMeasures,
  type AccuracyTrend,
  type DayMinutes,
} from '../../store/stats'
import { useAllSongs } from '../../songs/useSongs'
import { intonationSentence, missedNoteLabel, whatToWorkOnNext } from './advice'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

const TREND: Record<AccuracyTrend, { label: string }> = {
  up: { label: 'Improving' },
  down: { label: 'Slipping' },
  flat: { label: 'Steady' },
  none: { label: 'Not enough tries yet' },
}

function TrendMark({ trend }: { trend: AccuracyTrend }) {
  const label = TREND[trend].label
  if (trend === 'none' || trend === 'flat') {
    return (
      <span className={`trend trend-${trend}`} aria-label={label} title={label}>
        {trend === 'none' ? '·' : '–'}
      </span>
    )
  }
  return (
    <span className={`trend trend-${trend}`} aria-label={label} title={label}>
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M6 1.5 10.5 9.5H1.5Z" />
      </svg>
    </span>
  )
}

function formatPct(value: number): string {
  return `${Math.round(value * 100)}%`
}

function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function minutesThisWeek(days: readonly DayMinutes[]): number {
  const today = days[days.length - 1]?.date
  if (!today) return 0
  const [year, month, day] = today.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  const weekday = date.getDay()
  const offset = weekday === 0 ? -6 : 1 - weekday
  const monday = new Date(year, month - 1, day + offset)
  const monthText = String(monday.getMonth() + 1).padStart(2, '0')
  const dayText = String(monday.getDate()).padStart(2, '0')
  const start = `${monday.getFullYear()}-${monthText}-${dayText}`
  return days.reduce((sum, entry) => (entry.date >= start ? sum + entry.minutes : sum), 0)
}

function mondayIndex(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  const weekday = new Date(year, month - 1, day).getDay()
  return weekday === 0 ? 6 : weekday - 1
}

function heatColor(minutes: number, max: number): string {
  if (minutes <= 0 || max <= 0) return '#f4f0fa'
  const shade = 0.28 + 0.72 * Math.min(1, minutes / max)
  return `rgb(122 76 194 / ${shade})`
}

export default function OverviewPage() {
  const profile = useProfile()
  const songs = useAllSongs()
  const calendar = usePracticeCalendar(28)
  const attemptIds = useLiveQuery(async () => {
    const rows = await db.songAttempts.toArray()
    return [...new Set(rows.map((row) => row.songId))]
  })
  const [picked, setPicked] = useState<string | null>(null)

  if (!profile || !songs || !calendar || !attemptIds) {
    return (
      <>
        <h1>How practice is going</h1>
        <p className="parent-loading">Loading practice…</p>
      </>
    )
  }

  const choices = songs
    .filter((song) => attemptIds.includes(song.id))
    .sort((a, b) => a.order - b.order)
  const focus = choices.find((song) => song.id === picked) ?? choices[0] ?? null

  return (
    <div className="parent-widgets">
      <h1 className="span-2">How practice is going</h1>
      <Calendar days={calendar.days} streak={calendar.streak} />
      <SongTable choices={choices} />
      <MissedNotes />
      <Trouble focus={focus} choices={choices} onPick={setPicked} />
      <Intonation songs={songs} />
      <NextWork profile={profile} songs={songs} focus={focus} />
      <SkillPath profile={profile} songs={songs} />
    </div>
  )
}

function Calendar({ days, streak }: { days: DayMinutes[]; streak: number }) {
  const total = days.reduce((sum, day) => sum + day.minutes, 0)
  const week = minutesThisWeek(days)
  const max = days.reduce((peak, day) => Math.max(peak, day.minutes), 0)
  const lead = days[0] ? mondayIndex(days[0].date) : 0
  return (
    <section className="card span-2">
      <h2>Practice calendar</h2>
      <p className="parent-stats">
        <strong>{formatMinutes(week)} min this week</strong>
        <span>{streak === 0 ? 'No streak yet' : `${streak}-day streak 🔥`}</span>
      </p>
      {total === 0 ? (
        <p className="parent-empty">No practice minutes yet. The squares fill in when she plays.</p>
      ) : (
        <>
          <div className="heat-weekdays" aria-hidden="true">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="heat" role="img" aria-label="Minutes practiced each day for the last 4 weeks">
            {Array.from({ length: lead }, (_, index) => (
              <span key={`pad-${index}`} className="heat-pad" />
            ))}
            {days.map((day, index) => (
              <span
                key={day.date}
                className={index === days.length - 1 ? 'heat-today' : undefined}
                style={{ background: heatColor(day.minutes, max) }}
                title={`${day.date}: ${formatMinutes(day.minutes)} min`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function SongTable({ choices }: { choices: Song[] }) {
  return (
    <section className="card span-2">
      <h2>By song</h2>
      {choices.length === 0 ? (
        <p className="parent-empty">No song attempts yet.</p>
      ) : (
        <table className="parent-table">
          <thead>
            <tr>
              <th>Song</th>
              <th>Attempts</th>
              <th>Best</th>
              <th>Latest</th>
              <th>Trend</th>
            </tr>
          </thead>
          <tbody>
            {choices.map((song) => (
              <SongStatRow key={song.id} song={song} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function SongStatRow({ song }: { song: Song }) {
  const stat = useSongStats(song.id)
  return (
    <tr>
      <td>
        <Link to={`/parent/songs/${encodeURIComponent(song.id)}/analysis`}>{song.title}</Link>
      </td>
      <td>{stat ? stat.attempts : '…'}</td>
      <td>{stat ? formatPct(stat.best ?? 0) : '…'}</td>
      <td>{stat ? formatPct(stat.recent ?? 0) : '…'}</td>
      <td>{stat ? <TrendMark trend={stat.trend} /> : '…'}</td>
    </tr>
  )
}

function MissedNotes() {
  const notes = useMostMissedNotes(5)
  if (notes === undefined) return <section className="card"><h2>Missed notes</h2><p>Loading…</p></section>
  const top = notes[0]
  const label = top ? missedNoteLabel(top) : null
  return (
    <section className="card">
      <h2>Missed notes</h2>
      {notes.length === 0 ? (
        <p className="parent-empty">No missed notes yet. They show up after a song.</p>
      ) : (
        <>
          {label?.placement && (
            <Fingerboard
              size="md"
              marks={[
                {
                  string: label.placement.string,
                  spot: label.placement.spot,
                  tone: 'hint',
                  label: label.name,
                },
              ]}
            />
          )}
          <ul className="parent-list">
            {notes.map((note) => {
              const item = missedNoteLabel(note)
              return (
                <li key={note.midi}>
                  <strong>{item.name}</strong>
                  <span>{item.where}</span>
                  <span>{note.wrong + note.missed} times</span>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}

function Trouble({
  focus,
  choices,
  onPick,
}: {
  focus: Song | null
  choices: Song[]
  onPick: (id: string) => void
}) {
  const spots = useTroubleMeasures(focus ?? undefined)
  return (
    <section className="card">
      <h2>Tricky measures</h2>
      {choices.length === 0 ? (
        <p className="parent-empty">Play a song and the tricky measures will land here.</p>
      ) : (
        <>
          <label className="parent-field" htmlFor="trouble-song">
            Song
          </label>
          <select
            id="trouble-song"
            value={focus?.id ?? ''}
            onChange={(event) => onPick(event.target.value)}
          >
            {choices.map((song) => (
              <option key={song.id} value={song.id}>
                {song.title}
              </option>
            ))}
          </select>
          {spots === undefined ? (
            <p>Loading…</p>
          ) : spots.length === 0 ? (
            <p className="parent-empty">Nothing looks tricky in this song yet.</p>
          ) : (
            <ol className="parent-list">
              {spots.slice(0, 5).map((spot) => (
                <li key={spot.measure}>
                  Measure {spot.measure + 1}
                  <span>{spot.count} times</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  )
}

function Intonation({ songs }: { songs: Song[] }) {
  const spots = useIntonation(songs)
  return (
    <section className="card">
      <h2>Intonation</h2>
      {spots === undefined ? (
        <p>Loading…</p>
      ) : spots.length === 0 ? (
        <p className="parent-empty">No intonation readings yet. They come from song practice with the microphone.</p>
      ) : (
        <ul className="parent-list">
          {spots.slice(0, 6).map((spot) => (
            <li key={`${spot.string}-${spot.spot}`}>{intonationSentence(spot)}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

function NextWork({ profile, songs, focus }: { profile: Profile; songs: Song[]; focus: Song | null }) {
  const missed = useMostMissedNotes(5)
  const intonation = useIntonation(songs)
  const trouble = useTroubleMeasures(focus ?? undefined)
  const slipping = useLiveQuery(async () => {
    const attempts = await db.songAttempts.toArray()
    const groups = new Map<string, typeof attempts>()
    for (const attempt of attempts) {
      const list = groups.get(attempt.songId) ?? []
      list.push(attempt)
      groups.set(attempt.songId, list)
    }
    return songs
      .filter((song) => songStats(groups.get(song.id) ?? []).trend === 'down')
      .sort((a, b) => {
        const recentA = songStats(groups.get(a.id) ?? []).recent ?? 1
        const recentB = songStats(groups.get(b.id) ?? []).recent ?? 1
        return recentA - recentB
      })
      .map((song) => ({ title: song.title }))
  }, [songs])

  const ready = missed && intonation && trouble && slipping
  const lines = ready
    ? whatToWorkOnNext({
        intonation,
        missed,
        trouble: trouble[0] && focus ? [{ songTitle: focus.title, measure: trouble[0].measure }] : [],
        slipping,
        nextSkillTitle: nextSkill(profile.unlockedSkills)?.title ?? null,
      })
    : null

  return (
    <section className="card">
      <h2>What to work on next</h2>
      {lines === null ? (
        <p>Loading…</p>
      ) : lines.length === 0 ? (
        <p className="parent-empty">Nothing to suggest yet. A practice session will fill this in.</p>
      ) : (
        <ol className="parent-next">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      )}
    </section>
  )
}

function SkillPath({ profile, songs }: { profile: Profile; songs: Song[] }) {
  const rows = useLiveQuery(async () => {
    const [cards, attempts, stored] = await Promise.all([
      db.noteCards.toArray(),
      db.songAttempts.toArray(),
      db.userSongs.toArray(),
    ])
    const playing = [...songs, ...stored.filter((song) => !songs.some((item) => item.id === song.id))]
    return SKILLS.map((skill) => ({
      skill,
      mastery: skillMastery(skill.id, { cards, attempts, songs: playing }),
    }))
  }, [songs])
  const current = [...SKILLS].reverse().find((skill) => profile.unlockedSkills.includes(skill.id))
  const upcoming = nextSkill(profile.unlockedSkills)

  return (
    <section className="card span-2">
      <h2>Skill path</h2>
      {rows === undefined ? (
        <p>Loading skills…</p>
      ) : (
        <ol className="skill-path">
          {rows.map(({ skill, mastery }) => {
            const unlocked = profile.unlockedSkills.includes(skill.id)
            const percent = Math.round(mastery.score * 100)
            const mark =
              skill.id === current?.id ? 'current' : skill.id === upcoming?.id ? 'next' : unlocked ? 'open' : 'locked'
            return (
              <li key={skill.id} className={`skill-row skill-${mark}`}>
                <div className="skill-head">
                  <strong>{skill.title}</strong>
                  <span>{mastery.mastered ? 'Mastered' : unlocked ? 'Unlocked' : 'Locked'}</span>
                </div>
                <p className="parent-muted">{skill.description}</p>
                <div
                  className="skill-bar"
                  role="meter"
                  aria-label={skill.title}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                >
                  <span style={{ width: `${percent}%` }} />
                </div>
                {unlocked && mastery.reasons.length > 0 && (
                  <ul className="parent-reasons">
                    {mastery.reasons.slice(0, 3).map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                    {mastery.reasons.length > 3 && <li>And {mastery.reasons.length - 3} more.</li>}
                  </ul>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
