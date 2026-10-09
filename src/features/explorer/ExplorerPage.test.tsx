import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { DetectedNote, PitchFrame, SegmenterEvent } from '../../audio/types'
import { playTone } from '../../audio/synth'
import { midi, midiOf, midiToHz, parsePitch, type Midi } from '../../music/pitch'
import { db } from '../../store/db'
import { DEFAULT_PROFILE } from '../../store/profile'
import ExplorerPage from './ExplorerPage'

vi.mock('../../audio/synth', () => ({
  playTone: vi.fn(),
}))

const harness = vi.hoisted(() => ({
  status: 'idle' as 'idle' | 'requesting' | 'listening' | 'denied' | 'error',
  frame: null as PitchFrame | null,
  currentNote: null as DetectedNote | null,
  onEvent: undefined as ((event: SegmenterEvent) => void) | undefined,
  start: vi.fn(async () => {}),
  stop: vi.fn(),
  simulate: vi.fn(),
}))

vi.mock('../shared/useNoteInput', () => ({
  useNoteInput: (onEvent?: (event: SegmenterEvent) => void) => {
    harness.onEvent = onEvent
    return {
      status: harness.status,
      frame: harness.frame,
      currentNote: harness.currentNote,
      start: harness.start,
      stop: harness.stop,
      simulate: harness.simulate,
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

function note(m: Midi, cents = 0): DetectedNote {
  const hz = midiToHz(m + cents / 100)
  return { startTime: 1, endTime: 1, midi: m, cents, hz }
}

function frame(hz: number): PitchFrame {
  return { time: 1, hz, clarity: 1, rms: 0.2 }
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ExplorerPage />
    </MemoryRouter>,
  )
}

describe('ExplorerPage', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  beforeEach(async () => {
    harness.status = 'idle'
    harness.frame = null
    harness.currentNote = null
    harness.onEvent = undefined
    harness.start.mockClear()
    harness.stop.mockClear()
    vi.mocked(playTone).mockClear()
    await db.profile.clear()
    await db.sessions.clear()
  })

  it('shows C♯ on the staff name and the high 2nd finger on the A string', () => {
    harness.currentNote = note(midiOf(parsePitch('C#5')))
    renderPage()

    expect(screen.getByRole('heading', { name: 'C♯' })).toBeInTheDocument()
    const spot = screen.getByRole('button', { name: 'A string, High 2' })
    expect(spot.querySelector('.tone-played')).toBeInTheDocument()
    expect(document.querySelector('.tone-hint')).toBeNull()
  })

  it('marks open E as the note she played and 4th finger on A as another way', () => {
    harness.currentNote = note(midiOf(parsePitch('E5')))
    renderPage()

    expect(screen.getByRole('button', { name: 'E string, Open' }).querySelector('.tone-played')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'A string, 4' }).querySelector('.tone-hint')).toBeInTheDocument()
  })

  it('uses the spelling she learned, B♭, once that skill is unlocked', async () => {
    await db.profile.put({ ...DEFAULT_PROFILE, unlockedSkills: ['low1'], createdAt: 1 })
    harness.currentNote = note(midiOf(parsePitch('Bb4')))
    renderPage()

    expect(await screen.findByRole('heading', { name: 'B♭' })).toBeInTheDocument()
  })

  it('says when a note sits outside first position', () => {
    harness.currentNote = note(midi(84))
    renderPage()

    expect(screen.getByText("That's outside first position.")).toBeInTheDocument()
    expect(document.querySelector('.tone-played')).toBeNull()
  })

  it('keeps the note up after it ends, then lets it go', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    renderPage()
    const played = note(midiOf(parsePitch('C#5')))

    act(() => {
      harness.onEvent?.({ type: 'note-start', note: played })
    })
    expect(screen.getByRole('heading', { name: 'C♯' })).toBeInTheDocument()

    act(() => {
      harness.onEvent?.({ type: 'note-end', note: played })
    })
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByRole('heading', { name: 'C♯' })).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(screen.queryByRole('heading', { name: 'C♯' })).not.toBeInTheDocument()
  })

  it('keeps a trail of the last eight notes', () => {
    renderPage()
    const played = ['C#5', 'D5', 'E5', 'F#5', 'G#5', 'A5', 'B5', 'C6', 'D6']
    played.forEach((pitch, index) => {
      act(() => {
        harness.onEvent?.({
          type: 'note-start',
          note: { ...note(midiOf(parsePitch(pitch))), startTime: index },
        })
      })
    })

    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'D',
      'E',
      'F♯',
      'G♯',
      'A',
      'B',
      'C',
      'D',
    ])
  })

  it('explains a denied microphone in plain words', () => {
    harness.status = 'denied'
    renderPage()

    expect(screen.getByText(/allow the microphone/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('reads a little low when the A string is 48 cents flat', () => {
    const played = note(midi(69), -48)
    harness.currentNote = played
    harness.frame = frame(played.hz)
    renderPage()

    fireEvent.click(screen.getByRole('tab', { name: 'Tune my strings' }))
    fireEvent.click(screen.getByRole('button', { name: /^A string$/ }))

    expect(screen.getByRole('img', { name: 'a little low' })).toBeInTheDocument()
    expect(screen.getByText('a little low (tighten / ask a grown-up to turn the fine tuner)')).toBeInTheDocument()
    expect(playTone).toHaveBeenCalledWith(69, 1.5)
    expect(screen.getByRole('button', { name: 'A string, Open' }).querySelector('.tone-played')).toBeInTheDocument()
  })

  it('judges the string she picked when a different note is closer', () => {
    const played = note(midi(68))
    harness.currentNote = played
    harness.frame = frame(played.hz)
    renderPage()

    fireEvent.click(screen.getByRole('tab', { name: 'Tune my strings' }))
    fireEvent.click(screen.getByRole('button', { name: /^A string$/ }))

    expect(screen.getByRole('img', { name: 'a little low' })).toBeInTheDocument()
    expect(screen.getByText('Play the open string.')).toBeInTheDocument()
  })

  it('hears an open A and calls it just right without her tapping the string', () => {
    const played = note(midi(69))
    harness.currentNote = played
    harness.frame = frame(played.hz)
    renderPage()

    fireEvent.click(screen.getByRole('tab', { name: 'Tune my strings' }))

    expect(screen.getByRole('img', { name: 'just right!' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'A string, Open' }).querySelector('.tone-good')).toBeInTheDocument()
    expect(screen.queryByText(/fine tuner/)).not.toBeInTheDocument()
    expect(playTone).not.toHaveBeenCalled()
  })

  it('plays each finger note on the A string and moves on once she plays it in tune', async () => {
    await db.profile.put({ ...DEFAULT_PROFILE, unlockedSkills: ['open-a-e', 'a-string-high2'], createdAt: 1 })
    renderPage()
    fireEvent.click(screen.getByRole('tab', { name: 'Check my fingers' }))
    fireEvent.click(screen.getByRole('button', { name: 'A string fingers' }))

    expect(await screen.findByText('Open A string')).toBeInTheDocument()
    expect(playTone).toHaveBeenLastCalledWith(69, 1.5)
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['0', '1', 'High 2', '3', '4'])

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    act(() => {
      harness.onEvent?.({ type: 'note-end', note: note(midi(69), 3) })
    })
    expect(screen.getByText("Yes! That's A.")).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(screen.getByText('1st finger on the A string')).toBeInTheDocument()
    expect(playTone).toHaveBeenLastCalledWith(71, 1.5)

    act(() => {
      harness.onEvent?.({ type: 'note-end', note: note(midi(70)) })
    })
    expect(screen.getByText(/a bit low\. Move your finger up toward the bridge/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'A string, 1' }).querySelector('.tone-target')).toBeInTheDocument()
  })

  it('saves an explore session when she stops after half a minute', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const view = renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Start listening' }))
    harness.status = 'listening'
    view.rerender(
      <MemoryRouter>
        <ExplorerPage />
      </MemoryRouter>,
    )
    now.mockReturnValue(31_000)
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))

    await waitFor(async () => {
      const rows = await db.sessions.toArray()
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        kind: 'explore',
        score: 1,
        startedAt: 1_000,
        endedAt: 31_000,
        detail: 'explore',
      })
    })
  })

  it('does not save a session shorter than half a minute', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const view = renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Start listening' }))
    harness.status = 'listening'
    view.rerender(
      <MemoryRouter>
        <ExplorerPage />
      </MemoryRouter>,
    )
    now.mockReturnValue(2_000)
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))

    await expect(db.sessions.count()).resolves.toBe(0)
  })
})
