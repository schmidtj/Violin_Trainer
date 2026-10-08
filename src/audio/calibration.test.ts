import { describe, expect, it } from 'vitest'
import { suggestNoiseGate } from './calibration'

describe('suggestNoiseGate', () => {
  it('sets the gate at twice the room noise floor', () => {
    expect(suggestNoiseGate([0.004, 0.005, 0.006, 0.005, 0.004, 0.006, 0.005, 0.004, 0.005, 0.006])).toBe(0.012)
  })

  it('ignores a brief noise spike during calibration', () => {
    const room = Array.from({ length: 19 }, () => 0.005)
    expect(suggestNoiseGate([...room, 0.2])).toBe(0.01)
  })

  it('keeps a minimum gate in a silent room', () => {
    expect(suggestNoiseGate([0.0005, 0.0006, 0.0004])).toBe(0.004)
  })

  it('caps the gate in a loud room so soft playing still registers', () => {
    expect(suggestNoiseGate([0.05, 0.06, 0.04])).toBe(0.03)
  })

  it('falls back to the default gate without samples', () => {
    expect(suggestNoiseGate([])).toBe(0.01)
  })
})
