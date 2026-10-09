import type { DetectedNote } from '../../audio/types'
import { noteName, spell, type Midi } from '../../music/pitch'
import { midisForSkills, type SkillId } from '../../music/skills'
import { FINGER_SPOTS, placementMidi, type Placement, type ViolinString } from '../../music/violin'
import { tuningHint } from '../../music/feedback'

/** How long an in-tune note has to ring before it counts, so a passing slide doesn't. */
export const HOLD_SECONDS = 0.4

const ORDINAL = ['', '1st', '2nd', '3rd', '4th'] as const

/** The spots on one string that use notes she has unlocked, open string first. */
export function drillSpots(string: ViolinString, unlocked: readonly SkillId[]): Placement[] {
  const known = new Set<Midi>(midisForSkills(unlocked))
  return FINGER_SPOTS.map((spot) => ({ string, spot })).filter(
    (placement) => placement.spot.id === 'open' || known.has(placementMidi(placement)),
  )
}

export function spotTitle(placement: Placement): string {
  const { spot, string } = placement
  if (spot.finger === 0) return `Open ${string} string`
  const kind = spot.id.startsWith('low') ? ' (low)' : spot.id.startsWith('high') ? ' (high)' : ''
  return `${ORDINAL[spot.finger]} finger${kind} on the ${string} string`
}

export type FingerVerdict = { kind: 'good' } | { kind: 'retry'; text: string } | { kind: 'wait' }

/**
 * Judges a note against the spot she was asked for. `finished` is true once the bow
 * lifts; before that only a held, in-tune note counts and nothing is criticized yet.
 */
export function judgeFingerNote(
  target: Placement,
  played: DetectedNote,
  tolerance: number,
  finished: boolean,
): FingerVerdict {
  const targetMidi = placementMidi(target)
  const held = played.endTime - played.startTime >= HOLD_SECONDS
  if (played.midi === targetMidi) {
    if (Math.abs(played.cents) <= tolerance) return held || finished ? { kind: 'good' } : { kind: 'wait' }
    if (!finished) return { kind: 'wait' }
    return { kind: 'retry', text: tuningHint(played.cents, tolerance) ?? 'Almost. Try once more.' }
  }
  if (!finished) return { kind: 'wait' }
  const heard = noteName(spell(played.midi))
  const gap = played.midi - targetMidi
  if (Math.abs(gap) <= 2) {
    return {
      kind: 'retry',
      text:
        gap < 0
          ? `That was ${heard}, a bit low. Move your finger up toward the bridge.`
          : `That was ${heard}, a bit high. Move your finger back toward the scroll.`,
    }
  }
  const title = spotTitle(target)
  return { kind: 'retry', text: `That was ${heard}. Try the ${title[0].toLowerCase()}${title.slice(1)}.` }
}
