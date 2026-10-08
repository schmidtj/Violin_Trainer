import { midiToHz } from '../music/pitch'
import { resumeAudio } from './audioContext'

const PEAK_GAIN = 0.18
const ATTACK_SECONDS = 0.04
const RELEASE_SECONDS = 0.08
/** Silence before each next note so repeated pitches (Twinkle's A A E E) are heard as separate notes. */
const GAP_SECONDS = 0.06
/** Takes the buzz off the sawtooth so it sounds closer to a bowed string than a synth. */
const LOWPASS_HZ = 2200
const VIBRATO_HZ = 5.5
const VIBRATO_DEPTH = 0.004
/** Vibrato fades in after the attack, the way a player adds it to a held note. */
const VIBRATO_DELAY_SECONDS = 0.25
/** Lets the audio thread start on time even when the main thread is busy rendering. */
const START_DELAY_SECONDS = 0.05

export interface MelodyNote {
  midi: number
  beats: number
  /** Where the note sits in the melody. Omit to play notes back to back. Pass it to keep rests. */
  startBeat?: number
}

export interface Playback {
  stop(): void
}

export function playMelody(
  notes: readonly MelodyNote[],
  bpm: number,
  opts: { onNote?: (index: number) => void; onEnd?: () => void } = {},
): Playback {
  const secondsPerBeat = 60 / bpm
  const timers: ReturnType<typeof setTimeout>[] = []
  const voices: Voice[] = []
  let stopped = false

  void resumeAudio().then((ctx) => {
    if (stopped) return
    const t0 = ctx.currentTime + START_DELAY_SECONDS
    let beat = 0
    notes.forEach((note, index) => {
      beat = note.startBeat ?? beat
      const start = t0 + beat * secondsPerBeat
      const duration = Math.max(0.05, note.beats * secondsPerBeat - GAP_SECONDS)
      voices.push(scheduleVoice(ctx, note.midi, start, duration))
      timers.push(setTimeout(() => opts.onNote?.(index), (start - ctx.currentTime) * 1000))
      beat += note.beats
    })
    const end = t0 + beat * secondsPerBeat
    timers.push(setTimeout(() => opts.onEnd?.(), (end - ctx.currentTime) * 1000))
  })

  return {
    stop() {
      stopped = true
      timers.forEach(clearTimeout)
      voices.forEach((v) => v.cancel())
    },
  }
}

export function playTone(midi: number, seconds = 1): void {
  void resumeAudio().then((ctx) => scheduleVoice(ctx, midi, ctx.currentTime + START_DELAY_SECONDS, seconds))
}

interface Voice {
  cancel(): void
}

function scheduleVoice(ctx: AudioContext, midi: number, start: number, duration: number): Voice {
  const hz = midiToHz(midi)
  const end = start + duration

  const osc = new OscillatorNode(ctx, { type: 'sawtooth', frequency: hz })
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: LOWPASS_HZ, Q: 0.7 })
  const envelope = new GainNode(ctx, { gain: 0 })
  const lfo = new OscillatorNode(ctx, { frequency: VIBRATO_HZ })
  const vibrato = new GainNode(ctx, { gain: 0 })

  lfo.connect(vibrato).connect(osc.frequency)
  osc.connect(filter).connect(envelope).connect(ctx.destination)

  const releaseAt = Math.max(start + ATTACK_SECONDS, end - RELEASE_SECONDS)
  envelope.gain.setValueAtTime(0, start)
  envelope.gain.linearRampToValueAtTime(PEAK_GAIN, start + ATTACK_SECONDS)
  envelope.gain.setValueAtTime(PEAK_GAIN, releaseAt)
  envelope.gain.linearRampToValueAtTime(0, end)
  vibrato.gain.setValueAtTime(0, start + VIBRATO_DELAY_SECONDS)
  vibrato.gain.linearRampToValueAtTime(hz * VIBRATO_DEPTH, start + VIBRATO_DELAY_SECONDS + 0.2)

  osc.start(start)
  lfo.start(start)
  osc.stop(end)
  lfo.stop(end)
  osc.onended = () => envelope.disconnect()

  return {
    cancel() {
      const now = ctx.currentTime
      if (now >= end) return
      envelope.gain.cancelScheduledValues(now)
      envelope.gain.setTargetAtTime(0, now, 0.015)
      osc.stop(now + 0.1)
      lfo.stop(now + 0.1)
    },
  }
}
