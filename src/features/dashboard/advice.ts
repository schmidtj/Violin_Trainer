import { midiOf, noteName, parsePitch, spell, type Midi } from '../../music/pitch'
import { SKILLS } from '../../music/skills'
import { FINGER_SPOTS, primaryPlacement, type SpotId, type ViolinString } from '../../music/violin'
import type { IntonationSpot, MissedNote } from '../../store/stats'

const FINGER_NAME = ['Open string', '1st finger', '2nd finger', '3rd finger', '4th finger'] as const

const TAUGHT_MIDI = new Map<number, string>(
  SKILLS.flatMap((skill) => skill.notes.map((spelled) => [midiOf(parsePitch(spelled)), spelled] as const)),
)

export interface MissedLabel {
  name: string
  where: string
  placement: { string: ViolinString; spot: SpotId } | null
}

export function noteLabel(tone: Midi): string {
  const taught = TAUGHT_MIDI.get(tone)
  if (taught) return noteName(parsePitch(taught))
  return noteName(spell(tone))
}

export function missedNoteLabel(note: MissedNote): MissedLabel {
  const place = primaryPlacement(note.midi)
  if (!place) {
    return { name: noteLabel(note.midi), where: 'outside first position', placement: null }
  }
  const where =
    place.spot.id === 'open'
      ? `open ${place.string} string`
      : `${place.spot.label} on the ${place.string} string`
  return {
    name: noteLabel(note.midi),
    where,
    placement: { string: place.string, spot: place.spot.id },
  }
}

export function intonationSentence(spot: IntonationSpot): string {
  const finger = FINGER_SPOTS.find((item) => item.id === spot.spot)
  const who = FINGER_NAME[finger?.finger ?? 0]
  const subject = `${who} on the ${spot.string} string`
  const cents = Math.round(Math.abs(spot.avgCents))
  // Under 8 cents is the same band the homework list ignores, so the chart doesn't call a 2-cent drift "sharp".
  if (cents < 8) return `${subject} is in tune.`
  const direction = spot.avgCents > 0 ? 'sharp' : 'flat'
  const side = spot.avgCents > 0 ? 'high' : 'low'
  const spotName = (finger?.label ?? spot.spot).toLowerCase()
  return `${subject} tends to be ${cents} cents ${direction}: ${spotName} too ${side}`
}

export interface NextWorkInput {
  intonation: readonly IntonationSpot[]
  missed: readonly MissedNote[]
  trouble: readonly { songTitle: string; measure: number }[]
  slipping: readonly { title: string }[]
  nextSkillTitle: string | null
}

function worthSaying(spot: IntonationSpot): boolean {
  return spot.count >= 3 && Math.round(Math.abs(spot.avgCents)) >= 8
}

export function whatToWorkOnNext(input: NextWorkInput): string[] {
  const lines: string[] = []
  const drift = input.intonation.find(worthSaying)
  if (drift) lines.push(`${intonationSentence(drift)}.`)
  const missed = input.missed[0]
  if (missed) {
    const label = missedNoteLabel(missed)
    const times = missed.wrong + missed.missed
    lines.push(`${label.name} (${label.where}) came up ${times} times. Practice that note on its own.`)
  }
  const trouble = input.trouble[0]
  if (trouble) {
    lines.push(`Measure ${trouble.measure + 1} of ${trouble.songTitle} is the tricky spot. Loop it slowly.`)
  }
  const slipping = input.slipping[0]
  if (slipping) lines.push(`${slipping.title} has been less accurate lately. Take it slower.`)
  if (input.nextSkillTitle) lines.push(`Next skill to unlock: ${input.nextSkillTitle}.`)
  return lines.slice(0, 3)
}
