import { describe, expect, it } from 'vitest'
import type { DetectedNote } from '../../audio/types'
import { midi, midiToHz } from '../../music/pitch'
import { FINGER_SPOTS, type Placement } from '../../music/violin'
import { drillSpots, judgeFingerNote, spotTitle } from './fingerDrillLogic'

const spot = (id: string) => FINGER_SPOTS.find((s) => s.id === id)!
const HIGH2_ON_A: Placement = { string: 'A', spot: spot('high2') }

function played(m: number, cents = 0, seconds = 1): DetectedNote {
  return { startTime: 0, endTime: seconds, midi: midi(m), cents, hz: midiToHz(m + cents / 100) }
}

describe('drillSpots', () => {
  it('walks the A major fingers on the A string once those skills are unlocked', () => {
    const ids = drillSpots('A', ['open-a-e', 'a-string-high2']).map((p) => p.spot.id)
    expect(ids).toEqual(['open', '1', 'high2', '3', '4'])
  })

  it('offers only the open string before any finger on it is learned', () => {
    expect(drillSpots('G', ['open-a-e']).map((p) => p.spot.id)).toEqual(['open'])
  })
})

describe('spotTitle', () => {
  it('names the finger, its shape, and the string', () => {
    expect(spotTitle(HIGH2_ON_A)).toBe('2nd finger (high) on the A string')
    expect(spotTitle({ string: 'E', spot: spot('open') })).toBe('Open E string')
  })
})

describe('judgeFingerNote', () => {
  it('passes an in-tune C sharp once it has rung long enough', () => {
    expect(judgeFingerNote(HIGH2_ON_A, played(73, 5, 0.5), 20, false)).toEqual({ kind: 'good' })
    expect(judgeFingerNote(HIGH2_ON_A, played(73, 5, 0.1), 20, false)).toEqual({ kind: 'wait' })
  })

  it('says which way to move a flat finger, but only after the bow lifts', () => {
    expect(judgeFingerNote(HIGH2_ON_A, played(73, -35), 20, false)).toEqual({ kind: 'wait' })
    const verdict = judgeFingerNote(HIGH2_ON_A, played(73, -35), 20, true)
    expect(verdict.kind === 'retry' && verdict.text).toMatch(/low.*bridge/i)
  })

  it('catches a low 2 when a high 2 was asked for', () => {
    const verdict = judgeFingerNote(HIGH2_ON_A, played(72), 20, true)
    expect(verdict.kind === 'retry' && verdict.text).toBe(
      'That was C, a bit low. Move your finger up toward the bridge.',
    )
  })

  it('names the spot again when she plays something far away', () => {
    const verdict = judgeFingerNote(HIGH2_ON_A, played(69), 20, true)
    expect(verdict.kind === 'retry' && verdict.text).toBe('That was A. Try the 2nd finger (high) on the A string.')
  })
})
