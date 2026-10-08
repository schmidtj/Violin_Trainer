import { PitchDetector } from 'pitchy'
import type { MicSettings, PitchFrame } from './types'

/** Violin first position spans G3 (196 Hz) to B5 (988 Hz). The margin admits a flat G string and a sharp top note. */
const MIN_HZ = 180
const MAX_HZ = 1400

export type PitchAnalyzer = (samples: Float32Array, time: number, settings: MicSettings) => PitchFrame

export function createPitchAnalyzer(sampleRate: number, windowSize = 2048): PitchAnalyzer {
  const detector = PitchDetector.forFloat32Array(windowSize)
  return (samples, time, settings) => {
    const rms = rootMeanSquare(samples)
    const [hz, clarity] = detector.findPitch(samples, sampleRate)
    const pitched =
      rms >= settings.noiseGate && clarity >= settings.minClarity && hz >= MIN_HZ && hz <= MAX_HZ
    return { time, hz: pitched ? hz : null, clarity, rms }
  }
}

function rootMeanSquare(samples: Float32Array): number {
  let sum = 0
  for (const s of samples) sum += s * s
  return Math.sqrt(sum / samples.length)
}
