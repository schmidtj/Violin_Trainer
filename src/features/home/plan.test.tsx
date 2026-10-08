import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { midi } from '../../music/pitch'
import type { SkillId } from '../../music/skills'
import type { SongId } from '../../music/song'
import { BUILTIN_SONGS } from '../../songs/library'
import { resetAppDb } from '../dashboard/resetAppDb'
import { db, type CardMode, type NoteCard } from '../../store/db'
import { updateProfile } from '../../store/profile'
import HomePage from './HomePage'
import { buildHomePlan, type HomePlanInput } from './plan'

const unlocked: SkillId[] = ['open-a-e', 'a-string-high2', 'e-string-high2']

function input(overrides: Partial<HomePlanInput> = {}): HomePlanInput {
  return {
    name: 'Mina',
    streak: 3,
    unlocked,
    songs: BUILTIN_SONGS,
    assignedIds: ['lightly-row'],
    stats: {
      'open-strings': { attempts: 1, best: 0.4, recent: 0.4, trend: 'none' },
      twinkle: { attempts: 2, best: 0.5, recent: 0.2, trend: 'down' },
      'lightly-row': { attempts: 5, best: 0.95, recent: 0.95, trend: 'up' },
      'song-of-the-wind': { attempts: 2, best: 0.8, recent: 0.8, trend: 'flat' },
    },
    dueByMode: { name: 1, find: 4, play: 2 },
    nextMastery: 0.4,
    ...overrides,
  }
}

describe('buildHomePlan', () => {
  it('picks the assigned song even when an earlier song is not mastered', () => {
    const plan = buildHomePlan(input())
    expect(plan.greeting).toBe('Hi Mina!')
    expect(plan.levelTitle).toBe('E string fingers')
    expect(plan.nextTitle).toBe('D string')
    expect(plan.nextProgress).toBe(0.4)
    expect(plan.tiles).toEqual([
      { to: '/explore', kicker: 'Warm up', label: 'Tune the strings' },
      { to: '/games/find', kicker: 'Note game', label: 'Find the notes' },
      { to: '/songs/lightly-row', kicker: "Today's song", label: 'Lightly Row' },
      { to: '/songs/twinkle', kicker: 'Review', label: 'Twinkle, Twinkle, Little Star' },
    ])
  })

  it('uses the next unmastered song and keeps name on a due-card tie', () => {
    const plan = buildHomePlan(
      input({
        name: '  ',
        assignedIds: [],
        dueByMode: { name: 2, find: 2, play: 0 },
        stats: {
          'open-strings': { attempts: 3, best: 0.9, recent: 0.9, trend: 'flat' },
        },
      }),
    )
    expect(plan.greeting).toBe('Hi violinist!')
    expect(plan.tiles[1]).toEqual({ to: '/games/name', kicker: 'Note game', label: 'Name the notes' })
    expect(plan.tiles[2]).toEqual({ to: '/songs/twinkle', kicker: "Today's song", label: 'Twinkle, Twinkle, Little Star' })
    expect(plan.tiles[3]).toEqual({ to: '/songs/open-strings', kicker: 'Review', label: 'Open String Warm-up' })
  })

  it('skips an assigned song the child has not unlocked', () => {
    const plan = buildHomePlan(
      input({
        unlocked: ['open-a-e'],
        assignedIds: ['happy-farmer'],
        stats: {},
        dueByMode: { name: 0, find: 0, play: 0 },
      }),
    )
    expect(plan.tiles[2].to).toBe('/songs/open-strings')
    expect(plan.tiles[2].label).toBe('Open String Warm-up')
  })
})

function card(mode: CardMode, note: number, dueAt: number): NoteCard {
  return {
    key: `${mode}:${note}`,
    mode,
    midi: midi(note),
    box: 1,
    dueAt,
    correct: 0,
    wrong: 0,
    lastSeenAt: 0,
  }
}

describe('home screen', () => {
  beforeEach(async () => {
    await resetAppDb()
    await updateProfile({
      name: 'Mina',
      assignedSongIds: ['lightly-row' as SongId],
      unlockedSkills: unlocked,
    })
    const later = Date.now() + 86_400_000
    await db.noteCards.bulkAdd([
      card('name', 69, later),
      card('name', 71, later),
      card('name', 74, later),
      card('find', 69, 0),
    ])
  })

  afterEach(() => {
    cleanup()
  })

  it('links today to the assigned song and the game with the most due cards', async () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Hi Mina!' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Lightly Row/ })).toHaveAttribute('href', '/songs/lightly-row')
    expect(screen.getByRole('link', { name: /Find the notes/ })).toHaveAttribute('href', '/games/find')
    expect(screen.getByRole('link', { name: /Tune the strings/ })).toHaveAttribute('href', '/explore')
    expect(screen.getByText(/You're on/)).toHaveTextContent("You're on E string fingers")
    expect(screen.getByText(/Next up:/)).toHaveTextContent('Next up: D string')
  })
})
