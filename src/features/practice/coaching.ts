import type { FingerMark } from '../../components/Fingerboard'
import { tuningHint, wrongNoteHint, type TuningTendency } from '../../music/feedback'
import { noteName } from '../../music/pitch'
import type { FollowerState } from '../../music/scoreFollower'
import type { PlayableNote, Song } from '../../music/song'
import { FINGER_SPOTS, primaryPlacement, type Placement, type SpotId } from '../../music/violin'
/** Where the score says to play the note: its fingering hint, else the Book 1 default. */
export function targetPlacement(song: Song, note: PlayableNote): Placement | undefined {
  const hint = song.measures[note.measureIndex]?.[note.noteIndex]?.fingering
  const spot = hint && FINGER_SPOTS.find((s) => s.id === hint.spot)
  if (hint && spot) return { string: hint.string, spot }
  return primaryPlacement(note.midi)
}

export interface Coaching {
  marks: FingerMark[]
  bubble: { tone: 'oops' | 'tune'; text: string } | null
}

/** What the fingerboard and speech bubble show, from the follower's latest judgement. */
export function coach(song: Song, follower: FollowerState): Coaching {
  const target = follower.notes[follower.position]
  const targetSpot = target && targetPlacement(song, target)
  const marks: FingerMark[] = targetSpot
    ? [{ string: targetSpot.string, spot: targetSpot.spot.id, tone: 'target' }]
    : []

  if (follower.lastJudged === null) return { marks, bubble: null }
  const last = follower.results[follower.lastJudged]
  if (last.verdict === 'wrong-note' && last.played !== null) {
    const hint = wrongNoteHint(last.expected, last.played)
    const oops = hint.playedPlacement
    if (oops) marks.push({ string: oops.string, spot: oops.spot.id, tone: 'oops' })
    return { marks, bubble: { tone: 'oops', text: hint.text } }
  }
  if (last.verdict === 'out-of-tune' && last.cents !== null) {
    const spot = targetPlacement(song, follower.notes[follower.lastJudged])
    const text =
      spot?.spot.id === 'open'
        ? `Your open ${spot.string} string sounds a little ${last.cents > 0 ? 'high' : 'low'}. Ask a grown-up to tune it.`
        : tuningHint(last.cents, follower.centsTolerance)
    if (text) return { marks, bubble: { tone: 'tune', text } }
  }
  return { marks, bubble: null }
}

const SPOT_WORDS: Record<Exclude<SpotId, 'open'>, string> = {
  low1: 'low 1st finger',
  '1': '1st finger',
  low2: 'low 2nd finger',
  high2: 'high 2nd finger',
  '3': '3rd finger',
  high3: 'high 3rd finger',
  '4': '4th finger',
}

/** Short phrase naming the note and where to put the finger. */
export function targetWords(note: PlayableNote, placement: Placement | undefined): string {
  const name = noteName(note.pitch)
  if (!placement) return `Play ${name}`
  if (placement.spot.id === 'open') return `${name} — open ${placement.string} string`
  return `${name} — ${SPOT_WORDS[placement.spot.id]} on the ${placement.string} string`
}

export function tendencyWords(t: TuningTendency): string {
  const high = t.avgCents > 0
  if (t.spot === 'open') {
    return `Your open ${t.string} string sounded a little ${high ? 'high' : 'low'}. Ask a grown-up to tune it.`
  }
  const fix = high ? 'Next time, put it a tiny bit closer to the scroll.' : 'Next time, reach it a tiny bit toward the bridge.'
  return `Your ${SPOT_WORDS[t.spot]} on the ${t.string} string was a little ${high ? 'high' : 'low'}. ${fix}`
}