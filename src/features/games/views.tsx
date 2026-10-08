import { useEffect, useRef, useState } from 'react'
import { Fingerboard } from '../../components/Fingerboard'
import { TuningMeter } from '../../components/TuningMeter'
import { tuningHint } from '../../music/feedback'
import { STEPS, type Alter } from '../../music/pitch'
import type { SkillId } from '../../music/skills'
import type { Placement } from '../../music/violin'
import { SimPanel } from '../shared/SimPanel'
import { useNoteInput } from '../shared/useNoteInput'
import type { ViewProps } from './modes'
import { accidentalChoices, enabledFor, learnedOptionalSpots, type NamePick, type PlayPick } from './round'

function accidentalHint(choices: { sharp: boolean; flat: boolean }): string | null {
  if (choices.sharp && choices.flat) return 'See a sharp or flat? Tap it, then the letter.'
  if (choices.sharp) return 'See a sharp? Tap it, then the letter.'
  if (choices.flat) return 'See a flat? Tap it, then the letter.'
  return null
}

function showOptionalSpots(skills: readonly SkillId[]): boolean {
  return learnedOptionalSpots(skills).size > 0
}

export function NameView({ question, index, accepting, verdict, unlocked, marks, onPick }: ViewProps<NamePick>) {
  const choices = accidentalChoices(unlocked)
  const questionKey = `${question.midi}:${index}`
  const [seen, setSeen] = useState(questionKey)
  const [alter, setAlter] = useState<Alter>(0)
  if (seen !== questionKey) {
    setSeen(questionKey)
    setAlter(0)
  }
  const hint = accidentalHint(choices)
  const reveal = showOptionalSpots(unlocked)

  return (
    <div className="answer-block">
      {accepting ? (
        <>
          {hint ? <p className="hint-line">{hint}</p> : null}
          {choices.sharp || choices.flat ? (
            <div className="accidental-row">
              {choices.sharp ? (
                <button
                  type="button"
                  aria-label="Sharp"
                  aria-pressed={alter === 1}
                  onClick={() => setAlter((current) => (current === 1 ? 0 : 1))}
                >
                  ♯
                </button>
              ) : null}
              {choices.flat ? (
                <button
                  type="button"
                  aria-label="Flat"
                  aria-pressed={alter === -1}
                  onClick={() => setAlter((current) => (current === -1 ? 0 : -1))}
                >
                  ♭
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="letter-pad">
            {STEPS.map((step) => (
              <button key={step} type="button" onClick={() => onPick({ step, alter })}>
                {step}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {verdict === 'wrong' ? (
        <Fingerboard size="md" marks={marks} showAllSpots={reveal} enabledSpots={enabledFor(unlocked)} />
      ) : null}
    </div>
  )
}

export function FindView({ accepting, unlocked, marks, onPick }: ViewProps<Placement>) {
  return (
    <Fingerboard
      size="lg"
      marks={marks}
      showAllSpots={showOptionalSpots(unlocked)}
      enabledSpots={enabledFor(unlocked)}
      onSpotClick={accepting ? (placement) => onPick(placement) : undefined}
    />
  )
}

export function PlayView({
  question,
  index,
  accepting,
  verdict,
  unlocked,
  tolerance,
  marks,
  onPick,
}: ViewProps<PlayPick>) {
  const questionKey = `${question.midi}:${index}`
  const [seen, setSeen] = useState(questionKey)
  const [armed, setArmed] = useState(false)
  const [heard, setHeard] = useState<PlayPick | null>(null)
  if (seen !== questionKey) {
    setSeen(questionKey)
    setArmed(false)
    setHeard(null)
  }

  const armedRef = useRef(false)
  const sentRef = useRef(false)
  const heardRef = useRef<PlayPick | null>(null)
  const stopRef = useRef<() => void>(() => {})

  const input = useNoteInput((event) => {
    if (event.type === 'note-end') {
      if (!sentRef.current || heardRef.current === null) return
      const next = { midi: heardRef.current.midi, cents: event.note.cents }
      heardRef.current = next
      setHeard(next)
      stopRef.current()
      return
    }
    if (event.type !== 'note-start') return
    if (!armedRef.current || sentRef.current || !accepting) return
    sentRef.current = true
    const pick = { midi: event.note.midi, cents: event.note.cents }
    heardRef.current = pick
    setHeard(pick)
    onPick(pick)
  })

  useEffect(() => {
    stopRef.current = input.stop
  })

  useEffect(() => {
    armedRef.current = false
    sentRef.current = false
    heardRef.current = null
    stopRef.current()
  }, [questionKey])

  const hint = verdict === 'correct' && heard ? tuningHint(heard.cents, tolerance) : null
  const micTrouble = input.status === 'denied' || input.status === 'error'
  let readyLabel = "I'm ready"
  if (micTrouble) readyLabel = 'Try the microphone again'
  else if (input.status === 'requesting') readyLabel = 'Getting ready...'
  else if (armed) readyLabel = 'Listening...'

  return (
    <div className="answer-block">
      {accepting ? (
        <button
          type="button"
          onClick={() => {
            armedRef.current = true
            setArmed(true)
            void input.start()
          }}
        >
          {readyLabel}
        </button>
      ) : null}
      {input.status === 'denied' ? (
        <p className="hint-line">I can't hear the violin yet. Ask a grown-up to allow the microphone.</p>
      ) : null}
      {input.status === 'error' ? (
        <p className="hint-line">The microphone had a problem. Ask a grown-up to check it.</p>
      ) : null}
      {verdict === 'correct' && heard ? <TuningMeter cents={heard.cents} tolerance={tolerance} /> : null}
      {hint ? <p className="tune-hint">{hint}</p> : null}
      {verdict === 'wrong' ? (
        <Fingerboard size="md" marks={marks} showAllSpots={showOptionalSpots(unlocked)} enabledSpots={enabledFor(unlocked)} />
      ) : null}
      <SimPanel input={input} />
    </div>
  )
}
