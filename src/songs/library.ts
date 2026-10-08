import { midiOf, parsePitch, type Midi } from '../music/pitch'
import { SKILLS, type SkillId } from '../music/skills'
import { parseMeasures, type KeySignature, type Measure, type Song, type SongId } from '../music/song'

interface BuiltinSongSpec {
  id: string
  title: string
  composer?: string
  key: KeySignature
  timeSignature: readonly [beats: number, beatValue: number]
  tempoBpm: number
  /** Quarter-note beats in the opening partial measure; the last measure is short by the same amount. */
  pickupBeats?: number
  notes: string
}

const SKILL_BY_MIDI: ReadonlyMap<Midi, SkillId> = new Map(
  SKILLS.flatMap((s) => s.notes.map((n) => [midiOf(parsePitch(n)), s.id] as const)),
)

/** The skills that teach the notes in `measures`, in path order. Notes no skill teaches are left out. */
export function skillsForMeasures(measures: readonly Measure[]): SkillId[] {
  const needed = new Set<SkillId>()
  for (const note of measures.flat()) {
    const skill = note.pitch && SKILL_BY_MIDI.get(midiOf(note.pitch))
    if (skill) needed.add(skill)
  }
  return SKILLS.filter((s) => needed.has(s.id)).map((s) => s.id)
}

// Melodies only, in the keys and octaves of Suzuki Violin School Volume 1, without its bowings or fingerings.
const SPECS: readonly BuiltinSongSpec[] = [
  {
    id: 'open-strings',
    title: 'Open String Warm-up',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 60,
    notes: `
      A4:q A4:q A4:q A4:q | E5:q E5:q E5:q E5:q | A4:h A4:h | E5:h E5:h |
      A4:q A4:q E5:q E5:q | A4:q A4:q E5:h | E5:q E5:q A4:q A4:q | E5:q E5:q A4:h`,
  },
  {
    id: 'twinkle',
    title: 'Twinkle, Twinkle, Little Star',
    composer: 'French folk song',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 72,
    notes: `
      A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h | D5:q D5:q C#5:q C#5:q | B4:q B4:q A4:h |
      E5:q E5:q D5:q D5:q | C#5:q C#5:q B4:h | E5:q E5:q D5:q D5:q | C#5:q C#5:q B4:h |
      A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h | D5:q D5:q C#5:q C#5:q | B4:q B4:q A4:h`,
  },
  {
    id: 'lightly-row',
    title: 'Lightly Row',
    composer: 'German folk song',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 72,
    notes: `
      E5:q C#5:q C#5:h | D5:q B4:q B4:h | A4:q B4:q C#5:q D5:q | E5:q E5:q E5:h |
      E5:q C#5:q C#5:q C#5:q | D5:q B4:q B4:q B4:q | A4:q C#5:q E5:q E5:q | C#5:q C#5:q C#5:h |
      B4:q B4:q B4:q B4:q | B4:q C#5:q D5:h | C#5:q C#5:q C#5:q C#5:q | C#5:q D5:q E5:h |
      E5:q C#5:q C#5:q C#5:q | D5:q B4:q B4:q B4:q | A4:q C#5:q E5:q E5:q | C#5:q C#5:q C#5:h`,
  },
  {
    id: 'song-of-the-wind',
    title: 'Song of the Wind',
    composer: 'German folk song',
    key: 'A',
    timeSignature: [2, 4],
    tempoBpm: 66,
    notes: `
      A4:8 B4:8 C#5:8 D5:8 | E5:8 E5:8 E5:8 E5:8 | F#5:8 D5:8 A5:8 F#5:8 | E5:q r:q |
      F#5:8 D5:8 A5:8 F#5:8 | E5:q r:q | E5:8 D5:8 D5:8 D5:8 | D5:8 C#5:8 C#5:8 C#5:8 |
      C#5:8 B4:8 B4:8 B4:8 | A4:8 C#5:8 E5:q | E5:8 D5:8 D5:8 D5:8 | D5:8 C#5:8 C#5:8 C#5:8 |
      C#5:8 B4:8 B4:8 B4:8 | A4:q r:q`,
  },
  {
    id: 'go-tell-aunt-rhody',
    title: 'Go Tell Aunt Rhody',
    composer: 'Folk song',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 66,
    notes: `
      C#5:q C#5:8 B4:8 A4:q A4:q | B4:q B4:q C#5:8 B4:8 A4:q | E5:q E5:8 D5:8 C#5:q C#5:q | B4:8 A4:8 B4:8 C#5:8 A4:h |
      C#5:q C#5:8 D5:8 E5:q E5:q | F#5:q F#5:q E5:8 D5:8 C#5:q | C#5:q C#5:8 D5:8 E5:q E5:q | F#5:q F#5:q E5:h |
      C#5:q C#5:8 B4:8 A4:q A4:q | B4:q B4:q C#5:8 B4:8 A4:q | E5:q E5:8 D5:8 C#5:q C#5:q | B4:8 A4:8 B4:8 C#5:8 A4:h`,
  },
  {
    id: 'o-come-little-children',
    title: 'O Come, Little Children',
    composer: 'J. A. P. Schulz',
    key: 'A',
    timeSignature: [2, 4],
    tempoBpm: 60,
    pickupBeats: 0.5,
    notes: `
      E5:8 |
      E5:q C#5:8 E5:8 | E5:q C#5:8 E5:8 | D5:q B4:8 B4:8 | C#5:q r:8 E5:8 |
      E5:q C#5:8 E5:8 | E5:q C#5:8 E5:8 | D5:q B4:8 B4:8 | C#5:q r:8 C#5:8 |
      B4:q B4:8 B4:8 | D5:q D5:8 D5:8 | C#5:q C#5:8 C#5:8 | F#5:q r:8 F#5:8 |
      E5:q E5:8 E5:8 | A5:q E5:8 C#5:8 | D5:q B4:8 B4:8 | A4:q.`,
  },
  {
    id: 'may-song',
    title: 'May Song',
    composer: 'German folk song',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 66,
    notes: `
      A4:q. C#5:8 E5:q A5:q | F#5:q A5:8 F#5:8 E5:h | D5:q. E5:8 C#5:q A4:q | B4:h A4:h |
      E5:q E5:q D5:q D5:q | C#5:q E5:8 C#5:8 B4:h | E5:q E5:q D5:q D5:q | C#5:q E5:8 C#5:8 B4:h |
      A4:q. C#5:8 E5:q A5:q | F#5:q A5:8 F#5:8 E5:h | D5:q. E5:8 C#5:q A4:q | B4:h A4:h`,
  },
  {
    id: 'long-long-ago',
    title: 'Long, Long Ago',
    composer: 'T. H. Bayly',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 66,
    notes: `
      A4:q A4:8 B4:8 C#5:q C#5:8 D5:8 | E5:q F#5:8 E5:8 C#5:h | E5:q D5:8 C#5:8 B4:h | D5:q C#5:8 B4:8 A4:h |
      A4:q A4:8 B4:8 C#5:q C#5:8 D5:8 | E5:q F#5:8 E5:8 C#5:h | E5:q D5:8 C#5:8 B4:q C#5:8 B4:8 | A4:h r:h |
      E5:q D5:8 C#5:8 B4:q E4:8 E4:8 | D5:q C#5:8 B4:8 A4:h | E5:q D5:8 C#5:8 B4:q E4:8 E4:8 | D5:q C#5:8 B4:8 A4:h |
      A4:q A4:8 B4:8 C#5:q C#5:8 D5:8 | E5:q F#5:8 E5:8 C#5:h | E5:q D5:8 C#5:8 B4:q C#5:8 B4:8 | A4:h r:h`,
  },
  {
    // The second half needs B5 (4th finger on E), which no skill teaches yet.
    id: 'minuet-1',
    title: 'Minuet 1 (first half)',
    composer: 'J. S. Bach',
    key: 'G',
    timeSignature: [3, 4],
    tempoBpm: 72,
    notes: `
      D5:q D5:q D5:q | B4:q A4:8 B4:8 G4:q | A4:q D5:q C5:q | B4:h A4:q |
      D5:q C5:8 B4:8 A4:8 G4:8 | E5:q C5:8 B4:8 A4:8 G4:8 | F#4:q E4:8 D4:8 F#4:q | G4:h.`,
  },
  {
    // Bars 15-16 need a triplet, and the second half needs D sharp; neither is modeled yet.
    id: 'minuet-2',
    title: 'Minuet 2 (opening)',
    composer: 'Notebook for Anna Magdalena Bach',
    key: 'G',
    timeSignature: [3, 4],
    tempoBpm: 72,
    notes: `
      G4:8 B4:8 D5:8 G5:8 A4:8 F#5:8 | G5:q G4:q G4:q | G4:8 B4:8 D5:8 G5:8 A4:8 F#5:8 | G5:q G4:q G4:q |
      E5:q E5:q E5:8 G5:8 | D5:q D5:q D5:8 G5:8 | C5:q D5:8 C5:8 B4:8 C5:8 | A4:h.`,
  },
  {
    id: 'happy-farmer',
    title: 'The Happy Farmer',
    composer: 'R. Schumann',
    key: 'G',
    timeSignature: [4, 4],
    tempoBpm: 66,
    pickupBeats: 0.5,
    notes: `
      D4:8 |
      G4:q. B4:8 D5:q. G4:8 | C5:8 E5:8 G5:8 E5:8 D5:q. B4:8 | C5:8 A4:8 D4:8 C5:8 B4:8 G4:8 D4:8 B4:8 | F#4:q E4:q D4:q r:8 D4:8 |
      G4:q. B4:8 D5:q. G4:8 | C5:8 E5:8 G5:8 E5:8 D5:q. B4:8 | C5:8 A4:8 D4:8 C5:8 B4:8 G4:8 D4:8 B4:8 | F#4:q E4:q D4:q r:8 D4:8 |
      C5:q. B4:8 A4:q. D4:8 | C5:8 B4:8 A4:8 G4:8 A4:q. D4:8 | G4:q. B4:8 D5:q. G4:8 | C5:8 E5:8 G5:8 E5:8 D5:q. B4:8 |
      C5:8 A4:8 D4:8 C5:8 B4:8 G4:8 D4:8 B4:8 | A4:q F#4:q G4:q r:8 D4:8 | C5:q. B4:8 A4:q. D4:8 | C5:8 B4:8 A4:8 G4:8 A4:q. D4:8 |
      G4:q. B4:8 D5:q. G4:8 | C5:8 E5:8 G5:8 E5:8 D5:q. B4:8 | C5:8 A4:8 D4:8 C5:8 B4:8 G4:8 D4:8 B4:8 | A4:q F#4:q G4:q r:8`,
  },
]

function buildSong(spec: BuiltinSongSpec, order: number): Song {
  const measures = parseMeasures(spec.notes)
  return {
    id: spec.id as SongId,
    title: spec.title,
    composer: spec.composer,
    source: 'builtin',
    key: spec.key,
    timeSignature: spec.timeSignature,
    tempoBpm: spec.tempoBpm,
    pickupBeats: spec.pickupBeats,
    measures,
    skills: skillsForMeasures(measures),
    order,
  }
}

export const BUILTIN_SONGS: Song[] = SPECS.map(buildSong)

export function songById(id: SongId, userSongs: readonly Song[] = []): Song | undefined {
  return BUILTIN_SONGS.find((s) => s.id === id) ?? userSongs.find((s) => s.id === id)
}
