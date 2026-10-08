import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { midi, parsePitch } from '../../music/pitch'
import { playTone } from '../../audio/synth'
import { db } from '../../store/db'
import { DEFAULT_PROFILE } from '../../store/profile'
import GamesPage from './GamesPage'

const playInput = vi.hoisted(() => ({
  onEvent: null as null | ((event: {
    type: 'note-start' | 'note-end'
    note: { startTime: number; endTime: number; midi: number; cents: number; hz: number }
  }) => void),
}))

vi.mock('../../audio/synth', () => ({
  playTone: vi.fn(),
}))

vi.mock('../shared/useNoteInput', () => ({
  useNoteInput: (onEvent: (event: {
    type: 'note-start' | 'note-end'
    note: { startTime: number; endTime: number; midi: number; cents: number; hz: number }
  }) => void) => {
    playInput.onEvent = onEvent
    return {
      status: 'idle' as const,
      frame: null,
      currentNote: null,
      async start() {},
      stop() {},
      simulate(note: number, cents = 0) {
        const heard = { startTime: 0, endTime: 0.4, midi: note, cents, hz: 440 }
        onEvent({ type: 'note-start', note: heard })
        onEvent({ type: 'note-end', note: heard })
      },
    }
  },
}))

beforeAll(() => {
  const box = {
    x: 0,
    y: 0,
    width: 16,
    height: 16,
    top: 0,
    left: 0,
    right: 16,
    bottom: 16,
    toJSON() {
      return {}
    },
  }
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => box,
  })
  const measure = {
    measureText: (text: string) => ({
      width: text.length * 8,
      actualBoundingBoxAscent: 10,
      actualBoundingBoxDescent: 3,
    }),
    font: '',
  }
  HTMLCanvasElement.prototype.getContext = (() => measure) as unknown as HTMLCanvasElement['getContext']
})

beforeEach(async () => {
  playInput.onEvent = null
  vi.mocked(playTone).mockClear()
  vi.spyOn(Math, 'random').mockReturnValue(0)
  await db.profile.put({ ...DEFAULT_PROFILE, createdAt: 1 })
  await db.noteCards.clear()
  await db.sessions.clear()
  await db.songAttempts.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/games/*" element={<GamesPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

function exactName(name: string): RegExp {
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name: exactName(name) }))
}

async function spelling(): Promise<string> {
  let text = ''
  await waitFor(() => {
    text = screen.getByTestId('question').getAttribute('data-spelling') ?? ''
    expect(text).not.toBe('')
  })
  return text
}

function spotClass(name: string): string | null {
  const buttons = screen.getAllByRole('button', { name: exactName(name) })
  const marked = buttons.find((button) => button.querySelector('.tone-good, .tone-oops'))
  const spot = (marked ?? buttons[0])?.querySelector('.spot-dot')
  return spot?.getAttribute('class') ?? null
}

function hear(note: number, startCents: number, endCents: number) {
  const emit = playInput.onEvent
  if (!emit) throw new Error('play input is not listening')
  const heard = { startTime: 0, endTime: 0, midi: note, cents: startCents, hz: 440 }
  emit({ type: 'note-start', note: heard })
  emit({ type: 'note-end', note: { ...heard, cents: endCents, endTime: 0.4 } })
}

describe('name that note', () => {
  it('saves a right letter and a wrong letter on the card', async () => {
    renderAt('/games/name')
    expect(await spelling()).toBe('A4')
    press('A')
    expect(await screen.findByText('Yes!')).toBeInTheDocument()
    expect(vi.mocked(playTone)).not.toHaveBeenCalled()
    await waitFor(async () => {
      const saved = await db.noteCards.get('name:69')
      expect(saved?.box).toBe(2)
      expect(saved?.correct).toBe(1)
      expect(saved?.wrong).toBe(0)
      expect(saved?.mode).toBe('name')
      expect(saved?.midi).toBe(69)
    })

    press('Next')
    await waitFor(() => {
      expect(screen.getByTestId('question').getAttribute('data-spelling')).toBe('B4')
    })
    press('C')
    expect(await screen.findByText("Almost! It's B")).toBeInTheDocument()
    expect(vi.mocked(playTone)).toHaveBeenCalledWith(71, 0.9)
    expect(spotClass('A string, 1')).toBe('spot-dot tone-good')
    await waitFor(async () => {
      const saved = await db.noteCards.get('name:71')
      expect(saved?.box).toBe(1)
      expect(saved?.correct).toBe(0)
      expect(saved?.wrong).toBe(1)
      expect(saved?.midi).toBe(71)
    })
  })

  it('records a finished round', async () => {
    renderAt('/games/name')
    let previous = ''
    for (let index = 0; index < 10; index += 1) {
      await waitFor(() => {
        const current = screen.getByTestId('question').getAttribute('data-spelling')
        expect(current).toBeTruthy()
        expect(current).not.toBe(previous)
      })
      const current = screen.getByTestId('question').getAttribute('data-spelling') ?? ''
      previous = current
      const pitch = parsePitch(current)
      if (pitch.alter === 1) {
        press('Sharp')
        expect(screen.getByRole('button', { name: exactName('Sharp') })).toHaveAttribute('aria-pressed', 'true')
      }
      if (pitch.alter === -1) press('Flat')
      press(pitch.step)
      await screen.findByRole('button', { name: exactName('Next') })
      press('Next')
    }
    expect(await screen.findByText('You knew every note!')).toBeInTheDocument()
    expect(screen.getByText('10 of 10')).toBeInTheDocument()
    expect(screen.getByLabelText('3 of 3 stars')).toBeInTheDocument()
    await waitFor(async () => {
      const sessions = await db.sessions.toArray()
      expect(sessions.map((session) => ({ kind: session.kind, detail: session.detail, score: session.score }))).toEqual([
        { kind: 'game', detail: 'name', score: 1 },
      ])
    })
  })
})

describe('where does it live', () => {
  it('saves a right spot and a wrong spot on the card', async () => {
    renderAt('/games/find')
    expect(await spelling()).toBe('A4')
    expect(screen.queryByRole('button', { name: exactName('A string, Low 1') })).toBeNull()
    expect(screen.queryByRole('button', { name: exactName('E string, High 3') })).toBeNull()
    expect(screen.getByRole('button', { name: exactName('A string, Open') })).toHaveAttribute('aria-disabled', 'false')

    press('A string, Open')
    expect(await screen.findByText('Yes!')).toBeInTheDocument()
    expect(spotClass('A string, Open')).toBe('spot-dot tone-good')
    await waitFor(async () => {
      const saved = await db.noteCards.get('find:69')
      expect(saved?.box).toBe(2)
      expect(saved?.correct).toBe(1)
      expect(saved?.wrong).toBe(0)
    })

    press('Next')
    await waitFor(() => {
      expect(screen.getByTestId('question').getAttribute('data-spelling')).toBe('B4')
    })
    press('D string, Open')
    expect(await screen.findByText("Almost! It's B")).toBeInTheDocument()
    expect(vi.mocked(playTone)).toHaveBeenCalledWith(71, 0.9)
    expect(spotClass('A string, 1')).toBe('spot-dot tone-good')
    expect(spotClass('D string, Open')).toBe('spot-dot tone-oops')
    await waitFor(async () => {
      const saved = await db.noteCards.get('find:71')
      expect(saved?.box).toBe(1)
      expect(saved?.correct).toBe(0)
      expect(saved?.wrong).toBe(1)
    })
  })
})

describe('play it', () => {
  it('counts the right pitch even when it is out of tune, and a wrong pitch as a miss', async () => {
    renderAt('/games/play')
    expect(await spelling()).toBe('A4')
    press("I'm ready")
    expect(await screen.findByRole('button', { name: exactName('Listening...') })).toBeInTheDocument()
    hear(69, 0, 40)
    expect(await screen.findByText('Yes!')).toBeInTheDocument()
    expect(screen.getByText('a little high')).toBeInTheDocument()
    expect(screen.getByText('A little high. Roll your finger back toward the scroll.')).toBeInTheDocument()
    expect(vi.mocked(playTone)).not.toHaveBeenCalled()
    await waitFor(async () => {
      const saved = await db.noteCards.get('play:69')
      expect(saved?.box).toBe(2)
      expect(saved?.correct).toBe(1)
      expect(saved?.wrong).toBe(0)
    })

    press('Next')
    await waitFor(() => {
      expect(screen.getByTestId('question').getAttribute('data-spelling')).toBe('B4')
    })
    press("I'm ready")
    expect(await screen.findByRole('button', { name: exactName('Listening...') })).toBeInTheDocument()
    hear(60, 0, 0)
    expect(await screen.findByText("Almost! It's B")).toBeInTheDocument()
    expect(screen.queryByText('just right!')).not.toBeInTheDocument()
    expect(vi.mocked(playTone)).toHaveBeenCalledWith(71, 0.9)
    expect(spotClass('A string, 1')).toBe('spot-dot tone-good')
    expect(spotClass('G string, 3')).toBe('spot-dot tone-oops')
    await waitFor(async () => {
      const saved = await db.noteCards.get('play:71')
      expect(saved?.box).toBe(1)
      expect(saved?.correct).toBe(0)
      expect(saved?.wrong).toBe(1)
    })
  })
})

describe('game picker', () => {
  it('shows how many notes she knows and opens a game', async () => {
    await db.noteCards.put({
      key: 'name:69',
      mode: 'name',
      midi: midi(69),
      box: 3,
      dueAt: 0,
      correct: 2,
      wrong: 0,
      lastSeenAt: 1,
    })
    renderAt('/games')
    expect(await screen.findByRole('heading', { name: 'Name that note' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Where does it live?' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Play it!' })).toBeInTheDocument()
    expect(await screen.findByText('You know 1 of 8 notes')).toBeInTheDocument()
    expect(screen.getAllByText('You know 0 of 8 notes')).toHaveLength(2)

    fireEvent.click(screen.getByRole('link', { name: /Name that note/ }))
    await waitFor(() => {
      expect(screen.getByTestId('question').getAttribute('data-spelling')).toBe('B4')
    })
  })

  it('says when she has no notes yet', async () => {
    await db.profile.put({ ...DEFAULT_PROFILE, unlockedSkills: [], createdAt: 1 })
    renderAt('/games/name')
    expect(await screen.findByText('No notes yet. Ask a grown-up to unlock some.')).toBeInTheDocument()
  })
})
