import { useEffect, useMemo, useRef, useState } from 'react'
import { playTone } from '../../audio/synth'
import type { DetectedNote, SegmenterEvent } from '../../audio/types'
import { Fingerboard, type FingerMark } from '../../components/Fingerboard'
import { NoteFlashcard } from '../../components/NoteFlashcard'
import { TuningMeter } from '../../components/TuningMeter'
import { centsBetween, noteName } from '../../music/pitch'
import { STRINGS, placementMidi, placementsFor, type Placement, type ViolinString } from '../../music/violin'
import { recordSession } from '../../store/history'
import { DEFAULT_PROFILE, useProfile } from '../../store/profile'
import { SimPanel } from '../shared/SimPanel'
import { useNoteInput } from '../shared/useNoteInput'
import { drillSpots, judgeFingerNote, spotTitle } from './fingerDrillLogic'
import { shouldRecordSession, spellingFor } from './view'

const REFERENCE_TONE_SECONDS = 1.5
const NEXT_SPOT_MS = 1200

type SpotResult = 'good' | 'skipped'

function spotMarks(target: Placement, passed: boolean, heard: DetectedNote | null): FingerMark[] {
  const marks: FingerMark[] = [{ string: target.string, spot: target.spot.id, tone: passed ? 'good' : 'target' }]
  if (!passed && heard && heard.midi !== placementMidi(target)) {
    const sameString = placementsFor(heard.midi).find((p) => p.string === target.string)
    if (sameString) marks.push({ string: sameString.string, spot: sameString.spot.id, tone: 'oops' })
  }
  return marks
}

export function FingerDrill() {
  const profile = useProfile()
  const tolerance = profile?.centsTolerance ?? DEFAULT_PROFILE.centsTolerance
  const unlocked = profile?.unlockedSkills ?? DEFAULT_PROFILE.unlockedSkills

  const [string, setString] = useState<ViolinString | null>(null)
  const [index, setIndex] = useState(0)
  const [results, setResults] = useState<SpotResult[]>([])
  const [hint, setHint] = useState<string | null>(null)
  const [heard, setHeard] = useState<DetectedNote | null>(null)
  const timers = useRef<ReturnType<typeof window.setTimeout>[]>([])
  const startedAt = useRef<number | null>(null)
  const tally = useRef({ good: 0, tried: 0 })
  /** Held notes keep sending updates until the next render, so one note must only pass once. */
  const settled = useRef(false)

  const spots = useMemo(() => (string ? drillSpots(string, unlocked) : []), [string, unlocked])
  const target = spots[index] ?? null
  const passed = results[index] === 'good'

  const onNote = useRef<(event: SegmenterEvent) => void>(() => {})
  const input = useNoteInput((event) => onNote.current(event))

  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, ms))
  }

  function clearTimers() {
    timers.current.forEach((id) => window.clearTimeout(id))
    timers.current = []
  }

  useEffect(
    () => () => {
      clearTimers()
      const start = startedAt.current
      const { good, tried } = tally.current
      if (start == null || tried === 0 || !shouldRecordSession(Date.now() - start)) return
      void recordSession({ kind: 'explore', startedAt: start, endedAt: Date.now(), detail: 'fingers', score: good / tried })
    },
    [],
  )

  function prompt(placement: Placement) {
    clearTimers()
    // The mic would hear the speaker and grade the reference tone as her playing.
    input.stop()
    playTone(placementMidi(placement), REFERENCE_TONE_SECONDS)
    later(() => void input.start(), REFERENCE_TONE_SECONDS * 1000 + 250)
  }

  function goTo(next: number, list: readonly Placement[]) {
    settled.current = false
    setIndex(next)
    setHint(null)
    setHeard(null)
    if (next < list.length) prompt(list[next])
    else {
      clearTimers()
      input.stop()
    }
  }

  function succeed() {
    settled.current = true
    setResults((prev) => Object.assign([...prev], { [index]: 'good' }))
    tally.current.good += 1
    tally.current.tried += 1
    later(() => goTo(index + 1, spots), NEXT_SPOT_MS)
  }

  function pickString(next: ViolinString) {
    startedAt.current ??= Date.now()
    const list = drillSpots(next, unlocked)
    setString(next)
    setResults([])
    goTo(0, list)
  }

  function skip() {
    if (settled.current) return
    settled.current = true
    setResults((prev) => Object.assign([...prev], { [index]: 'skipped' }))
    tally.current.tried += 1
    goTo(index + 1, spots)
  }

  useEffect(() => {
    onNote.current = (event) => {
      if (!target || settled.current) return
      if (event.type === 'note-start') setHint(null)
      setHeard(event.note)
      const verdict = judgeFingerNote(target, event.note, tolerance, event.type === 'note-end')
      if (verdict.kind === 'good') succeed()
      else if (verdict.kind === 'retry') setHint(verdict.text)
    }
  })

  const liveHz = input.currentNote ? (input.frame?.hz ?? null) : null
  const cents = target
    ? liveHz != null
      ? centsBetween(liveHz, placementMidi(target))
      : heard
        ? centsBetween(heard.hz, placementMidi(target))
        : null
    : null
  const spelling = target ? spellingFor(placementMidi(target), unlocked) : null
  const marks = useMemo(() => (target ? spotMarks(target, passed, heard) : []), [target, passed, heard])
  const goodCount = results.filter((r) => r === 'good').length
  const finished = string != null && index >= spots.length

  return (
    <div className="explorer-stage" role="tabpanel">
      <p className="explorer-prompt">Pick a string. I'll play each finger's note, then you play it back.</p>
      <div className="explorer-strings">
        {STRINGS.map((s) => (
          <button
            key={s}
            type="button"
            data-string={s}
            aria-label={`${s} string fingers`}
            aria-pressed={string === s}
            onClick={() => pickString(s)}
          >
            {s}
          </button>
        ))}
      </div>

      {input.status === 'denied' ? (
        <div className="explorer-help" role="alert">
          <p>I can't hear you yet. Ask a grown-up to allow the microphone, then pick a string again.</p>
        </div>
      ) : input.status === 'error' ? (
        <div className="explorer-help" role="alert">
          <p>The microphone got stuck. Pick a string to try again.</p>
        </div>
      ) : null}

      {string && spots.length > 0 ? (
        <ol className="drill-steps" aria-label={`Fingers on the ${string} string`}>
          {spots.map((spot, i) => (
            <li
              key={spot.spot.id}
              className={results[i] ? `drill-${results[i]}` : i === index ? 'drill-current' : undefined}
              aria-current={i === index ? 'step' : undefined}
            >
              {spot.spot.finger === 0 ? '0' : spot.spot.label}
            </li>
          ))}
        </ol>
      ) : null}

      {target && spelling ? (
        <div className="explorer-body">
          <div className="explorer-column">
            <p className="drill-title">{spotTitle(target)}</p>
            <h2 className="explorer-note" aria-live="polite">
              {noteName(spelling)}
            </h2>
            <NoteFlashcard pitch={spelling} verdict={passed ? 'correct' : undefined} />
            <TuningMeter cents={cents} tolerance={tolerance} />
            <p className="explorer-advice" aria-live="polite">
              {passed
                ? `Yes! That's ${noteName(spelling)}.`
                : (hint ?? (input.status === 'listening' ? 'Your turn. Play it!' : 'Listen…'))}
            </p>
            <div className="drill-actions">
              <button type="button" className="secondary" onClick={() => prompt(target)}>
                Hear it again
              </button>
              <button type="button" className="secondary" onClick={skip}>
                Skip
              </button>
            </div>
          </div>
          <Fingerboard marks={marks} />
        </div>
      ) : null}

      {finished ? (
        <div className="drill-done" aria-live="polite">
          <p>
            {goodCount === spots.length
              ? `You played every finger on the ${string} string in tune!`
              : `You played ${goodCount} of ${spots.length} fingers on the ${string} string in tune.`}
          </p>
          <button type="button" onClick={() => string && pickString(string)}>
            Go again
          </button>
        </div>
      ) : null}

      <SimPanel input={input} />
    </div>
  )
}
