import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { BUILTIN_SONGS } from '../../songs/library'
import { db } from '../../store/db'
import { updateProfile } from '../../store/profile'
import DashboardPage from './DashboardPage'
import { clearParentSession, markParentSession } from './pinFlow'
import { resetAppDb } from './resetAppDb'

function renderEditor() {
  return render(
    <MemoryRouter initialEntries={['/parent/songs/new']}>
      <Routes>
        <Route path="/parent/*" element={<DashboardPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  clearParentSession()
  await resetAppDb()
  await updateProfile({ parentPin: '1234', name: 'Mina' })
  markParentSession()
})

afterEach(() => {
  cleanup()
  clearParentSession()
})

describe('song editor', () => {
  it('shows a parse error and does not save', async () => {
    renderEditor()
    expect(await screen.findByRole('heading', { name: 'New song' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My Song' } })
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'nope' } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Missing duration in token: nope')
    fireEvent.click(screen.getByRole('button', { name: 'Save song' }))
    expect(await db.userSongs.count()).toBe(0)
  })

  it('saves a user song with skills taken from the notes', async () => {
    renderEditor()
    expect(await screen.findByRole('heading', { name: 'New song' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My Song' } })
    fireEvent.change(screen.getByLabelText('Notes'), {
      target: { value: 'A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h' },
    })
    expect(await screen.findByRole('group', { name: 'Song staff' })).toBeInTheDocument()
    expect(screen.getByText(/Open A and E/)).toBeInTheDocument()
    expect(screen.getByText(/E string fingers/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save song' }))
    await waitFor(async () => {
      expect(await db.userSongs.count()).toBe(1)
    })
    const saved = (await db.userSongs.toArray())[0]
    expect(saved).toMatchObject({
      id: 'my-song',
      title: 'My Song',
      source: 'user',
      key: 'A',
      timeSignature: [4, 4],
      tempoBpm: 72,
      skills: ['open-a-e', 'e-string-high2'],
      order: BUILTIN_SONGS.length,
    })
    expect(saved.pickupBeats).toBeUndefined()
    expect(saved.measures[0][0].pitch).toEqual({ step: 'A', alter: 0, octave: 4 })
    expect(await screen.findByRole('heading', { name: 'Songs' })).toBeInTheDocument()
    expect(screen.getByText('My Song')).toBeInTheDocument()
  })
})
