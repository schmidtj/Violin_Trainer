import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Fingerboard } from '../../components/Fingerboard'
import { placementMidi, type Placement } from '../../music/violin'
import type { NoteInput } from './useNoteInput'

/** Dev-only virtual violin, shown with `?sim` in the URL. Clicking a spot "plays" it. */
export function SimPanel({ input }: { input: Pick<NoteInput, 'simulate'> }) {
  const [params] = useSearchParams()
  const [cents, setCents] = useState(0)
  if (!import.meta.env.DEV || !params.has('sim')) return null

  return (
    <aside className="card" data-testid="sim-panel" style={{ marginTop: '1rem' }}>
      <strong>Simulated violin (dev)</strong>
      <label style={{ display: 'block', margin: '0.5rem 0' }}>
        Tuning {cents > 0 ? '+' : ''}
        {cents} cents
        <input type="range" min={-50} max={50} value={cents} onChange={(e) => setCents(Number(e.target.value))} />
      </label>
      <Fingerboard size="md" showNoteNames onSpotClick={(p: Placement) => input.simulate(placementMidi(p), cents)} />
    </aside>
  )
}
