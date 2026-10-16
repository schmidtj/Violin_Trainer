import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { playMelody, type Playback } from '../../audio/synth'
import type { DetectedNote } from '../../audio/types'
import type { ListenerStatus } from '../../audio/useListener'
import { Fingerboard, type FingerMark } from '../../components/Fingerboard'
import { Staff } from '../../components/Staff'
import { TuningMeter } from '../../components/TuningMeter'
import type { NoteVerdict } from '../../music/results'
import type { SkillId } from '../../music/skills'
import { playableNotes, type Song } from '../../music/song'
import { BUILTIN_SONGS } from '../../songs/library'
import { useAllSongs } from '../../songs/useSongs'
import type { SongAttempt } from '../../store/db'
import { recordSession, recordSongAttempt } from '../../store/history'
import { useProfile } from '../../store/profile'
import { checkAndApplyUnlocks } from '../../store/progression'
import { Celebration } from '../shared/Celebration'
import { SimPanel } from '../shared/SimPanel'
import { useNoteInput } from '../shared/useNoteInput'
import { coach, targetPlacement, targetWords } from './coaching'
import {
  attemptFrom,
  initPractice,
  LOOP_REPS,
  phaseReducer,
  playableMeasures,
  practiceReducer,
  type MicTrouble,
  type Phase,
  type Setup,
} from './practiceState'
import { ResultsCard, StarRow } from './ResultsCard'
import './practice.css'

export default function PracticePage() {
  const { songId } = useParams()
  const songs = useAllSongs()
  const profile = useProfile()
  if (!songs || !profile) return <p className="practice-wait">Getting your music ready…</p>
  const song = songs.find((s) => s.id === songId)
  if (!song) {
    return (
      <div className="card practice-missing">
        <h1>Hmm, I can't find that song.</h1>
        <Link to="/songs" className="practice-back">
          ← Pick a song
        </Link>
      </div>
    )
  }
  return <SongPractice key={song.id} song={song} centsTolerance={profile.centsTolerance} />
}

const MODES: { setup: (measure: number) => Setup; label: string; icon: string }[] = [
  { setup: () => ({ mode: 'wait' }), label: 'Wait for me', icon: '🐢' },
  { setup: (measure) => ({ mode: 'loop', measure }), label: 'Practice a measure', icon: '🔁' },
  { setup: () => ({ mode: 'play-through' }), label: 'Play it all', icon: '🎵' },
]

async function saveAttempt(attempt: SongAttempt): Promise<SkillId | null> {
  await recordSongAttempt(attempt)
  await recordSession({
    kind: 'song',
    startedAt: attempt.startedAt,
    endedAt: attempt.startedAt + attempt.durationMs,
    detail: attempt.songId,
    score: attempt.accuracy,
  })
  return checkAndApplyUnlocks(BUILTIN_SONGS)
}

function SongPractice({ song, centsTolerance }: { song: Song; centsTolerance: number }) {
  const allNotes = useMemo(() => playableNotes(song), [song])
  const measures = useMemo(() => playableMeasures(allNotes), [allNotes])
  const [practice, send] = useReducer(practiceReducer, undefined, () =>
    initPractice(allNotes, { mode: 'wait' }, centsTolerance),
  )
  const [phase, go] = useReducer(phaseReducer, { name: 'idle' })
  const [slow, setSlow] = useState(false)
  const [unlocked, setUnlocked] = useState<SkillId | null>(null)
  const [heldNote, setHeldNote] = useState<DetectedNote | null>(null)
  const playback = useRef<Playback | null>(null)
  const [params] = useSearchParams()
  const simulating = import.meta.env.DEV && params.has('sim')

  const listening = phase.name === 'listening'
  const input = useNoteInput((e) => {
    if (!listening) return
    if (e.type === 'note-start') setHeldNote(e.note)
    if (e.type === 'note-end') setHeldNote(null)
    if (e.type !== 'note-update') send(e)
  })
  const { start, stop, status } = input

  useEffect(() => {
    if (listening) void start()
    else stop()
  }, [listening, start, stop])

  useEffect(() => {
    // The sim panel stands in for a violin, so a missing mic shouldn't stop it from being heard.
    if (simulating) return
    if (status === 'denied' || status === 'error') go({ type: 'mic-failed', trouble: status })
  }, [status, simulating])

  useEffect(() => () => playback.current?.stop(), [])

  const { setup, follower } = practice

  function save(attempt: SongAttempt) {
    saveAttempt(attempt)
      .then((skill) => skill && setUnlocked(skill))
      .catch((err: unknown) => console.error('Could not save the attempt', err))
  }

  function endAttempt() {
    if (phase.name !== 'listening') return
    const now = Date.now()
    const done = attemptFrom(practice, song.id, phase.repStartedAt, now)
    if (setup.mode === 'loop') {
      if (follower.status !== 'finished' || !done) {
        go(phase.reps.length ? { type: 'finished', card: { kind: 'loop', measure: setup.measure, reps: phase.reps } } : { type: 'stop' })
        return
      }
      save(done.attempt)
      go({ type: 'rep-done', stars: done.summary.stars, measure: setup.measure, at: now })
      send({ type: 'restart' })
      return
    }
    if (!done) {
      go({ type: 'stop' })
      return
    }
    save(done.attempt)
    go({ type: 'finished', card: { kind: 'song', summary: done.summary, partial: follower.status !== 'finished' } })
  }

  const onFinished = useEffectEvent(endAttempt)
  const finishedWhileListening = listening && follower.status === 'finished'
  useEffect(() => {
    if (finishedWhileListening) onFinished()
  }, [finishedWhileListening])

  function stopDemo() {
    playback.current?.stop()
    playback.current = null
  }

  function listen(next?: Setup) {
    // Only ever called from click handlers; the purity rule can't see that through the results card props.
    // oxlint-disable-next-line react/purity
    const now = Date.now()
    stopDemo()
    send(next ? { type: 'setup', setup: next } : { type: 'restart' })
    go({ type: 'listen', at: now })
  }

  function choose(next: Setup) {
    stopDemo()
    if (phase.name !== 'idle') go({ type: 'stop' })
    send({ type: 'setup', setup: next })
  }

  function listenFirst() {
    stopDemo()
    const notes = follower.notes
    const firstBeat = notes[0]?.startBeat ?? 0
    go({ type: 'demo-start' })
    playback.current = playMelody(
      notes.map((n) => ({ midi: n.midi, beats: n.beats, startBeat: n.startBeat - firstBeat })),
      slow ? song.tempoBpm / 2 : song.tempoBpm,
      {
        onNote: (i) => go({ type: 'demo-note', index: notes[i].index }),
        onEnd: () => {
          playback.current = null
          go({ type: 'stop' })
        },
      },
    )
  }

  const hereMeasure = (follower.notes[follower.position] ?? follower.notes[0])?.measureIndex ?? 0
  const loopMeasure = setup.mode === 'loop' ? setup.measure : null
  const measureRange = useMemo(
    () => (loopMeasure === null ? undefined : ([loopMeasure, loopMeasure] as const)),
    [loopMeasure],
  )
  const verdicts = useMemo(() => {
    const out: Partial<Record<number, NoteVerdict>> = {}
    follower.results.slice(0, follower.position).forEach((r) => (out[r.index] = r.verdict))
    return out
  }, [follower.results, follower.position])

  const currentIndex =
    phase.name === 'demo'
      ? (phase.index ?? undefined)
      : phase.name === 'results'
        ? undefined
        : follower.notes[follower.position]?.index

  const coaching = coach(song, follower)
  const activeNote =
    phase.name === 'demo'
      ? phase.index !== null
        ? allNotes[phase.index]
        : undefined
      : follower.notes[follower.position]
  const activeSpot = activeNote && targetPlacement(song, activeNote)
  const marks: FingerMark[] = listening
    ? coaching.marks
    : phase.name === 'idle'
      ? coaching.marks.filter((m) => m.tone === 'target')
      : activeSpot
        ? [{ string: activeSpot.string, spot: activeSpot.spot.id, tone: 'target' }]
        : []
  const sounding = input.currentNote ?? heldNote
  const expected = follower.sounding ? follower.notes[follower.sounding.index] : follower.notes[follower.position]
  const liveCents =
    listening && sounding && expected && (sounding.midi - expected.midi) % 12 === 0 ? sounding.cents : null

  const measureStep = (delta: number) => {
    if (loopMeasure === null) return
    const at = measures.indexOf(loopMeasure)
    const next = measures[at + delta]
    if (next !== undefined) choose({ mode: 'loop', measure: next })
  }

  return (
    <div className="practice">
      <header className="practice-head">
        <Link to="/songs" className="practice-back" aria-label="Back to songs">
          ←
        </Link>
        <h1>{song.title}</h1>
      </header>

      <div className="practice-modes" role="radiogroup" aria-label="How do you want to practice?">
        {MODES.map((m) => {
          const next = m.setup(loopMeasure ?? hereMeasure)
          const selected = next.mode === setup.mode
          return (
            <button
              key={next.mode}
              role="radio"
              aria-checked={selected}
              className={selected ? 'practice-mode is-on' : 'practice-mode'}
              onClick={() => !selected && choose(next)}
            >
              <span aria-hidden>{m.icon}</span> {m.label}
            </button>
          )
        })}
      </div>

      {loopMeasure !== null && (
        <div className="practice-measure">
          <button className="secondary" aria-label="Previous measure" disabled={loopMeasure === measures[0]} onClick={() => measureStep(-1)}>
            ◀
          </button>
          <span>
            Measure {loopMeasure + 1} <small>of {song.measures.length}</small>
          </span>
          <button
            className="secondary"
            aria-label="Next measure"
            disabled={loopMeasure === measures[measures.length - 1]}
            onClick={() => measureStep(1)}
          >
            ▶
          </button>
          {phase.name === 'listening' && (
            <span className="practice-reps" aria-label={`${phase.reps.length} of ${LOOP_REPS} times`}>
              <StarRow stars={phase.reps.length} />
            </span>
          )}
        </div>
      )}

      {phase.name === 'results' ? (
        <>
          <section className="card practice-staff">
            <Staff
              song={song}
              measureRange={measureRange}
              currentIndex={currentIndex}
              verdicts={verdicts}
              showFingerings
              showNoteNames
            />
          </section>
          <ResultsCard
            card={phase.card}
            onAgain={() => listen()}
            onListen={listenFirst}
            onPracticeMeasure={(measure) => listen({ mode: 'loop', measure })}
            onPlayAll={() => listen({ mode: 'play-through' })}
          />
        </>
      ) : (
        <div className="practice-workspace">
          <div className="practice-main">
            <section className="card practice-controls">
              <div className="practice-toolbar">
                {phase.name === 'demo' ? (
                  <button
                    className="practice-go"
                    onClick={() => {
                      stopDemo()
                      go({ type: 'stop' })
                    }}
                  >
                    ⏹ Stop the music
                  </button>
                ) : listening ? (
                  <button className="practice-go is-stop" onClick={endAttempt}>
                    ⏹ Stop
                  </button>
                ) : (
                  <button className="practice-go" onClick={() => listen()}>
                    🎻 Start playing
                  </button>
                )}

                <div className="practice-listen">
                  <button className="secondary" onClick={listenFirst} disabled={phase.name === 'demo'}>
                    👂 Listen first
                  </button>
                  <label className="practice-slow">
                    <input type="checkbox" checked={slow} onChange={(e) => setSlow(e.target.checked)} />
                    🐌 Slow
                  </label>
                </div>

                <ListenStatus phaseName={phase.name} status={status} trouble={phase.name === 'idle' ? phase.trouble : undefined} simulating={simulating} />
              </div>
            </section>

            <section className="card practice-staff">
              <Staff
                song={song}
                measureRange={measureRange}
                currentIndex={currentIndex}
                verdicts={verdicts}
                showFingerings
                showNoteNames
                onNoteClick={(index) => {
                  if (listening) return
                  const note = allNotes[index]
                  if (note) choose({ mode: 'loop', measure: note.measureIndex })
                }}
              />
              {!listening && phase.name !== 'demo' && <p className="practice-tip">Tap a note to practice its measure.</p>}
            </section>
          </div>

          <section className="card practice-coach">
            {activeNote && <p className="practice-target">{targetWords(activeNote, activeSpot)}</p>}
            <Fingerboard marks={marks} showNoteNames size="md" />
            <TuningMeter cents={liveCents} tolerance={follower.centsTolerance} />
            {listening && coaching.bubble && (
              <p className={`practice-bubble is-${coaching.bubble.tone}`} role="status">
                {coaching.bubble.text}
              </p>
            )}
          </section>
        </div>
      )}

      <SimPanel input={input} />
      {unlocked && <Celebration skillId={unlocked} onClose={() => setUnlocked(null)} />}
    </div>
  )
}

function ListenStatus({
  phaseName,
  status,
  trouble,
  simulating,
}: {
  phaseName: Phase['name']
  status: ListenerStatus
  trouble: MicTrouble | undefined
  simulating: boolean
}) {
  if (trouble === 'denied') {
    return (
      <p className="practice-note is-warn" role="alert">
        I can't hear you yet. Ask a grown-up to click the 🔒 next to the web address, set Microphone to Allow, then
        press Start again.
      </p>
    )
  }
  if (trouble === 'error') {
    return (
      <p className="practice-note is-warn" role="alert">
        The microphone didn't start. Check that it's plugged in, then press Start again.
      </p>
    )
  }
  if (phaseName === 'demo') return <p className="practice-note">Listen to how it goes…</p>
  if (phaseName !== 'listening') return null
  if (status === 'requesting') return <p className="practice-note">Say yes to the microphone 🎤</p>
  if (status === 'listening' || simulating) return <p className="practice-note is-good">I'm listening! 👂</p>
  return null
}
