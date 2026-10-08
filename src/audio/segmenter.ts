import { centsBetween, hzToMidiFloat, midi, type Midi } from '../music/pitch'
import type { DetectedNote, PitchFrame, SegmenterEvent } from './types'

/** Agreeing pitched frames needed before a note starts, so a stray frame never becomes a note. */
const STABLE_FRAMES = 3
/** Shorter blips (bow noise, a brushed string) are never reported. Also the start latency. */
const MIN_NOTE_SECONDS = 0.08
/** Consecutive frames off the note (silent or another pitch) that end it. One is an outlier. */
const END_MISSED_FRAMES = 2
/** A frame belongs to a note within this many semitones. Past 0.5 so a note played near a semitone boundary holds together. */
const MATCH_TOLERANCE = 0.7
/** A bow change shows as the level falling under this share of the recent peak... */
const DIP_RATIO = 0.45
/** ...then climbing back over this share of the level before the dip. The gap between the two keeps level jitter from splitting. */
const RECOVER_RATIO = 0.6
/** A dip that has not recovered by now is a quieter continuation, not a bow change. */
const MAX_DIP_SECONDS = 0.2
/** Per-frame decay of the peak, so a slow diminuendo moves the peak with it instead of reading as a dip. */
const PEAK_DECAY = 0.97
const UPDATE_INTERVAL_SECONDS = 0.1
/** Absorbs float error in frame times such as 5 * 0.02. */
const EPSILON = 1e-6

interface Run {
  midi: Midi
  startTime: number
  /** Folded into the run's octave. */
  hzs: number[]
  peak: number
}

interface Sounding extends Run {
  lastUpdate: number
  missed: number
  missStart: number
  dip: { time: number; from: number } | null
}

export interface Segmenter {
  push(frame: PitchFrame): SegmenterEvent[]
  reset(): void
}

export function createSegmenter(): Segmenter {
  let note: Sounding | null = null
  let candidate: Run | null = null

  function extendCandidate(frame: PitchFrame) {
    if (frame.hz === null) {
      candidate = null
      return
    }
    const folded = candidate && foldTo(frame.hz, candidate.midi)
    if (candidate && folded) {
      candidate.hzs.push(folded)
      candidate.peak = Math.max(candidate.peak, frame.rms)
    } else {
      candidate = startRun(frame.time, frame.hz, frame.rms)
    }
  }

  function push(frame: PitchFrame): SegmenterEvent[] {
    const events: SegmenterEvent[] = []

    if (note) {
      trackDip(note, frame)
      const folded = frame.hz === null ? null : foldTo(frame.hz, note.midi)
      if (folded !== null && note.dip && frame.rms >= RECOVER_RATIO * note.dip.from) {
        events.push({ type: 'note-end', note: snapshot(note, note.dip.time) })
        note = null
        candidate = startRun(frame.time, folded, frame.rms)
      } else if (folded !== null) {
        note.hzs.push(folded)
        note.missed = 0
        candidate = null
        if (frame.time - note.lastUpdate >= UPDATE_INTERVAL_SECONDS - EPSILON) {
          note.lastUpdate = frame.time
          events.push({ type: 'note-update', note: snapshot(note, frame.time) })
        }
      } else {
        if (note.missed === 0) note.missStart = frame.time
        note.missed++
        extendCandidate(frame)
        if (note.missed >= END_MISSED_FRAMES) {
          events.push({ type: 'note-end', note: snapshot(note, note.dip?.time ?? note.missStart) })
          note = null
        }
      }
    } else {
      extendCandidate(frame)
    }

    if (
      !note &&
      candidate &&
      candidate.hzs.length >= STABLE_FRAMES &&
      frame.time - candidate.startTime >= MIN_NOTE_SECONDS - EPSILON
    ) {
      note = {
        ...candidate,
        midi: midi(Math.round(hzToMidiFloat(median(candidate.hzs)))),
        lastUpdate: frame.time,
        missed: 0,
        missStart: 0,
        dip: null,
      }
      candidate = null
      events.push({ type: 'note-start', note: snapshot(note, frame.time) })
    }

    return events
  }

  return {
    push,
    reset() {
      note = null
      candidate = null
    },
  }
}

function startRun(time: number, hz: number, rms: number): Run {
  return { midi: midi(Math.round(hzToMidiFloat(hz))), startTime: time, hzs: [hz], peak: rms }
}

function trackDip(note: Sounding, frame: PitchFrame) {
  if (note.dip) {
    if (frame.time - note.dip.time > MAX_DIP_SECONDS + EPSILON) {
      note.dip = null
      note.peak = frame.rms
    }
  } else if (frame.rms < DIP_RATIO * note.peak) {
    note.dip = { time: frame.time, from: note.peak }
  }
  note.peak = Math.max(frame.rms, note.peak * PEAK_DECAY)
}

/** `hz` moved into the octave of `target` when it lands near it, which absorbs pitchy's octave errors. */
function foldTo(hz: number, target: Midi): number | null {
  for (const candidate of [hz, hz * 2, hz / 2]) {
    if (Math.abs(hzToMidiFloat(candidate) - target) <= MATCH_TOLERANCE) return candidate
  }
  return null
}

function snapshot(note: Run, endTime: number): DetectedNote {
  const hz = median(note.hzs)
  return { startTime: note.startTime, endTime, midi: note.midi, cents: centsBetween(hz, note.midi), hz }
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
