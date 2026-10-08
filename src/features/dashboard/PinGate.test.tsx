import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { db } from '../../store/db'
import { updateProfile } from '../../store/profile'
import DashboardPage from './DashboardPage'
import { clearParentSession } from './pinFlow'
import { resetAppDb } from './resetAppDb'

function renderGate() {
  return render(
    <MemoryRouter initialEntries={['/parent']}>
      <Routes>
        <Route path="/parent/*" element={<DashboardPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

async function press(digits: string) {
  for (const digit of digits) {
    fireEvent.click(screen.getByRole('button', { name: digit }))
  }
}

beforeEach(async () => {
  clearParentSession()
  await resetAppDb()
})

afterEach(() => {
  cleanup()
  clearParentSession()
})

describe('PIN gate', () => {
  it('asks for a new PIN, then asks again on the next visit', async () => {
    renderGate()
    expect(await screen.findByRole('heading', { name: 'Choose a PIN' })).toBeInTheDocument()
    await press('1234')
    expect(await screen.findByRole('heading', { name: 'Type the PIN again' })).toBeInTheDocument()
    await press('1234')
    expect(await screen.findByRole('heading', { name: 'How practice is going' })).toBeInTheDocument()

    cleanup()
    clearParentSession()
    renderGate()
    expect(await screen.findByRole('heading', { name: 'Parent PIN' })).toBeInTheDocument()
    await press('0000')
    expect(await screen.findByRole('alert')).toHaveTextContent("That PIN doesn't match.")
    expect(screen.getByRole('heading', { name: 'Parent PIN' })).toBeInTheDocument()
    await press('1234')
    expect(await screen.findByRole('heading', { name: 'How practice is going' })).toBeInTheDocument()
  })

  it('starts over when the confirmation does not match', async () => {
    renderGate()
    expect(await screen.findByRole('heading', { name: 'Choose a PIN' })).toBeInTheDocument()
    await press('1234')
    expect(await screen.findByRole('heading', { name: 'Type the PIN again' })).toBeInTheDocument()
    await press('4321')
    expect(await screen.findByRole('alert')).toHaveTextContent("Those PINs don't match. Try again.")
    expect(screen.getByRole('heading', { name: 'Choose a PIN' })).toBeInTheDocument()
    expect((await db.profile.get('me'))?.parentPin).toBe('')
  })

  it('clears the PIN after the grown-up question', async () => {
    await updateProfile({ parentPin: '9999' })
    renderGate()
    fireEvent.click(await screen.findByRole('button', { name: 'Forgot PIN' }))
    fireEvent.change(await screen.findByLabelText('What is 12 × 13?'), { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reset PIN' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("That isn't the answer.")
    fireEvent.change(screen.getByLabelText('What is 12 × 13?'), { target: { value: '156' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reset PIN' }))
    expect(await screen.findByRole('heading', { name: 'Choose a PIN' })).toBeInTheDocument()
    await waitFor(async () => {
      expect((await db.profile.get('me'))?.parentPin).toBe('')
    })
  })
})
