import type { Midi } from '../music/pitch'

/** One analysis window from the microphone. */
export interface PitchFrame {
  /** Seconds since listening started. */
  time: number
  /** Detected fundamental in Hz, or null when nothing pitched is sounding. */
  hz: number | null
  /** Detector confidence, 0..1. */
  clarity: number
  /** Root-mean-square level of the window, 0..1. */
  rms: number
}

/** A stable sounding note the segmenter carved out of the frame stream. */
export interface DetectedNote {
  startTime: number
  endTime: number
  midi: Midi
  /** Median offset from `midi` across the note, in cents. */
  cents: number
  hz: number
}

export type SegmenterEvent =
  | { type: 'note-start'; note: DetectedNote }
  | { type: 'note-update'; note: DetectedNote }
  | { type: 'note-end'; note: DetectedNote }

export interface MicSettings {
  /** RMS below this is treated as silence. */
  noiseGate: number
  /** Frames with clarity below this are ignored. */
  minClarity: number
}

export const DEFAULT_MIC_SETTINGS: MicSettings = { noiseGate: 0.01, minClarity: 0.9 }
