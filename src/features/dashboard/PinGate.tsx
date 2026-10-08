import { useEffect, useState, type ReactNode } from 'react'
import type { Profile } from '../../store/db'
import { updateProfile, useProfile } from '../../store/profile'
import { PinKeypad } from './PinKeypad'
import {
  clearParentSession,
  initialPinFlow,
  markParentSession,
  parentSessionOpen,
  pinStep,
  RESET_QUESTION,
  type PinEvent,
  type PinFlow,
} from './pinFlow'

interface PinGateProps {
  children: ReactNode
}

export default function PinGate({ children }: PinGateProps) {
  const profile = useProfile()
  const [passed, setPassed] = useState(parentSessionOpen)
  if (!profile) return <p className="parent-loading">Loading…</p>
  if (profile.parentPin !== '' && passed) return children
  return (
    <PinPanel
      profile={profile}
      onPass={() => setPassed(true)}
      onReset={() => setPassed(false)}
    />
  )
}

function PinPanel({
  profile,
  onPass,
  onReset,
}: {
  profile: Profile
  onPass: () => void
  onReset: () => void
}) {
  const [flow, setFlow] = useState<PinFlow>(() => initialPinFlow(profile.parentPin))

  function apply(event: PinEvent) {
    const result = pinStep(flow, event)
    if (result.effect.type === 'try-pin') {
      if (result.effect.pin === profile.parentPin) {
        markParentSession()
        onPass()
        setFlow(result.flow)
      } else {
        setFlow(pinStep(result.flow, { type: 'reject' }).flow)
      }
      return
    }
    if (result.effect.type === 'save-pin') {
      const pin = result.effect.pin
      markParentSession()
      setFlow(result.flow)
      void updateProfile({ parentPin: pin }).then(() => onPass())
      return
    }
    if (result.effect.type === 'clear-pin') {
      clearParentSession()
      onReset()
      setFlow(result.flow)
      void updateProfile({ parentPin: '' })
      return
    }
    setFlow(result.flow)
  }

  useEffect(() => {
    if (flow.kind === 'reset') return
    // The listener closes over the latest PIN step, so it is rebound after each press.
    function onKey(event: KeyboardEvent) {
      if (event.repeat) return
      if (event.key >= '0' && event.key <= '9') {
        event.preventDefault()
        apply({ type: 'digit', digit: event.key })
      } else if (event.key === 'Backspace') {
        event.preventDefault()
        apply({ type: 'delete' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const title =
    flow.kind === 'create'
      ? flow.first === null
        ? 'Choose a PIN'
        : 'Type the PIN again'
      : flow.kind === 'enter'
        ? 'Parent PIN'
        : 'Reset the PIN'

  const hint =
    flow.kind === 'create'
      ? flow.first === null
        ? 'Pick 4 digits. You will need them the next time you open this page.'
        : 'Type the same 4 digits once more.'
      : flow.kind === 'enter'
        ? 'Enter the 4-digit PIN.'
        : 'Answer the question to clear the PIN and choose a new one.'

  return (
    <section className="pin-gate card">
      <h1>{title}</h1>
      <p>{hint}</p>
      {flow.error && <p role="alert">{flow.error}</p>}
      {flow.kind === 'reset' ? (
        <form
          className="pin-reset"
          onSubmit={(event) => {
            event.preventDefault()
            apply({ type: 'submit-reset' })
          }}
        >
          <label htmlFor="pin-reset">{RESET_QUESTION}</label>
          <input
            id="pin-reset"
            inputMode="numeric"
            value={flow.answer}
            onChange={(event) => apply({ type: 'answer', value: event.target.value })}
          />
          <button type="submit">Reset PIN</button>
          <button type="button" className="secondary" onClick={() => apply({ type: 'back' })}>
            Back to PIN
          </button>
        </form>
      ) : (
        <>
          <PinKeypad
            digits={flow.digits}
            onDigit={(digit) => apply({ type: 'digit', digit })}
            onDelete={() => apply({ type: 'delete' })}
          />
          {flow.kind === 'enter' && (
            <button type="button" className="secondary" onClick={() => apply({ type: 'forgot' })}>
              Forgot PIN
            </button>
          )}
        </>
      )}
    </section>
  )
}
