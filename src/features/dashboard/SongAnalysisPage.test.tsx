import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { analyzeSongHistory, buildMasteryPlan } from '../../music/masteryAnalysis'
import { midi } from '../../music/pitch'
import type { NoteResult } from '../../music/results'
import { buildSongPlan } from '../../music/sections'
import { parseMeasures, playableNotes, type Song, type SongId } from '../../music/song'
import { buildPolishRound } from '../../music/songAnalysis'
import { BUILTIN_SONGS } from '../../songs/library'
import { db, type SongAttempt } from '../../store/db'
import { updateProfile } from '../../store/profile'
import * as songProgressStore from '../../store/songProgress'
import { initialSongProgress, saveSongProgress } from '../../store/songProgress'
import DashboardPage from './DashboardPage'
import { clearParentSession, markParentSession } from './pinFlow'
import { resetAppDb } from './resetAppDb'

const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
const twinklePlan = buildSongPlan(twinkle)
const twinkleNotes = playableNotes(twinkle)

function makeAttempt(
  startedAt: number,
  options: {
    songId?: SongId
    mode?: SongAttempt['mode']
    measures?: readonly [number, number]
    durationMs?: number
    customize?: (note: (typeof twinkleNotes)[number]) => Partial<NoteResult>
  } = {},
): SongAttempt {
  const { songId = twinkle.id, mode = 'wait', measures, durationMs = 12_000, customize } = options
  const slice = measures
    ? twinkleNotes.filter((n) => n.measureIndex >= measures[0] && n.measureIndex <= measures[1])
    : twinkleNotes
  const results: NoteResult[] = slice.map((n) => ({
    index: n.index,
    expected: n.midi,
    played: n.midi,
    cents: 0,
    verdict: 'correct',
    wrongTries: [],
    ...(customize?.(n) ?? {}),
  }))
  const correctCount = results.filter(
    (r) => r.verdict === 'correct' && r.wrongTries.length === 0,
  ).length
  return {
    songId,
    startedAt,
    durationMs,
    mode,
    ...(measures ? { measures } : {}),
    results,
    accuracy: results.length > 0 ? correctCount / results.length : 1,
  }
}

function seedThreeFullRunsAndDrills(): SongAttempt[] {
  const fullRuns: SongAttempt[] = [0, 1, 2].map((runIdx) =>
    makeAttempt(1_700_000_000_000 + runIdx * 60_000, {
      mode: runIdx === 1 ? 'play-through' : 'wait',
      durationMs: 14_000 + runIdx * 1000,
      customize: (n) => {
        // Part 1 wrong notes on E5 (index 2, 3)
        if (n.index === 2 || (runIdx < 2 && n.index === 3)) {
          return {
            played: midi(n.midi + 1),
            verdict: 'wrong-note',
            wrongTries: [midi(n.midi + 1)],
            cents: null,
          }
        }
        // Part 5 F#5 slightly sharp & C#5 clearly sharp across the song
        if (n.midi === 73) {
          return { verdict: 'out-of-tune', cents: 18 }
        }
        if (n.index === 32 || n.index === 33) {
          return { verdict: 'out-of-tune', cents: 15 }
        }
        // Open A string slightly sharp
        if (n.midi === 69) {
          return { verdict: 'correct', cents: 14 }
        }
        return { cents: 0 }
      },
    }),
  )
  const cleanDrills: SongAttempt[] = [0, 1].map((drillIdx) =>
    makeAttempt(1_700_000_500_000 + drillIdx * 30_000, {
      mode: 'loop',
      measures: [0, 1],
      durationMs: 5000,
      customize: () => ({ cents: 0 }),
    }),
  )
  return [...fullRuns, ...cleanDrills]
}

function renderDashboard(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/parent/*" element={<DashboardPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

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
    toJSON: () => ({}),
  }
  Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => box })
  const measure = {
    measureText: (text: string) => ({
      width: text.length * 8,
      actualBoundingBoxAscent: 10,
      actualBoundingBoxDescent: 3,
    }),
    font: '',
  }
  HTMLCanvasElement.prototype.getContext = (() =>
    measure) as unknown as HTMLCanvasElement['getContext']
})

beforeEach(async () => {
  clearParentSession()
  await resetAppDb()
  await updateProfile({ parentPin: '1234', name: 'Mina' })
  markParentSession()
})

afterEach(() => {
  cleanup()
  clearParentSession()
  vi.restoreAllMocks()
})

describe('SongAnalysisPage', () => {
  it('shows a neutral 0-run state and lets parents pin a section and save a coach note', async () => {
    renderDashboard('/parent/songs/twinkle/analysis')
    const table = await screen.findByRole('table', { name: 'Section breakdown' })
    expect(
      screen.getByRole('heading', { name: 'Twinkle, Twinkle, Little Star' }),
    ).toBeInTheDocument()
    const runHistory = screen.getByRole('region', { name: 'Run history' })
    expect(within(runHistory).getByText(/No full-song runs yet/)).toBeInTheDocument()
    expect(within(table).getAllByText('Not played yet')).toHaveLength(6)
    expect(within(table).queryByText('Needs work')).not.toBeInTheDocument()
    expect(within(table).queryByText('0%')).not.toBeInTheDocument()

    // Empty parentFocus and empty draft keep Apply disabled
    expect(screen.getByRole('button', { name: 'Apply to Mastery plan' })).toBeDisabled()

    // Pin Part 2 and type a coach note
    fireEvent.click(within(table).getByRole('button', { name: 'Pin Part 2' }))
    fireEvent.change(screen.getByLabelText(/Coach note/), {
      target: { value: 'Keep bow straight on Part 2' },
    })

    // Live preview updates before clicking Apply
    const strategy = screen.getByRole('region', { name: 'Practice strategy' })
    const part2Step = within(strategy).getByText('Part 2').closest('li')!
    expect(within(part2Step).getByText('Pinned')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Apply to Mastery plan' }))
    expect(await screen.findByText('Mastery plan updated!')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get(twinkle.id)
      expect(saved?.parentFocus?.pinnedSections).toEqual([{ sectionIndex: 1, strategy: 'auto' }])
      expect(saved?.parentFocus?.coachNote).toBe('Keep bow straight on Part 2')
      expect(saved?.masteryPlan?.steps.some((s) => s.pinned && s.sectionIndex === 1)).toBe(true)
    })
  })

  it('renders full diagnostics, fingerboard, intonation drift, and zooms Staff on section click', async () => {
    await db.songAttempts.bulkAdd(seedThreeFullRunsAndDrills())

    const { container } = renderDashboard('/parent/songs/twinkle/analysis')
    const breakdownTable = await screen.findByRole('table', { name: 'Section breakdown' })
    expect(
      screen.getByRole('heading', { name: 'Twinkle, Twinkle, Little Star' }),
    ).toBeInTheDocument()

    // Run history sparkline & table
    expect(
      screen.getByRole('img', { name: 'Full-song accuracy over time' }),
    ).toBeInTheDocument()
    const historyTable = screen.getByRole('table', { name: 'Full-song run history' })
    expect(within(historyTable).getAllByRole('row')).toHaveLength(4) // 1 header + 3 full runs

    // Trouble notes + Fingerboard
    const troubleSection = screen.getByRole('region', { name: 'Trouble notes' })
    expect(
      within(troubleSection).getByRole('img', { name: 'Violin fingerboard, G string on the left' }),
    ).toBeInTheDocument()
    expect(within(troubleSection).getByText('open E string')).toBeInTheDocument()
    expect(within(troubleSection).getByText('5 wrong')).toBeInTheDocument()

    // Song intonation lists both fingered and open-string drift
    const intonationSection = screen.getByRole('region', { name: 'Song intonation' })
    expect(
      within(intonationSection).getByText(/2nd finger on the A string tends to be \d+ cents sharp/),
    ).toBeInTheDocument()
    expect(
      within(intonationSection).getByText(/Open string on the A string tends to be \d+ cents sharp/),
    ).toBeInTheDocument()
    expect(within(intonationSection).getByText('Open string')).toBeInTheDocument()

    // Staff initially shows all 42 playable notes
    await waitFor(() => {
      expect(container.querySelectorAll('.analysis-staff [data-playable]')).toHaveLength(42)
    })

    // Click Part 2 row in Section Breakdown to zoom Staff to Part 2's 7 notes
    fireEvent.click(within(breakdownTable).getByText('Part 2'))

    await waitFor(() => {
      expect(container.querySelectorAll('.analysis-staff [data-playable]')).toHaveLength(7)
    })

    // Show full song restores all 42 notes
    fireEvent.click(screen.getByRole('button', { name: 'Show full song' }))
    await waitFor(() => {
      expect(container.querySelectorAll('.analysis-staff [data-playable]')).toHaveLength(42)
    })
  })

  it('caps pins at 3, overrides strategy live, and applies/resets non-destructively', async () => {
    await db.songAttempts.bulkAdd(seedThreeFullRunsAndDrills())
    const polishRound = buildPolishRound(
      twinkle,
      twinklePlan,
      [
        {
          index: 0,
          expected: twinkleNotes[0].midi,
          played: midi(twinkleNotes[0].midi + 1),
          cents: null,
          verdict: 'wrong-note',
          wrongTries: [midi(twinkleNotes[0].midi + 1)],
        },
      ],
      { now: 1_700_000_000_000, sourceMode: 'wait' },
    )!
    await saveSongProgress({
      ...initialSongProgress(twinkle.id, twinklePlan, 1_700_000_000_000),
      stageIndex: 1,
      sectionIndex: 2,
      repsDone: 1,
      polishRound,
    })

    renderDashboard('/parent/songs/twinkle/analysis')
    const breakdownTable = await screen.findByRole('table', { name: 'Section breakdown' })

    // Pin 3 sections -> 4th pin button becomes disabled
    fireEvent.click(within(breakdownTable).getByRole('button', { name: 'Pin Part 1' }))
    fireEvent.click(within(breakdownTable).getByRole('button', { name: 'Pin Part 3' }))
    fireEvent.click(within(breakdownTable).getByRole('button', { name: 'Pin Part 5' }))
    expect(within(breakdownTable).getByRole('button', { name: 'Pin Part 2' })).toBeDisabled()

    // Override Part 5 strategy to Tuning focus and enter a coach note
    fireEvent.change(within(breakdownTable).getByLabelText('Strategy for Part 5'), {
      target: { value: 'intonation' },
    })
    fireEvent.change(screen.getByLabelText(/Coach note/), {
      target: { value: 'Listen to ring on F#' },
    })

    // Live preview reflects pinned tuning-focus step immediately
    const strategy = screen.getByRole('region', { name: 'Practice strategy' })
    expect(within(strategy).getAllByText('Pinned')).toHaveLength(3)
    const part5Step = within(strategy).getByText('Part 5').closest('li')!
    expect(within(part5Step).getByText('Pinned')).toBeInTheDocument()
    expect(within(part5Step).getByText('Tuning focus')).toBeInTheDocument()

    // Apply persists parentFocus + masteryPlan while keeping ladder & polishRound untouched
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Mastery plan' }))
    expect(await screen.findByText('Mastery plan updated!')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get(twinkle.id)
      expect(saved?.stageIndex).toBe(1)
      expect(saved?.sectionIndex).toBe(2)
      expect(saved?.repsDone).toBe(1)
      expect(saved?.polishRound).toEqual(polishRound)
      expect(saved?.parentFocus?.pinnedSections).toEqual([
        { sectionIndex: 0, strategy: 'auto' },
        { sectionIndex: 2, strategy: 'auto' },
        { sectionIndex: 4, strategy: 'intonation' },
      ])
      expect(saved?.parentFocus?.coachNote).toBe('Listen to ring on F#')
      expect(
        saved?.masteryPlan?.steps.some(
          (s) => s.kind === 'tuning-focus' && s.sectionIndex === 4 && s.pinned,
        ),
      ).toBe(true)
    })

    // Reset clears parentFocus while preserving ladder & polishRound
    fireEvent.click(screen.getByRole('button', { name: 'Reset to automatic' }))
    expect(await screen.findByText('Reset to automatic practice plan.')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get(twinkle.id)
      expect(saved?.parentFocus).toBeUndefined()
      expect(saved?.stageIndex).toBe(1)
      expect(saved?.sectionIndex).toBe(2)
      expect(saved?.repsDone).toBe(1)
      expect(saved?.polishRound).toEqual(polishRound)
      expect(saved?.masteryPlan).toBeDefined()
    })
  })

  it('clears masteryPlan on Reset to automatic when fewer than 2 full-song runs exist', async () => {
    await db.songAttempts.add(makeAttempt(1_700_000_000_000))
    renderDashboard('/parent/songs/twinkle/analysis')
    const breakdownTable = await screen.findByRole('table', { name: 'Section breakdown' })

    fireEvent.click(within(breakdownTable).getByRole('button', { name: 'Pin Part 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Mastery plan' }))
    expect(await screen.findByText('Mastery plan updated!')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get(twinkle.id)
      expect(saved?.masteryPlan).toBeDefined()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Reset to automatic' }))
    expect(await screen.findByText('Reset to automatic practice plan.')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get(twinkle.id)
      expect(saved?.parentFocus).toBeUndefined()
      expect(saved?.masteryPlan).toBeUndefined()
    })
  })

  it('hides pin and strategy controls for a 1-stage tiny song', async () => {
    const tinySong: Song = {
      id: 'tiny-song' as SongId,
      title: 'Tiny Four Notes',
      source: 'user',
      key: 'A',
      timeSignature: [4, 4],
      tempoBpm: 72,
      skills: ['open-a-e'],
      order: 99,
      measures: parseMeasures('A4:q B4:q C#5:q D5:q'),
    }
    await db.userSongs.add(tinySong)

    renderDashboard('/parent/songs/tiny-song/analysis')
    expect(await screen.findByText(/too short for section plans/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Tiny Four Notes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pin Part/ })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Coach note/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Apply to Mastery plan' }),
    ).not.toBeInTheDocument()
  })

  it('preserves active masteryPlan progress when only coachNote changes, and clears parentFocus when draft becomes empty', async () => {
    const attempts = seedThreeFullRunsAndDrills()
    await db.songAttempts.bulkAdd(attempts)
    const analysis = analyzeSongHistory(twinkle, twinklePlan, attempts)
    const basePlan = buildMasteryPlan(twinkle, twinklePlan, analysis, {
      now: 1_700_000_600_000,
      sourceMode: 'wait',
      parentFocus: {
        pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }],
        coachNote: 'Original note',
        updatedAt: 1_700_000_600_000,
      },
    })!
    const progressedPlan = {
      ...basePlan,
      currentStepIndex: Math.min(1, basePlan.steps.length - 1),
      steps: basePlan.steps.map((step, idx) =>
        idx === 0
          ? { ...step, repsDone: step.repsRequired, completed: true }
          : idx === 1
            ? { ...step, repsDone: Math.min(1, step.repsRequired), completed: false }
            : step,
      ),
    }
    await saveSongProgress({
      ...initialSongProgress(twinkle.id, twinklePlan, 1_700_000_600_000),
      parentFocus: {
        pinnedSections: [{ sectionIndex: 0, strategy: 'auto' }],
        coachNote: 'Original note',
        updatedAt: 1_700_000_600_000,
      },
      masteryPlan: progressedPlan,
      updatedAt: 1_700_000_600_000,
    })

    renderDashboard('/parent/songs/twinkle/analysis')
    const noteInput = await screen.findByLabelText(/Coach note/)
    fireEvent.change(noteInput, { target: { value: 'Updated wrist reminder' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Mastery plan' }))
    expect(await screen.findByText('Mastery plan updated!')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get(twinkle.id)
      expect(saved?.parentFocus?.coachNote).toBe('Updated wrist reminder')
      expect(saved?.masteryPlan).toEqual(progressedPlan)
    })

    // Unpinning the section and clearing the note then clicking Apply clears parentFocus cleanly
    const breakdownTable = screen.getByRole('table', { name: 'Section breakdown' })
    fireEvent.click(within(breakdownTable).getByRole('button', { name: 'Unpin Part 1' }))
    fireEvent.change(screen.getByLabelText(/Coach note/), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Mastery plan' }))
    expect(await screen.findByText('Reset to automatic practice plan.')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await db.songProgress.get(twinkle.id)
      expect(saved?.parentFocus).toBeUndefined()
      expect(saved?.masteryPlan).toBeDefined()
    })
  })

  it('renders save errors with role="alert" and is-error class', async () => {
    vi.spyOn(songProgressStore, 'saveSongProgress').mockRejectedValueOnce(new Error('disk full'))

    renderDashboard('/parent/songs/twinkle/analysis')
    const breakdownTable = await screen.findByRole('table', { name: 'Section breakdown' })
    fireEvent.click(within(breakdownTable).getByRole('button', { name: 'Pin Part 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Mastery plan' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not save changes. Try again.')
    expect(alert).toHaveClass('analysis-status', 'is-error')
  })

  it('numbers run history rows and sparkline titles from total full-song runs when more than 12 exist', async () => {
    const fifteenRuns = Array.from({ length: 15 }, (_, idx) =>
      makeAttempt(1_700_000_000_000 + idx * 60_000, {
        durationMs: 12_000 + idx * 100,
      }),
    )
    await db.songAttempts.bulkAdd(fifteenRuns)

    renderDashboard('/parent/songs/twinkle/analysis')
    const historyTable = await screen.findByRole('table', { name: 'Full-song run history' })
    const rows = within(historyTable).getAllByRole('row')
    expect(rows).toHaveLength(13) // 1 header + 12 newest runs
    expect(within(rows[1]).getByRole('cell', { name: '#15' })).toBeInTheDocument()
    expect(within(rows[12]).getByRole('cell', { name: '#4' })).toBeInTheDocument()

    const sparkline = screen.getByRole('img', { name: 'Full-song accuracy over time' })
    const titles = Array.from(sparkline.querySelectorAll('title')).map((el) => el.textContent ?? '')
    expect(titles[0]).toMatch(/^Run 4:/)
    expect(titles.at(-1)).toMatch(/^Run 15:/)
  })

  it('links to song analysis from OverviewPage and SongsPage', async () => {
    await db.songAttempts.add(makeAttempt(1_700_000_000_000))

    renderDashboard('/parent')
    const songLink = await screen.findByRole('link', { name: 'Twinkle, Twinkle, Little Star' })
    expect(songLink).toHaveAttribute('href', '/parent/songs/twinkle/analysis')

    cleanup()
    renderDashboard('/parent/songs')
    const analyzeLinks = await screen.findAllByRole('link', { name: 'Analyze' })
    expect(analyzeLinks.some((el) => el.getAttribute('href') === '/parent/songs/twinkle/analysis')).toBe(
      true,
    )
  })
})
