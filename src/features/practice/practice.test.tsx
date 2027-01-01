import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MicPermissionError, startMicrophone } from '../../audio/microphone'
import { playMelody } from '../../audio/synth'
import { midi } from '../../music/pitch'
import type { NoteResult } from '../../music/results'
import { buildSongPlan } from '../../music/sections'
import { playableNotes, type SongId } from '../../music/song'
import { buildPolishRound, type PolishRound } from '../../music/songAnalysis'
import { BUILTIN_SONGS } from '../../songs/library'
import { db } from '../../store/db'
import { loadProfile, updateProfile } from '../../store/profile'
import { saveSongProgress } from '../../store/songProgress'
import PracticePage from './PracticePage'
import SongListPage from './SongListPage'

vi.mock('../../audio/microphone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/microphone')>()),
  startMicrophone: vi.fn(),
}))

vi.mock('../../audio/synth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/synth')>()),
  playMelody: vi.fn(() => ({ stop: vi.fn() })),
}))

const mockMic = vi.mocked(startMicrophone)
const mockPlayMelody = vi.mocked(playMelody)

beforeAll(() => {
  const box = { x: 0, y: 0, width: 16, height: 16, top: 0, left: 0, right: 16, bottom: 16, toJSON: () => ({}) }
  Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => box })
  const measure = {
    measureText: (text: string) => ({ width: text.length * 8, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3 }),
    font: '',
  }
  HTMLCanvasElement.prototype.getContext = (() => measure) as unknown as HTMLCanvasElement['getContext']
})

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  await loadProfile()
  mockMic.mockReset()
  mockMic.mockResolvedValue({ stop: () => {}, sampleRate: 48000 })
  mockPlayMelody.mockReset()
  mockPlayMelody.mockReturnValue({ stop: vi.fn() })
})

afterEach(cleanup)

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/songs" element={<SongListPage />} />
        <Route path="/songs/:songId" element={<PracticePage />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** Twinkle's notes as spots on the simulated violin. */
const SPOT = {
  A: 'A string, Open',
  B: 'A string, 1',
  'C#': 'A string, High 2',
  D: 'A string, 3',
  E: 'E string, Open',
  'F#': 'E string, 1',
  G: 'E string, Low 2',
} as const

type NoteKey = keyof typeof SPOT

const TWINKLE_P1: NoteKey[] = ['A', 'A', 'E', 'E', 'F#', 'F#', 'E']
const TWINKLE_P2: NoteKey[] = ['D', 'D', 'C#', 'C#', 'B', 'B', 'A']
const TWINKLE_B: NoteKey[] = ['E', 'E', 'D', 'D', 'C#', 'C#', 'B']
const TWINKLE_FULL: NoteKey[] = [...TWINKLE_P1, ...TWINKLE_P2, ...TWINKLE_B, ...TWINKLE_B, ...TWINKLE_P1, ...TWINKLE_P2]

function play(...notes: NoteKey[]) {
  const sim = screen.getByTestId('sim-panel')
  for (const n of notes) {
    act(() => {
      fireEvent.click(within(sim).getByRole('button', { name: SPOT[n] }))
    })
  }
}

function paintOf(container: HTMLElement, index: number) {
  return container.querySelector(`.practice-staff [data-playable="${index}"]`)?.getAttribute('data-paint')
}

async function openTwinkle() {
  const view = renderAt('/songs/twinkle?sim')
  await screen.findByRole('heading', { name: 'Twinkle, Twinkle, Little Star' })
  return view
}

async function startPlaying() {
  fireEvent.click(screen.getByRole('button', { name: '🎻 Start playing' }))
  await screen.findByText("I'm listening! 👂")
}

describe('PracticePage', () => {
  it('starts in Learn step by step on the first short section and moves the highlight along', async () => {
    const { container } = await openTwinkle()
    expect(screen.getByRole('radio', { name: /Learn step by step/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Stage 1 of 3: Short sections')).toBeInTheDocument()
    // Only Part 1's 7 notes (indices 0..6) are rendered on the staff
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(7)
    expect(paintOf(container, 0)).toBe('current')
    expect(screen.getByText('A — open A string')).toBeInTheDocument()

    await startPlaying()
    play('A', 'A')
    expect(paintOf(container, 0)).toBe('correct')
    expect(paintOf(container, 1)).toBe('correct')
    expect(paintOf(container, 2)).toBe('current')
    expect(screen.getByText('E — open E string')).toBeInTheDocument()
  })

  it('waits on a wrong note and says where the right one is', async () => {
    const { container } = await openTwinkle()
    await startPlaying()

    play('E')
    expect(screen.getByRole('status')).toHaveTextContent('That was the E string. This note is on the A string.')
    expect(paintOf(container, 0)).toBe('current')
    const coachBoard = container.querySelector('.practice-coach')
    expect(coachBoard?.querySelectorAll('.tone-oops')).toHaveLength(1)
    expect(coachBoard?.querySelectorAll('.tone-target')).toHaveLength(1)

    play('A')
    expect(screen.queryByRole('status')).toBeNull()
    expect(paintOf(container, 1)).toBe('current')
  })

  it('gives finger advice for a sharp fingered note and tuning advice for a sharp open string', async () => {
    const { container } = await openTwinkle()
    fireEvent.change(within(screen.getByTestId('sim-panel')).getByRole('slider'), { target: { value: '40' } })
    await startPlaying()

    play('A')
    expect(screen.getByRole('status')).toHaveTextContent('Your open A string sounds a little high. Ask a grown-up to tune it.')
    expect(paintOf(container, 1)).toBe('current')

    play('A', 'E', 'E', 'F#')
    expect(screen.getByRole('status')).toHaveTextContent('A little high. Roll your finger back toward the scroll.')
  })

  it('requires 3 clean reps on a short section before unlocking and advancing to the next section', async () => {
    const { container } = await openTwinkle()
    const partsList = screen.getByRole('list', { name: 'Short sections parts' })
    expect(within(partsList).getByRole('button', { name: /Part 2/ })).toBeDisabled()

    await startPlaying()

    // Rep 1
    play(...TWINKLE_P1)
    expect(await screen.findByText('Nice! 1 of 3 — play it again!')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '1 of 3 stars' })).toBeInTheDocument()
    expect(paintOf(container, 0)).toBe('current')

    // Rep 2
    play(...TWINKLE_P1)
    expect(await screen.findByText('Awesome! 2 of 3 — one more time!')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '2 of 3 stars' })).toBeInTheDocument()

    // Rep 3 completes Part 1 and unlocks Part 2
    play(...TWINKLE_P1)
    expect(await screen.findByRole('heading', { name: 'You nailed Part 1!' })).toBeInTheDocument()

    await waitFor(async () => expect(await db.songAttempts.count()).toBe(3))
    const saved = await db.songProgress.get('twinkle' as SongId)
    expect(saved).toMatchObject({ stageIndex: 0, sectionIndex: 1, repsDone: 0, completed: false })

    // Clicking Next: Part 2 moves right into Part 2 (notes 7..13)
    fireEvent.click(screen.getByRole('button', { name: '▶ Next: Part 2' }))
    expect(paintOf(container, 7)).toBe('current')
    expect(screen.getByText('D — 3rd finger on the A string')).toBeInTheDocument()
  })

  it('asks for a smoother try instead of counting a heavily stumbled rep', async () => {
    await openTwinkle()
    await startPlaying()

    // Hit a wrong note on 5 of the 7 notes before fixing each one
    play('E', 'A', 'E', 'A', 'A', 'E', 'A', 'E', 'G', 'F#', 'F#', 'E')
    expect(await screen.findByText('Almost! Play that section once more smoothly.')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '0 of 3 stars' })).toBeInTheDocument()
  })

  it('expands into longer sections when all short sections are done, and then into the full song', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    // Start at the final short section (Stage 0, Part 6) with 2 of 3 reps done
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 0,
      sectionIndex: 5,
      repsDone: 2,
      completed: false,
      updatedAt: 1,
    })

    const { container } = await openTwinkle()
    expect(screen.getByText('Stage 1 of 3: Short sections')).toBeInTheDocument()
    await startPlaying()

    // Final rep of Part 6 finishes Stage 1 and unlocks Stage 2 (Longer sections)
    play(...TWINKLE_P2)
    expect(await screen.findByRole('heading', { name: '🎉 You finished all the short sections!' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '🚀 Start Longer sections' }))

    // Stage 2 Part 1 has 14 notes (Twinkle Part 1 + Part 2 combined!)
    expect(screen.getByText('Stage 2 of 3: Longer sections')).toBeInTheDocument()
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(14)

    // Jump progress to the end of Stage 2 (Stage 1, Part 3, 2/3 reps) to test advancing to Full song
    cleanup()
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 2,
      completed: false,
      updatedAt: 2,
    })

    const view2 = await openTwinkle()
    await startPlaying()
    play(...TWINKLE_P1, ...TWINKLE_P2)
    expect(await screen.findByRole('heading', { name: '🎉 You finished all the longer sections!' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '🎵 Start Full song' }))

    // Stage 3 is the Full song (all 42 notes!)
    expect(screen.getByText('Stage 3 of 3: Full song')).toBeInTheDocument()
    expect(view2.container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(42)

    await startPlaying()
    play(...TWINKLE_FULL)
    expect(await screen.findByRole('heading', { name: /You played the whole song!/ })).toBeInTheDocument()

    await waitFor(async () => {
      const done = await db.songProgress.get('twinkle' as SongId)
      expect(done?.completed).toBe(true)
    })
  })

  it('saves a full-song play-through with each verdict and jumps to the tricky short section', async () => {
    await openTwinkle()
    fireEvent.click(screen.getByRole('radio', { name: /Play full song/ }))
    await startPlaying()

    play('A', 'A', 'E', 'E', 'G', 'F#', 'E', 'D', 'D', 'C#', 'C#', 'B', 'B', 'A')
    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))

    const results = await screen.findByRole('heading', { name: "Great job! Measure 2 was tricky. Let's play it slowly 3 times." })
    expect(results).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '3 of 3 stars' })).toBeInTheDocument()

    await waitFor(async () => expect(await db.songAttempts.count()).toBe(1))
    const [attempt] = await db.songAttempts.toArray()
    expect(attempt.songId).toBe('twinkle')
    expect(attempt.mode).toBe('play-through')
    expect(attempt.measures).toEqual([0, 3])
    expect(attempt.results[4]).toMatchObject({ expected: 78, played: 79, wrongTries: [79] })
    expect(attempt.accuracy).toBeCloseTo(13 / 14)

    fireEvent.click(screen.getByRole('button', { name: '🔁 Measure 2' }))
    expect(screen.getByRole('radio', { name: /Polish latest run/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('list', { name: 'Polish steps' })).toBeInTheDocument()
  })

  function makeTwinkleRound(wrongNoteIndices: number[], overrides: Partial<PolishRound> = {}): PolishRound {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const wrongSet = new Set(wrongNoteIndices)
    const results: NoteResult[] = playableNotes(twinkle).map((n, i) => ({
      index: n.index,
      expected: n.midi,
      played: wrongSet.has(i) ? midi(n.midi + 1) : n.midi,
      cents: 0,
      verdict: wrongSet.has(i) ? 'wrong-note' : 'correct',
      wrongTries: wrongSet.has(i) ? [midi(n.midi + 1)] : [],
    }))
    const round = buildPolishRound(twinkle, plan, results, { now: 100, sourceMode: 'wait' })
    if (!round) throw new Error('Expected a PolishRound')
    return { ...round, ...overrides }
  }

  it('builds a saved polish round after a full-song run with rough spots and remembers it across spot jumps and reloads', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 2,
      sectionIndex: 0,
      repsDone: 0,
      completed: true,
      updatedAt: 1,
    })

    await openTwinkle()
    await startPlaying()

    // Error in Measure 2 (Part 1, index 4 = F#) and Measure 9 (Part 5, index 28 = A)
    play(
      'A', 'A', 'E', 'E', 'G', 'F#', 'F#', 'E',
      ...TWINKLE_P2,
      ...TWINKLE_B,
      ...TWINKLE_B,
      'E', 'A', 'A', 'E', 'E', 'F#', 'F#', 'E',
      ...TWINKLE_P2,
    )

    expect(await screen.findByRole('button', { name: '✨ Polish tricky spots (2 spots)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Measure 2/ })).toBeInTheDocument()
    const m9Button = screen.getByRole('button', { name: /Measure 9/ })
    expect(m9Button).toBeInTheDocument()

    fireEvent.click(m9Button)
    expect(screen.getByRole('radio', { name: /Polish latest run/ })).toHaveAttribute('aria-checked', 'true')
    const stepsList = screen.getByRole('list', { name: 'Polish steps' })
    expect(within(stepsList).getByRole('button', { name: 'Part 1' })).toBeInTheDocument()
    expect(within(stepsList).getByRole('button', { name: /Longer Part 1/ })).toBeDisabled()
    expect(within(stepsList).getByRole('button', { name: 'Part 5' })).toHaveAttribute('aria-current', 'step')
    expect(within(stepsList).getByRole('button', { name: /Longer Part 3/ })).toBeDisabled()

    await startPlaying()
    play(...TWINKLE_P1)
    expect(await screen.findByText('Nice! 1 of 3 — play it again!')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))
    expect(await screen.findByRole('heading', { name: /Nice work on Part 5! \(1 of 3\)/ })).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get('twinkle' as SongId)
      expect(saved?.polishRound?.steps.find((s) => s.kind === 'isolate' && s.sectionIndex === 4)?.repsDone).toBe(1)
      expect(saved?.polishRound?.currentStepIndex).toBe(
        saved?.polishRound?.steps.findIndex((s) => s.kind === 'isolate' && s.sectionIndex === 4),
      )
    })

    cleanup()
    await openTwinkle()
    expect(screen.getByRole('radio', { name: /Polish latest run/ })).toHaveAttribute('aria-checked', 'true')
    const reloadedSteps = screen.getByRole('list', { name: 'Polish steps' })
    expect(within(reloadedSteps).getByRole('button', { name: /Part 5/ })).toHaveTextContent('1/3')
    expect(within(reloadedSteps).getByRole('button', { name: /Part 5/ })).toHaveAttribute('aria-current', 'step')
  })

  it('enforces Option A rep strictness, unlocks stitch-in after isolate, and marks ladder complete on clean polish full-song check-in', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const round = makeTwinkleRound([4]) // Measure 2 (Part 1)
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 2,
      sectionIndex: 0,
      repsDone: 0,
      completed: false,
      polishRound: round,
      updatedAt: 1,
    })

    const { container } = await openTwinkle()
    expect(screen.getByRole('radio', { name: /Polish latest run/ })).toHaveAttribute('aria-checked', 'true')
    const stepsList = screen.getByRole('list', { name: 'Polish steps' })
    expect(within(stepsList).getByRole('button', { name: /Longer Part 1/ })).toBeDisabled()
    expect(within(stepsList).getByRole('button', { name: /Full song/ })).toBeDisabled()

    await startPlaying()
    // 1 wrong note before fixing -> Option A rejects isolate rep
    play('A', 'A', 'E', 'E', 'G', 'F#', 'F#', 'E')
    expect(await screen.findByText('Almost! Play every note right on the first try.')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '0 of 3 stars' })).toBeInTheDocument()

    play(...TWINKLE_P1)
    expect(await screen.findByText('Nice! 1 of 3 — play it again!')).toBeInTheDocument()
    play(...TWINKLE_P1)
    expect(await screen.findByText('Awesome! 2 of 3 — one more time!')).toBeInTheDocument()
    play(...TWINKLE_P1)
    expect(await screen.findByRole('heading', { name: 'You nailed Part 1!' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '▶ Next: Longer Part 1' }))
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(14)

    await startPlaying()
    play(...TWINKLE_P1, ...TWINKLE_P2)
    expect(await screen.findByText('Awesome! 1 of 2 — one more time!')).toBeInTheDocument()
    play(...TWINKLE_P1, ...TWINKLE_P2)
    expect(await screen.findByRole('heading', { name: 'You nailed Longer Part 1!' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '🎵 Play full song' }))
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(42)

    await startPlaying()
    play(...TWINKLE_FULL)
    expect(await screen.findByRole('heading', { name: /Clean full song/ })).toBeInTheDocument()

    await waitFor(async () => {
      const done = await db.songProgress.get('twinkle' as SongId)
      expect(done?.polishRound).toBeUndefined()
      expect(done?.completed).toBe(true)
    })

    // Listen first on the polishedClean results card exits polish mode cleanly into full-song wait mode
    fireEvent.click(screen.getByRole('button', { name: '👂 Listen first' }))
    expect(mockPlayMelody).toHaveBeenCalledTimes(1)
    expect(mockPlayMelody.mock.calls[0][0]).toHaveLength(42)
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(42)
    expect(screen.queryByRole('list', { name: 'Polish steps' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop the music' }))
    expect(screen.getByRole('radio', { name: /Learn step by step/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Stage 3 of 3: Full song')).toBeInTheDocument()
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(42)
    expect(container.querySelector('.practice-reps')).toBeNull()
    await startPlaying()
    play('E')
    expect(paintOf(container, 0)).toBe('current')
    play('A', 'A', 'E', 'E')
    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))
    await waitFor(async () => {
      const attempts = await db.songAttempts.orderBy('startedAt').toArray()
      expect(attempts.at(-1)?.mode).toBe('wait')
    })
  })

  it('creates Round 2 with before/after improvement when polish full-song check-in still has rough spots', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    // 2-spot round where all drill steps are done and currentStepIndex points to full-song
    const baseRound = makeTwinkleRound([4, 28])
    const readySteps = baseRound.steps.map((s) =>
      s.kind === 'full-song' ? s : { ...s, repsDone: s.repsRequired, completed: true },
    )
    const fullIndex = readySteps.findIndex((s) => s.kind === 'full-song')
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 2,
      sectionIndex: 0,
      repsDone: 0,
      completed: true,
      polishRound: { ...baseRound, steps: readySteps, currentStepIndex: fullIndex },
      updatedAt: 1,
    })

    const { container } = await openTwinkle()
    await startPlaying()
    // Fix Measure 9, only stumble once in Measure 2
    play('A', 'A', 'E', 'E', 'G', 'F#', 'F#', 'E', ...TWINKLE_FULL.slice(7))

    expect(await screen.findByText(/2 → 1/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '✨ Start Round 2 (1 spot)' })).toBeInTheDocument()
    // Full-song Staff stays uncropped (all 42 notes) and no Round 2 pill is falsely marked current
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(42)
    expect(screen.getByRole('list', { name: 'Polish steps' }).querySelector('[aria-current="step"]')).toBeNull()

    await waitFor(async () => {
      const saved = await db.songProgress.get('twinkle' as SongId)
      expect(saved?.polishRound?.roundNumber).toBe(2)
      expect(saved?.polishRound?.previousRoughCount).toBe(2)
      expect(saved?.polishRound?.sourceRoughCount).toBe(1)
    })

    // Play again launches the full song in wait mode (not loop or a drill step)
    fireEvent.click(screen.getByRole('button', { name: '🎻 Play again' }))
    expect(await screen.findByText("I'm listening! 👂")).toBeInTheDocument()
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(42)
    expect(container.querySelector('.practice-reps')).toBeNull()
    play('E')
    expect(paintOf(container, 0)).toBe('current')
    play('A', 'A', 'E', 'E')
    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))
    await waitFor(async () => {
      const attempts = await db.songAttempts.orderBy('startedAt').toArray()
      expect(attempts.at(-1)?.mode).toBe('wait')
    })
  })

  it('exits polish mode cleanly when clicking Listen first on the Round 2 results card', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const baseRound = makeTwinkleRound([4, 28])
    const readySteps = baseRound.steps.map((s) =>
      s.kind === 'full-song' ? s : { ...s, repsDone: s.repsRequired, completed: true },
    )
    const fullIndex = readySteps.findIndex((s) => s.kind === 'full-song')
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 2,
      sectionIndex: 0,
      repsDone: 0,
      completed: true,
      polishRound: { ...baseRound, steps: readySteps, currentStepIndex: fullIndex },
      updatedAt: 1,
    })

    const { container } = await openTwinkle()
    await startPlaying()
    // Fix Measure 9, only stumble once in Measure 2 -> triggers Round 2
    play('A', 'A', 'E', 'E', 'G', 'F#', 'F#', 'E', ...TWINKLE_FULL.slice(7))
    expect(await screen.findByRole('button', { name: '✨ Start Round 2 (1 spot)' })).toBeInTheDocument()

    // Click Listen first on the Round 2 results card
    fireEvent.click(screen.getByRole('button', { name: '👂 Listen first' }))
    expect(mockPlayMelody).toHaveBeenCalledTimes(1)
    expect(mockPlayMelody.mock.calls[0][0]).toHaveLength(42)
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(42)
    expect(screen.queryByRole('list', { name: 'Polish steps' })?.querySelector('[aria-current="step"]') ?? null).toBeNull()

    // Stopping the demo leaves the user in the full-song fallback mode, not ghost/loop polish mode
    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop the music' }))
    expect(screen.getByRole('radio', { name: /Learn step by step/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Stage 3 of 3: Full song')).toBeInTheDocument()
    expect(container.querySelectorAll('.practice-staff [data-playable]')).toHaveLength(42)
    expect(container.querySelector('.practice-reps')).toBeNull()

    await startPlaying()
    play('E')
    expect(paintOf(container, 0)).toBe('current')
    play('A', 'A', 'E', 'E')
    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))
    await waitFor(async () => {
      const attempts = await db.songAttempts.orderBy('startedAt').toArray()
      expect(attempts.at(-1)?.mode).toBe('wait')
    })
  })

  it('dismissing a polish round clears it without touching Learn step by step progress', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const round = makeTwinkleRound([4])
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 1,
      sectionIndex: 1,
      repsDone: 0,
      completed: false,
      polishRound: round,
      updatedAt: 1,
    })

    await openTwinkle()
    expect(screen.getByRole('radio', { name: /Polish latest run/ })).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss round' }))
    expect(screen.getByRole('radio', { name: /Learn step by step/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByRole('radio', { name: /Polish latest run/ })).toBeNull()
    expect(screen.getByText('Stage 2 of 3: Longer sections')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get('twinkle' as SongId)
      expect(saved?.stageIndex).toBe(1)
      expect(saved?.sectionIndex).toBe(1)
      expect(saved?.polishRound).toBeUndefined()
    })
  })

  it('does not overwrite an existing saved polish round when stopping a full-song run early', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const m9Round = makeTwinkleRound([28]) // Measure 9 (Part 5)
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 2,
      sectionIndex: 0,
      repsDone: 0,
      completed: true,
      polishRound: m9Round,
      updatedAt: 1,
    })

    await openTwinkle()
    fireEvent.click(screen.getByRole('radio', { name: /Play full song/ }))
    await startPlaying()

    // Error in Measure 2 (Part 1), stop after 14 notes (partial)
    play('A', 'A', 'E', 'E', 'G', 'F#', 'E', ...TWINKLE_P2)
    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))

    expect(await screen.findByRole('button', { name: '🔁 Measure 2' })).toBeInTheDocument()
    const afterStop = await db.songProgress.get('twinkle' as SongId)
    expect(afterStop?.polishRound).toEqual(m9Round)

    fireEvent.click(screen.getByRole('button', { name: '🔁 Measure 2' }))
    expect(screen.getByRole('radio', { name: /Learn step by step/ })).toHaveAttribute('aria-checked', 'true')
    const afterJump = await db.songProgress.get('twinkle' as SongId)
    expect(afterJump?.polishRound).toEqual(m9Round)
  })

  it('saves nothing when she stops after two notes', async () => {
    await openTwinkle()
    await startPlaying()
    play('A', 'A')
    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))
    expect(await screen.findByRole('button', { name: '🎻 Start playing' })).toBeInTheDocument()
    await startPlaying()
    play('A', 'A', 'E')
    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))
    await waitFor(async () => expect((await db.songAttempts.toArray()).map((a) => a.results.length)).toEqual([3]))
  })

  it('explains how to allow the microphone when it is blocked', async () => {
    mockMic.mockRejectedValue(new MicPermissionError('denied'))
    renderAt('/songs/twinkle')
    fireEvent.click(await screen.findByRole('button', { name: '🎻 Start playing' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ask a grown-up to click the 🔒 next to the web address')
  })
})

describe('SongListPage', () => {
  it('puts teacher songs first, shows stars or stage progress, then locked ones with what to learn', async () => {
    await updateProfile({ assignedSongIds: ['lightly-row' as SongId] })
    const lightly = BUILTIN_SONGS.find((s) => s.id === 'lightly-row')!
    await saveSongProgress({
      songId: lightly.id,
      structureKey: buildSongPlan(lightly).structureKey,
      stageIndex: 1,
      sectionIndex: 0,
      repsDone: 1,
      completed: false,
      updatedAt: 5,
    })
    await db.songAttempts.add({
      songId: 'twinkle' as SongId,
      startedAt: 1,
      durationMs: 1000,
      mode: 'play-through',
      results: [],
      accuracy: 0.95,
    })
    renderAt('/songs')

    const teacher = await screen.findByRole('region', { name: 'From your teacher' })
    const lightlyLink = within(teacher).getByRole('link', { name: /Lightly Row/ })
    expect(await within(lightlyLink).findByText('Stage 2/4 · Medium sections')).toBeInTheDocument()

    const mine = screen.getByRole('region', { name: 'Your songs' })
    const twinkle = within(mine).getByRole('link', { name: /Twinkle/ })
    expect(twinkle).toHaveAttribute('href', '/songs/twinkle')
    expect(await within(twinkle).findByRole('img', { name: '3 of 3 stars' })).toBeInTheDocument()
    const locked = screen.getByRole('region', { name: 'Coming soon' })
    expect(within(locked).queryAllByRole('link')).toHaveLength(0)
    expect(within(locked).getAllByText('Learn D string first').length).toBeGreaterThan(0)
  })

  it('shows polish badge on songs with an active polish round', async () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    const results: NoteResult[] = playableNotes(twinkle).map((n, i) => ({
      index: n.index,
      expected: n.midi,
      played: i === 4 || i === 28 ? midi(n.midi + 1) : n.midi,
      cents: 0,
      verdict: i === 4 || i === 28 ? 'wrong-note' : 'correct',
      wrongTries: i === 4 || i === 28 ? [midi(n.midi + 1)] : [],
    }))
    const round = buildPolishRound(twinkle, plan, results, { now: 100, sourceMode: 'wait' })!
    await saveSongProgress({
      songId: twinkle.id,
      structureKey: plan.structureKey,
      stageIndex: 2,
      sectionIndex: 0,
      repsDone: 0,
      completed: true,
      polishRound: round,
      updatedAt: 100,
    })
    await db.songAttempts.add({
      songId: twinkle.id,
      startedAt: 1,
      durationMs: 1000,
      mode: 'wait',
      results: [],
      accuracy: 0.95,
    })

    renderAt('/songs')
    const mine = await screen.findByRole('region', { name: 'Your songs' })
    const twinkleLink = within(mine).getByRole('link', { name: /Twinkle/ })
    expect(await within(twinkleLink).findByRole('img', { name: '3 of 3 stars' })).toBeInTheDocument()
    expect(await within(twinkleLink).findByText('✨ 2 spots to polish')).toBeInTheDocument()
  })
})
