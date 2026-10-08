import { describe, expect, it } from 'vitest'
import { nearestNote } from '../music/pitch'
import { createPitchAnalyzer } from './pitchDetector'
import { DEFAULT_MIC_SETTINGS } from './types'

const SAMPLE_RATE = 44100

function sine(hz: number, amplitude = 0.5, length = 2048): Float32Array {
  return Float32Array.from({ length }, (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE))
}

describe('createPitchAnalyzer', () => {
  const analyze = createPitchAnalyzer(SAMPLE_RATE)

  it.each([
    [196, 55],
    [440, 69],
    [659.25, 76],
  ])('hears a %f Hz sine as midi %i, in tune', (hz, expectedMidi) => {
    const frame = analyze(sine(hz), 1.5, DEFAULT_MIC_SETTINGS)
    const { midi, cents } = nearestNote(frame.hz!)
    expect(midi).toBe(expectedMidi)
    expect(Math.abs(cents)).toBeLessThan(2)
    expect(frame.time).toBe(1.5)
    expect(frame.rms).toBeCloseTo(0.35, 2)
  })

  it('reports silence as unpitched', () => {
    expect(analyze(new Float32Array(2048), 0, DEFAULT_MIC_SETTINGS)).toEqual({ time: 0, hz: null, clarity: 0, rms: 0 })
  })

  it('gates a tone quieter than the noise gate', () => {
    const frame = analyze(sine(440, 0.01), 0, DEFAULT_MIC_SETTINGS)
    expect(frame.hz).toBeNull()
    expect(analyze(sine(440, 0.01), 0, { ...DEFAULT_MIC_SETTINGS, noiseGate: 0.005 }).hz).toBeCloseTo(440, 0)
  })

  it('rejects pitches outside the violin range', () => {
    expect(analyze(sine(120), 0, DEFAULT_MIC_SETTINGS).hz).toBeNull()
    expect(analyze(sine(1600), 0, DEFAULT_MIC_SETTINGS).hz).toBeNull()
  })
})
