import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { NoteFlashcard } from '../../components/NoteFlashcard'
import { playTone } from '../../audio/synth'
import { parsePitch } from '../../music/pitch'
import type { SkillId } from '../../music/skills'
import { midisForSkills } from '../../music/skills'
import { BUILTIN_SONGS } from '../../songs/library'
import { recordAnswer } from '../../store/leitner'
import { recordSession } from '../../store/history'
import { useProfile } from '../../store/profile'
import { checkAndApplyUnlocks } from '../../store/progression'
import { Celebration } from '../shared/Celebration'
import type { GameModule } from './modes'
import {
  cheer,
  IDLE_ROUND,
  nextQuestion,
  reduceRound,
  ROUND_SIZE,
  roundPraise,
  spokenName,
  starsFor,
  type RoundState,
} from './round'

const ADVANCE_MS = 1200
const REINFORCE_SECONDS = 0.9

function DoneScreen({ state, onAgain }: { state: Extract<RoundState, { status: 'done' }>; onAgain: () => void }) {
  const stars = starsFor(state.score, state.total)
  return (
    <div className="game-done">
      <p className="stars" aria-label={`${stars} of 3 stars`}>
        {'★'.repeat(stars)}
        {'☆'.repeat(3 - stars)}
      </p>
      <p className="cheer">{roundPraise(stars)}</p>
      <p>
        {state.score} of {state.total}
      </p>
      {state.bestStreak >= 2 ? <p>Best run: {state.bestStreak} in a row.</p> : null}
      {state.misses.length === 0 ? (
        <p>You knew every note!</p>
      ) : (
        <>
          <h2>Notes to practice</h2>
          <ul className="practice-list">
            {state.misses.map((miss) => (
              <li key={miss.midi}>{spokenName(miss.spelling)}</li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="next-button" onClick={onAgain}>
        Play again
      </button>
    </div>
  )
}

export function GameRound<P>({ game }: { game: GameModule<P> }) {
  const profile = useProfile()
  const [state, dispatch] = useReducer(reduceRound, IDLE_ROUND)
  const [attempt, setAttempt] = useState<P | null>(null)
  const [celebration, setCelebration] = useState<SkillId | null>(null)
  const [trouble, setTrouble] = useState(false)
  const stateRef = useRef(state)
  const profileRef = useRef(profile)
  const gameRef = useRef(game)
  const answered = useRef(false)
  const busy = useRef(false)
  const saved = useRef(false)
  const startedAt = useRef(0)
  const timer = useRef<number | null>(null)
  const dealRef = useRef<() => Promise<void>>(async () => {})

  useEffect(() => {
    stateRef.current = state
    profileRef.current = profile
    gameRef.current = game
    dealRef.current = async () => {
    const current = stateRef.current
    const skills = profileRef.current?.unlockedSkills
    if (!skills) return
    if (current.status !== 'idle' && current.status !== 'feedback') return
    if (busy.current) return
    busy.current = true
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    try {
      const last = current.status === 'feedback' ? current.question.midi : null
      const question = await nextQuestion(gameRef.current.mode, skills, last)
      if (stateRef.current.status !== current.status) return
      if (current.status === 'idle') {
        if (!question) {
          setTrouble(true)
          return
        }
        answered.current = false
        setAttempt(null)
        dispatch({ type: 'ask', question })
        return
      }
      const after = reduceRound(current, { type: 'next', question })
      if (after.status === 'asking') {
        answered.current = false
        setAttempt(null)
      }
      dispatch({ type: 'next', question })
      if (after.status === 'done') await finishRound(after)
    } finally {
      busy.current = false
    }
  }
  })

  async function finishRound(done: Extract<RoundState, { status: 'done' }>) {
    if (saved.current) return
    saved.current = true
    await recordSession({
      kind: 'game',
      detail: gameRef.current.mode,
      score: done.total === 0 ? 0 : done.score / done.total,
      startedAt: startedAt.current,
      endedAt: Date.now(),
    })
    const unlocked = await checkAndApplyUnlocks(BUILTIN_SONGS)
    if (unlocked) setCelebration(unlocked)
  }

  useEffect(() => {
    if (state.status !== 'idle') return
    if (!profile) return
    if (midisForSkills(profile.unlockedSkills).length === 0) return
    startedAt.current = Date.now()
    void dealRef.current()
  }, [state.status, profile, game.mode])

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    [],
  )

  function onPick(pick: P) {
    if (answered.current) return
    const current = stateRef.current
    if (current.status !== 'asking') return
    answered.current = true
    const correct = gameRef.current.judge(current.question, pick)
    setAttempt(pick)
    if (!correct) playTone(current.question.midi, REINFORCE_SECONDS)
    dispatch({ type: 'answer', correct })
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      void dealRef.current()
    }, ADVANCE_MS)
    void recordAnswer(gameRef.current.mode, current.question.midi, correct)
  }

  function playAgain() {
    saved.current = false
    setAttempt(null)
    dispatch({ type: 'again' })
  }

  const notesReady = profile !== undefined && midisForSkills(profile.unlockedSkills).length > 0
  let inner: ReactNode
  if (!profile) {
    inner = <p className="game-wait">Getting your notes...</p>
  } else if (!notesReady) {
    inner = (
      <div className="game-empty">
        <p>No notes yet. Ask a grown-up to unlock some.</p>
      </div>
    )
  } else if (trouble && state.status === 'idle') {
    inner = <p className="game-wait">The notes didn't load. Go back and try the game again.</p>
  } else if (state.status === 'idle') {
    inner = <p className="game-wait">Getting your notes...</p>
  } else if (state.status === 'done') {
    inner = <DoneScreen state={state} onAgain={playAgain} />
  } else {
    const verdict = state.status === 'feedback' ? (state.correct ? 'correct' : 'wrong') : null
    const View = game.View
    inner = (
      <div className="play-field">
        <p className="progress">
          {state.index + 1} of {ROUND_SIZE}
        </p>
        {state.status === 'asking' && state.streak >= 2 ? <p className="streak">{state.streak} in a row</p> : null}
        <div
          className={verdict === 'correct' ? 'note-stage glow-good' : 'note-stage'}
          data-testid="question"
          data-spelling={state.question.spelling}
        >
          <NoteFlashcard pitch={parsePitch(state.question.spelling)} verdict={verdict ?? undefined} />
        </div>
        {state.status === 'asking' ? <p className="prompt">{game.prompt}</p> : null}
        <div role="status">
          {state.status === 'feedback' && state.correct ? <p className="cheer">{cheer(state.streak)}</p> : null}
          {state.status === 'feedback' && !state.correct ? (
            <p className="almost">Almost! It's {spokenName(state.question.spelling)}</p>
          ) : null}
        </div>
        <View
          question={state.question}
          index={state.index}
          accepting={state.status === 'asking'}
          verdict={verdict}
          unlocked={profile.unlockedSkills}
          tolerance={profile.centsTolerance}
          marks={game.marks(state.question, attempt, verdict)}
          onPick={onPick}
        />
        {state.status === 'feedback' ? (
          <button type="button" className="next-button" onClick={() => void dealRef.current()}>
            Next
          </button>
        ) : null}
      </div>
    )
  }

  return (
    <div className="game-screen">
      <Link className="back-link" to="/games">
        All games
      </Link>
      <h1>{game.title}</h1>
      {inner}
      {celebration ? <Celebration skillId={celebration} onClose={() => setCelebration(null)} /> : null}
    </div>
  )
}
