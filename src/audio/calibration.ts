import { DEFAULT_MIC_SETTINGS } from './types'

/** The 90th percentile of the room, so a cough or a chair creak during calibration does not raise the floor. */
const FLOOR_PERCENTILE = 0.9
/** Twice the floor (+6 dB) clears the room's own fluctuation. */
const GATE_MARGIN = 2
/** Below this, a dead-silent room would let electrical hiss through on some laptops. */
const MIN_GATE = 0.004
/** Above this, a soft beginner bow stroke would be gated out, so a louder room gets a noisier gate instead. */
const MAX_GATE = 0.03

export function suggestNoiseGate(rmsSamples: number[]): number {
  if (rmsSamples.length === 0) return DEFAULT_MIC_SETTINGS.noiseGate
  const sorted = rmsSamples.toSorted((a, b) => a - b)
  const floor = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * FLOOR_PERCENTILE))]
  return Math.min(MAX_GATE, Math.max(MIN_GATE, floor * GATE_MARGIN))
}
