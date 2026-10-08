import { useEffect, useRef, useState } from 'react'
import { suggestNoiseGate } from '../../audio/calibration'
import { useNoteInput } from '../shared/useNoteInput'
import { SKILLS } from '../../music/skills'
import { exportBackup, importBackup } from '../../store/backup'
import { setUnlockedSkills } from '../../store/progression'
import { loadProfile, updateProfile, useProfile } from '../../store/profile'
import { seedDemoData } from './demoData'
import { PinKeypad } from './PinKeypad'
import { toggleSkill } from './skillsEdit'

export default function SettingsPage() {
  const profile = useProfile()
  if (!profile) return <p className="parent-loading">Loading settings…</p>
  return (
    <div className="settings">
      <h1>Settings</h1>
      <NameCard initial={profile.name} />
      <ToleranceCard cents={profile.centsTolerance} />
      <SkillsCard unlocked={profile.unlockedSkills} autoUnlock={profile.autoUnlock} />
      <MicCard gate={profile.mic.noiseGate} />
      <BackupCard />
      <ChangePin current={profile.parentPin} />
      {import.meta.env.DEV && <DemoCard />}
    </div>
  )
}

function NameCard({ initial }: { initial: string }) {
  const [name, setName] = useState(initial)
  const [saved, setSaved] = useState(false)

  async function commit() {
    const next = name.trim()
    setName(next)
    await updateProfile({ name: next })
    setSaved(true)
  }

  return (
    <section className="card">
      <h2>Child's name</h2>
      <label className="parent-field" htmlFor="child-name">
        What should the home screen say?
      </label>
      <input
        id="child-name"
        value={name}
        onChange={(event) => {
          setSaved(false)
          setName(event.target.value)
        }}
        onBlur={() => {
          void commit()
        }}
      />
      {saved && <p className="parent-muted">Saved</p>}
    </section>
  )
}

function ToleranceCard({ cents }: { cents: number }) {
  return (
    <section className="card">
      <h2>In-tune tolerance</h2>
      <p className="parent-muted">
        A note this close to the center counts as in tune. 25 cents is a kind place to start. A smaller number is
        pickier.
      </p>
      <label className="parent-field" htmlFor="tolerance">
        Within {cents} cents
      </label>
      <input
        id="tolerance"
        type="range"
        min={10}
        max={40}
        step={1}
        value={cents}
        onChange={(event) => {
          void updateProfile({ centsTolerance: Number(event.target.value) })
        }}
      />
    </section>
  )
}

function SkillsCard({
  unlocked,
  autoUnlock,
}: {
  unlocked: typeof SKILLS[number]['id'][]
  autoUnlock: boolean
}) {
  return (
    <section className="card">
      <h2>Skills</h2>
      <label className="assign-toggle">
        <input
          type="checkbox"
          checked={autoUnlock}
          onChange={(event) => {
            void updateProfile({ autoUnlock: event.target.checked })
          }}
        />
        Unlock the next skill when the current ones are mastered
      </label>
      <p className="parent-muted">Checking a skill also unlocks the ones before it. Unchecking it locks the ones after it.</p>
      <ul className="skill-checks">
        {SKILLS.map((skill) => (
          <li key={skill.id}>
            <label>
              <input
                type="checkbox"
                checked={unlocked.includes(skill.id)}
                onChange={(event) => {
                  void setUnlockedSkills(toggleSkill(unlocked, skill.id, event.target.checked))
                }}
              />
              {skill.title}
            </label>
            <p className="parent-muted">{skill.description}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function MicCard({ gate }: { gate: number }) {
  const input = useNoteInput()
  const samples = useRef<number[]>([])
  const stopRef = useRef(input.stop)
  const timer = useRef<number | null>(null)
  const ticker = useRef<number | null>(null)
  const [listening, setListening] = useState(false)
  const [left, setLeft] = useState<number | null>(null)
  const [message, setMessage] = useState('')

  function clearClock() {
    if (timer.current !== null) window.clearTimeout(timer.current)
    if (ticker.current !== null) window.clearInterval(ticker.current)
    timer.current = null
    ticker.current = null
  }

  async function finish() {
    clearClock()
    const heard = samples.current.slice()
    stopRef.current()
    setListening(false)
    setLeft(null)
    if (heard.length === 0) {
      setMessage('No sound levels came in. Try again in a quiet room.')
      return
    }
    const next = suggestNoiseGate(heard)
    const current = await loadProfile()
    await updateProfile({ mic: { ...current.mic, noiseGate: next } })
    setMessage(`Noise gate saved at ${next.toFixed(4)}.`)
  }

  useEffect(() => {
    stopRef.current = input.stop
  })

  useEffect(() => {
    return () => {
      clearClock()
      stopRef.current()
    }
  }, [])

  useEffect(() => {
    if (!listening || input.status !== 'listening' || !input.frame) return
    samples.current.push(input.frame.rms)
  }, [listening, input.status, input.frame])

  const blocked =
    listening && input.status === 'denied'
      ? 'The browser blocked the microphone.'
      : listening && input.status === 'error'
        ? 'The microphone did not start.'
        : ''

  return (
    <section className="card">
      <h2>Microphone</h2>
      <p className="parent-muted">
        Stay quiet for 3 seconds. The noise gate is the room level the app treats as silence. It is {gate.toFixed(4)} now.
      </p>
      <button
        type="button"
        disabled={listening && !blocked}
        onClick={() => {
          if (listening && !blocked) return
          samples.current = []
          clearClock()
          setMessage('')
          setListening(true)
          setLeft(3)
          void input.start()
          ticker.current = window.setInterval(() => {
            setLeft((value) => (value === null ? null : Math.max(0, value - 1)))
          }, 1000)
          timer.current = window.setTimeout(() => {
            void finish()
          }, 3000)
        }}
      >
        {listening && !blocked
          ? input.status === 'listening'
            ? `Stay quiet… ${left ?? 3}`
            : 'Waiting for the microphone…'
          : 'Stay quiet for 3 seconds'}
      </button>
      {(blocked || message) && <p role="status">{blocked || message}</p>}
    </section>
  )
}

function BackupCard() {
  const [message, setMessage] = useState('')

  async function download() {
    const json = await exportBackup()
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'violin-practice-backup.json'
    link.click()
    URL.revokeObjectURL(url)
    setMessage('Backup downloaded.')
  }

  async function restore(file: File) {
    if (!window.confirm('Replace all practice data with this backup?')) return
    try {
      await importBackup(await file.text())
      setMessage('Backup restored.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not read that file.')
    }
  }

  return (
    <section className="card">
      <h2>Backup</h2>
      <p className="parent-muted">The file holds the profile, cards, practice history, and songs you added.</p>
      <button type="button" onClick={() => void download()}>
        Download backup
      </button>
      <label className="parent-field" htmlFor="backup-file">
        Replace with a backup
      </label>
      <input
        id="backup-file"
        type="file"
        accept="application/json,.json"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void restore(file)
        }}
      />
      {message && <p role="status">{message}</p>}
    </section>
  )
}

function ChangePin({ current }: { current: string }) {
  const [step, setStep] = useState<'current' | 'next' | 'confirm'>('current')
  const [digits, setDigits] = useState('')
  const [nextPin, setNextPin] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const title =
    step === 'current' ? 'Enter the current PIN' : step === 'next' ? 'Choose a new PIN' : 'Type the new PIN again'

  function press(digit: string) {
    const value = digits.length >= 4 ? digits : `${digits}${digit}`
    if (value.length < 4) {
      setDigits(value)
      setError('')
      return
    }
    if (step === 'current') {
      if (value !== current) {
        setDigits('')
        setError("That isn't the current PIN.")
        return
      }
      setDigits('')
      setError('')
      setStep('next')
      return
    }
    if (step === 'next') {
      setNextPin(value)
      setDigits('')
      setStep('confirm')
      return
    }
    if (value !== nextPin) {
      setDigits('')
      setNextPin('')
      setStep('next')
      setError("Those PINs don't match. Try again.")
      return
    }
    void updateProfile({ parentPin: value }).then(() => {
      setDigits('')
      setNextPin('')
      setStep('current')
      setError('')
      setDone('PIN changed.')
    })
  }

  return (
    <section className="card">
      <h2>Change PIN</h2>
      <p>{title}</p>
      {error && <p role="alert">{error}</p>}
      {done && <p role="status">{done}</p>}
      <PinKeypad
        digits={digits}
        onDigit={press}
        onDelete={() => setDigits((value) => value.slice(0, -1))}
      />
    </section>
  )
}

function DemoCard() {
  const [message, setMessage] = useState('')
  return (
    <section className="card">
      <h2>Demo data</h2>
      <p className="parent-muted">
        Fills the calendar and song charts with sample practice. Replaces sessions, attempts, and cards. Name and PIN
        stay.
      </p>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          void seedDemoData().then(() => setMessage('Demo practice loaded.'))
        }}
      >
        Load demo data
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
