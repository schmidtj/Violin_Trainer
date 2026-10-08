import { midiOf, parsePitch, type Midi } from './pitch'

export type SkillId =
  | 'open-a-e'
  | 'a-string-high2'
  | 'e-string-high2'
  | 'd-string-high2'
  | 'low2-a-e'
  | 'g-string-high2'
  | 'low2-d-g'
  | 'low1'

export interface Skill {
  id: SkillId
  /** Short kid-facing name. */
  title: string
  /** One-line explanation for the parent dashboard. */
  description: string
  /** Notes this skill introduces, spelled the way the staff shows them. */
  notes: string[]
  prereqs: SkillId[]
}

/** The learning path, in teaching order. Index is the level. */
export const SKILLS: readonly Skill[] = [
  {
    id: 'open-a-e',
    title: 'Open A and E',
    description: 'Open A and E strings, the first notes of Twinkle.',
    notes: ['A4', 'E5'],
    prereqs: [],
  },
  {
    id: 'a-string-high2',
    title: 'A string fingers',
    description: 'B, C sharp, D on the A string with high 2nd finger.',
    notes: ['B4', 'C#5', 'D5'],
    prereqs: ['open-a-e'],
  },
  {
    id: 'e-string-high2',
    title: 'E string fingers',
    description: 'F sharp, G sharp, A on the E string with high 2nd finger.',
    notes: ['F#5', 'G#5', 'A5'],
    prereqs: ['a-string-high2'],
  },
  {
    id: 'd-string-high2',
    title: 'D string',
    description: 'Open D plus E, F sharp, G on the D string.',
    notes: ['D4', 'E4', 'F#4', 'G4'],
    prereqs: ['e-string-high2'],
  },
  {
    id: 'low2-a-e',
    title: 'Low 2 on A and E',
    description: 'C natural on the A string and G natural on the E string.',
    notes: ['C5', 'G5'],
    prereqs: ['d-string-high2'],
  },
  {
    id: 'g-string-high2',
    title: 'G string',
    description: 'Open G plus A, B, C on the G string.',
    notes: ['G3', 'A3', 'B3', 'C4'],
    prereqs: ['low2-a-e'],
  },
  {
    id: 'low2-d-g',
    title: 'Low 2 on D and G',
    description: 'F natural on the D string and B flat on the G string.',
    notes: ['F4', 'Bb3'],
    prereqs: ['g-string-high2'],
  },
  {
    id: 'low1',
    title: 'Low 1',
    description: 'B flat on the A string and F natural on the E string.',
    notes: ['Bb4', 'F5'],
    prereqs: ['low2-d-g'],
  },
]

export const SKILL_BY_ID: Record<SkillId, Skill> = Object.fromEntries(SKILLS.map((s) => [s.id, s])) as Record<
  SkillId,
  Skill
>

/** Every note a student with these skills has been taught, as written pitches. */
export function notesForSkills(unlocked: readonly SkillId[]): string[] {
  return SKILLS.filter((s) => unlocked.includes(s.id)).flatMap((s) => s.notes)
}

export function midisForSkills(unlocked: readonly SkillId[]): Midi[] {
  return notesForSkills(unlocked).map((n) => midiOf(parsePitch(n)))
}

/** The next skill on the path whose prereqs are all unlocked, if any. */
export function nextSkill(unlocked: readonly SkillId[]): Skill | undefined {
  return SKILLS.find((s) => !unlocked.includes(s.id) && s.prereqs.every((p) => unlocked.includes(p)))
}
