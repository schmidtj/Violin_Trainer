import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { DetectedNote, SegmenterEvent } from '../../audio/types'
import { playTone } from '../../audio/synth'
import { Fingerboard, type FingerMark, type FingerTone } from '../../components/Fingerboard'
import { NoteFlashcard } from '../../components/NoteFlashcard'
import { TuningMeter } from '../../components/TuningMeter'
import { noteName, type Midi, type SpelledPitch } from '../../music/pitch'
import { OPEN_STRING_MIDI, STRINGS, type ViolinString } from '../../music/violin'
import { recordSession } from '../../store/history'
import { DEFAULT_PROFILE, useProfile } from '../../store/profile'
import { SimPanel } from '../shared/SimPanel'
import { FingerDrill } from './FingerDrill'
import { useNoteInput } from '../shared/useNoteInput'
import {
  NOTE_LINGER_MS,
  exploreMarks,
  inFirstPosition,
  labelFor,
  meterReading,
  openStringOf,
  pushTrail,
  shouldRecordSession,
  spellingFor,
  tuneMarks,
  type ExplorerMode,
} from './view'
import './ExplorerPage.css'

const REFERENCE_TONE_SECONDS = 1.5

const QuietSim = memo(SimPanel)

interface Held {
  note: DetectedNote
  sounding: boolean
}

function commitSession(startedAt: { current: number | null }, mode: ExplorerMode) {
  const start = startedAt.current
  if (start == null) return
  startedAt.current = null
  const endedAt = Date.now()
  if (!shouldRecordSession(endedAt - start)) return
  void recordSession({
    kind: 'explore',
    startedAt: start,
    endedAt,
    detail: mode,
    score: 1,
  })
}

/** Staff and fingerboard stay put while the microphone frame moves the meter. */
const NoteFace = memo(function NoteFace({
  spelling,
  outside,
  prompt,
}: {
  spelling: SpelledPitch | null
  outside: boolean
  prompt: string
}) {
  return (
    <div className="explorer-readout">
      {spelling ? (
        <h2 className="explorer-note" aria-live="polite">
          {noteName(spelling)}
        </h2>
      ) : (
        <p className="explorer-prompt">{prompt}</p>
      )}
      {outside ? <p className="explorer-outside">That's outside first position.</p> : null}
      {spelling ? <NoteFlashcard pitch={spelling} /> : null}
    </div>
  )
})

const Board = memo(function Board({ marks }: { marks: FingerMark[] }) {
  return <Fingerboard marks={marks} />
})

const Trail = memo(function Trail({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null
  return (
    <ol className="explorer-trail" aria-label="Notes you played">
      {names.map((name, index) => (
        <li key={`${index}-${name}`}>{name}</li>
      ))}
    </ol>
  )
})

function ExplorerStage({ mode }: { mode: ExplorerMode }) {
  const profile = useProfile()
  const tolerance = profile?.centsTolerance ?? DEFAULT_PROFILE.centsTolerance
  const unlocked = profile?.unlockedSkills ?? DEFAULT_PROFILE.unlockedSkills

  const [sim, setSim] = useState<Held | null>(null)
  const [trail, setTrail] = useState<readonly Midi[]>([])
  const [target, setTarget] = useState<ViolinString | null>(null)
  const lingerRef = useRef<ReturnType<typeof window.setTimeout> | undefined>(undefined)
  const startedAt = useRef<number | null>(null)
  const stamped = useRef(false)
  const modeRef = useRef(mode)

  const input = useNoteInput((event: SegmenterEvent) => {
    window.clearTimeout(lingerRef.current)
    if (event.type === 'note-update') return
    if (event.type === 'note-start') {
      setSim({ note: event.note, sounding: true })
      setTrail((prev) => pushTrail(prev, event.note.midi))
      return
    }
    setSim({ note: event.note, sounding: false })
    lingerRef.current = window.setTimeout(() => setSim(null), NOTE_LINGER_MS)
  })

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  const resumeRef = useRef<ReturnType<typeof window.setTimeout> | undefined>(undefined)
  useEffect(
    () => () => {
      window.clearTimeout(lingerRef.current)
      window.clearTimeout(resumeRef.current)
    },
    [],
  )

  useEffect(() => {
    if (input.status !== 'listening' || stamped.current) return
    stamped.current = true
    startedAt.current = Date.now()
  }, [input.status])

  useEffect(() => () => commitSession(startedAt, modeRef.current), [])

  const held: Held | null = input.currentNote ? { note: input.currentNote, sounding: true } : sim
  const soundingMidi = held?.sounding ? held.note.midi : undefined
  const heardOpen = mode === 'tune' && soundingMidi !== undefined ? openStringOf(soundingMidi) : undefined
  if (heardOpen && heardOpen !== target) setTarget(heardOpen)

  const shownMidi = held?.note.midi
  const displayMidi = shownMidi ?? (mode === 'tune' && target ? OPEN_STRING_MIDI[target] : undefined)
  const sounding = held?.sounding ?? false
  const reading = meterReading({
    mode,
    target,
    frameHz: sounding ? (input.frame?.hz ?? null) : null,
    note: held ? { midi: held.note.midi, hz: held.note.hz, cents: held.note.cents } : null,
    sounding,
    tolerance,
  })

  const tuneTone: FingerTone | null =
    mode !== 'tune' || !target
      ? null
      : !sounding
        ? 'target'
        : reading.cents != null && Math.abs(reading.cents) <= tolerance
          ? 'good'
          : 'played'

  const spelling = useMemo(
    () => (displayMidi == null ? null : spellingFor(displayMidi, unlocked)),
    [displayMidi, unlocked],
  )
  const marks = useMemo(() => {
    if (mode === 'tune') return target && tuneTone ? tuneMarks(target, tuneTone) : []
    if (shownMidi == null || !inFirstPosition(shownMidi)) return []
    return exploreMarks(shownMidi)
  }, [mode, target, tuneTone, shownMidi])
  const names = useMemo(() => trail.map((m) => labelFor(m, unlocked)), [trail, unlocked])

  const simInput = useMemo(() => ({ simulate: input.simulate }), [input.simulate])
  const outside = shownMidi != null && !inFirstPosition(shownMidi)
  const prompt =
    mode === 'tune'
      ? 'Tap a string. Listen, then play it open. To practice finger notes, use Check my fingers.'
      : "Play a note and I'll show you where it lives."

  function onStart() {
    void input.start()
  }

  function onStop() {
    window.clearTimeout(lingerRef.current)
    setSim(null)
    commitSession(startedAt, modeRef.current)
    stamped.current = false
    input.stop()
  }

  function onPick(string: ViolinString) {
    setTarget(string)
    // The mic would hear the speaker and grade the reference tone as her playing.
    input.stop()
    window.clearTimeout(resumeRef.current)
    playTone(OPEN_STRING_MIDI[string], REFERENCE_TONE_SECONDS)
    resumeRef.current = window.setTimeout(() => void input.start(), REFERENCE_TONE_SECONDS * 1000 + 250)
  }

  const listening = input.status === 'listening'
  const showMeter = mode === 'explore' || target != null

  return (
    <div className="explorer-stage" role="tabpanel">
      {input.status === 'denied' ? (
        <div className="explorer-help" role="alert">
          <p>I can't hear you yet. Ask a grown-up to allow the microphone, then try again.</p>
          <button type="button" onClick={onStart}>
            Try again
          </button>
        </div>
      ) : input.status === 'error' ? (
        <div className="explorer-help" role="alert">
          <p>The microphone got stuck. Let's try again.</p>
          <button type="button" onClick={onStart}>
            Try again
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="explorer-listen"
          onClick={listening ? onStop : onStart}
          disabled={input.status === 'requesting'}
        >
          {listening ? 'Stop' : input.status === 'requesting' ? 'One moment...' : 'Start listening'}
        </button>
      )}

      {mode === 'tune' ? (
        <div className="explorer-strings">
          {STRINGS.map((string) => (
            <button
              key={string}
              type="button"
              data-string={string}
              aria-label={`${string} string`}
              aria-pressed={target === string}
              onClick={() => onPick(string)}
            >
              {string}
            </button>
          ))}
        </div>
      ) : null}

      <div className="explorer-body">
        <div className="explorer-column">
          <NoteFace spelling={spelling} outside={outside} prompt={prompt} />
          {showMeter ? <TuningMeter cents={reading.cents} tolerance={tolerance} /> : null}
          {reading.advice ? (
            <p className="explorer-advice" aria-live="polite">
              {reading.advice}
            </p>
          ) : null}
        </div>
        <Board marks={marks} />
      </div>

      <Trail names={names} />
      <QuietSim input={simInput} />
    </div>
  )
}

export default function ExplorerPage() {
  const [mode, setMode] = useState<ExplorerMode | 'fingers'>('explore')

  return (
    <section className="explorer">
      <h1>See your notes</h1>
      <div className="explorer-tabs" role="tablist" aria-label="What do you want to do?">
        <button type="button" role="tab" aria-selected={mode === 'explore'} onClick={() => setMode('explore')}>
          Explore
        </button>
        <button type="button" role="tab" aria-selected={mode === 'tune'} onClick={() => setMode('tune')}>
          Tune my strings
        </button>
        <button type="button" role="tab" aria-selected={mode === 'fingers'} onClick={() => setMode('fingers')}>
          Check my fingers
        </button>
      </div>
      {mode === 'fingers' ? <FingerDrill /> : <ExplorerStage mode={mode} />}
    </section>
  )
}
