import { resumeAudio } from './audioContext'
import { createPitchAnalyzer } from './pitchDetector'
import type { MicSettings, PitchFrame } from './types'

const WINDOW_SIZE = 2048
const POLL_MS = 20

export class MicPermissionError extends Error {
  override name = 'MicPermissionError'
}

export interface MicHandle {
  stop(): void
  sampleRate: number
}

export async function startMicrophone(
  onFrame: (frame: PitchFrame) => void,
  getSettings: () => MicSettings,
): Promise<MicHandle> {
  const ctx = await resumeAudio()
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
      throw new MicPermissionError('Microphone permission was denied', { cause: err })
    }
    throw err
  }

  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = WINDOW_SIZE
  source.connect(analyser)

  const analyze = createPitchAnalyzer(ctx.sampleRate, WINDOW_SIZE)
  const samples = new Float32Array(WINDOW_SIZE)
  const startedAt = ctx.currentTime
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples)
    onFrame(analyze(samples, ctx.currentTime - startedAt, getSettings()))
  }, POLL_MS)

  let stopped = false
  return {
    sampleRate: ctx.sampleRate,
    stop() {
      if (stopped) return
      stopped = true
      clearInterval(timer)
      source.disconnect()
      for (const track of stream.getTracks()) track.stop()
    },
  }
}
