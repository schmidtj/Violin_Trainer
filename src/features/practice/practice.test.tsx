import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MicPermissionError, startMicrophone } from '../../audio/microphone'
import type { SongId } from '../../music/song'
import { db } from '../../store/db'
import { loadProfile, updateProfile } from '../../store/profile'
import PracticePage from './PracticePage'
import SongListPage from './SongListPage'

vi.mock('../../audio/microphone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/microphone')>()),
  startMicrophone: vi.fn(),
}))

const mockMic = vi.mocked(startMicrophone)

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

function play(...notes: (keyof typeof SPOT)[]) {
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
  it('moves the highlight along as she plays the right notes', async () => {
    const { container } = await openTwinkle()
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

    fireEvent.click(screen.getByRole('button', { name: '⏹ Stop' }))
    fireEvent.click(container.querySelector('.practice-staff [data-playable="4"]') as Element)
    await startPlaying()
    play('F#')
    expect(screen.getByRole('status')).toHaveTextContent('A little high. Roll your finger back toward the scroll.')
  })

  it('saves the first phrase of a play-through with each verdict, then jumps to the tricky measure', async () => {
    await openTwinkle()
    fireEvent.click(screen.getByRole('radio', { name: 'Play it all' }))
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
    expect(attempt.results.map((r) => r.verdict)).toEqual([
      'correct', 'correct', 'correct', 'correct',
      'wrong-note', 'correct', 'correct',
      'correct', 'correct', 'correct', 'correct',
      'correct', 'correct', 'correct',
    ])
    expect(attempt.results[4]).toMatchObject({ expected: 78, played: 79, wrongTries: [79] })
    expect(attempt.accuracy).toBeCloseTo(13 / 14)
    await waitFor(async () => expect((await db.sessions.toArray()).map((s) => [s.kind, s.detail])).toEqual([['song', 'twinkle']]))

    fireEvent.click(screen.getByRole('button', { name: '🔁 Measure 2' }))
    expect(screen.getByRole('radio', { name: 'Practice a measure' })).toHaveAttribute('aria-checked', 'true')
    expect(await screen.findByText("I'm listening! 👂")).toBeInTheDocument()
    expect(screen.getByText('Measure 2')).toBeInTheDocument()
  })

  it('counts three times through a measure, saving each one', async () => {
    const { container } = await openTwinkle()
    fireEvent.click(container.querySelector('.practice-staff [data-playable="4"]') as Element)
    expect(screen.getByRole('radio', { name: 'Practice a measure' })).toHaveAttribute('aria-checked', 'true')
    await startPlaying()

    play('F#', 'F#', 'E')
    expect(screen.getByRole('img', { name: '1 of 3 stars' })).toBeInTheDocument()
    expect(paintOf(container, 4)).toBe('current')
    play('F#', 'F#', 'E', 'F#', 'F#', 'E')

    expect(await screen.findByRole('heading', { name: 'You played measure 2 three times!' })).toBeInTheDocument()
    await waitFor(async () => expect(await db.songAttempts.count()).toBe(3))
    const attempts = await db.songAttempts.toArray()
    expect(attempts.map((a) => [a.mode, a.measures, a.accuracy])).toEqual([
      ['loop', [1, 1], 1],
      ['loop', [1, 1], 1],
      ['loop', [1, 1], 1],
    ])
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
  it('puts teacher songs first, then unlocked songs, then locked ones with what to learn', async () => {
    await updateProfile({ assignedSongIds: ['lightly-row' as SongId] })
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
    expect(within(teacher).getAllByRole('link').map((a) => a.textContent)).toEqual(['Lightly RowNew!'])
    const mine = screen.getByRole('region', { name: 'Your songs' })
    const twinkle = within(mine).getByRole('link', { name: /Twinkle/ })
    expect(twinkle).toHaveAttribute('href', '/songs/twinkle')
    expect(await within(twinkle).findByRole('img', { name: '3 of 3 stars' })).toBeInTheDocument()
    const locked = screen.getByRole('region', { name: 'Coming soon' })
    expect(within(locked).queryAllByRole('link')).toHaveLength(0)
    expect(within(locked).getAllByText('Learn D string first').length).toBeGreaterThan(0)
  })
})
