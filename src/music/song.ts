import { midiOf, parsePitch, type Midi, type SpelledPitch } from './pitch'
import type { SkillId } from './skills'
import type { SpotId, ViolinString } from './violin'

export type DurationValue = 'w' | 'h' | 'q' | '8' | '16'

export const DURATION_BEATS: Record<DurationValue, number> = {
  w: 4,
  h: 2,
  q: 1,
  '8': 0.5,
  '16': 0.25,
}

/** A key signature in VexFlow notation, e.g. `A`, `D`, `G`, `C`, `F`, `Bb`, `Am`. */
export type KeySignature = string

export interface SongNote {
  /** `null` is a rest. */
  pitch: SpelledPitch | null
  duration: DurationValue
  dotted?: boolean
  /** Fingering hint shown above the note. Defaults to the primary placement. */
  fingering?: { string: ViolinString; spot: SpotId }
}

export type Measure = SongNote[]

export type SongId = string & { readonly __brand: 'SongId' }

export interface Song {
  id: SongId
  title: string
  composer?: string
  source: 'builtin' | 'user'
  key: KeySignature
  timeSignature: readonly [beats: number, beatValue: number]
  tempoBpm: number
  /** Quarter-note beats in the opening partial measure; the last measure is short by the same amount. */
  pickupBeats?: number
  measures: Measure[]
  /** Skills the song needs. A song unlocks once every skill is unlocked. */
  skills: SkillId[]
  /** Rough ordering inside the library. Lower comes first. */
  order: number
}

/** A sounding note flattened out of the score, which is what a player and listener step through. */
export interface PlayableNote {
  index: number
  measureIndex: number
  noteIndex: number
  pitch: SpelledPitch
  midi: Midi
  beats: number
  startBeat: number
}

export function noteBeats(n: SongNote): number {
  return DURATION_BEATS[n.duration] * (n.dotted ? 1.5 : 1)
}

export function playableNotes(song: Song): PlayableNote[] {
  const out: PlayableNote[] = []
  let beat = 0
  song.measures.forEach((measure, measureIndex) => {
    measure.forEach((note, noteIndex) => {
      const beats = noteBeats(note)
      if (note.pitch) {
        out.push({
          index: out.length,
          measureIndex,
          noteIndex,
          pitch: note.pitch,
          midi: midiOf(note.pitch),
          beats,
          startBeat: beat,
        })
      }
      beat += beats
    })
  })
  return out
}

/**
 * Compact authoring syntax for songs: space-separated tokens, `|` between
 * measures. A token is `<pitch>:<duration>[.]`, with `r` as the pitch for a rest.
 * Example: `A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h`.
 */
export function parseMeasures(text: string): Measure[] {
  return text
    .split('|')
    .map((m) => m.trim())
    .filter(Boolean)
    .map((m) =>
      m.split(/\s+/).map((token): SongNote => {
        const [pitchText, durText] = token.split(':')
        if (!durText) throw new Error(`Missing duration in token: ${token}`)
        const dotted = durText.endsWith('.')
        const duration = (dotted ? durText.slice(0, -1) : durText) as DurationValue
        if (!(duration in DURATION_BEATS)) throw new Error(`Invalid duration in token: ${token}`)
        return { pitch: pitchText === 'r' ? null : parsePitch(pitchText), duration, dotted }
      }),
    )
}
