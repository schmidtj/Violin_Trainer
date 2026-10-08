import { midiOf, pitchText } from '../../music/pitch'
import { SKILL_BY_ID, type SkillId } from '../../music/skills'
import { parseMeasures, type Measure, type Song, type SongId, type SongNote } from '../../music/song'
import { primaryPlacement } from '../../music/violin'
import { BUILTIN_SONGS, skillsForMeasures } from '../../songs/library'

export const KEYS = ['A', 'D', 'G', 'C', 'F', 'Bb', 'E'] as const
export type KeyChoice = (typeof KEYS)[number]

export const TIME_SIGNATURES = [
  { label: '4/4', beats: 4, beatValue: 4 },
  { label: '3/4', beats: 3, beatValue: 4 },
  { label: '2/4', beats: 2, beatValue: 4 },
  { label: '6/8', beats: 6, beatValue: 8 },
  { label: '3/8', beats: 3, beatValue: 8 },
] as const

export const NOTE_EXAMPLE = 'A4:q A4:q E5:q E5:q | F#5:q F#5:q E5:h'

export interface SongDraft {
  title: string
  key: KeyChoice
  beats: number
  beatValue: number
  tempo: string
  pickup: string
  notes: string
}

export const EMPTY_DRAFT: SongDraft = {
  title: '',
  key: 'A',
  beats: 4,
  beatValue: 4,
  tempo: '72',
  pickup: '',
  notes: '',
}

export interface DraftContext {
  existingIds: readonly string[]
  editing: { id: SongId; order: number } | null
  nextOrder: number
}

export interface DraftView {
  notesError: string | null
  titleError: string | null
  tempoError: string | null
  pickupError: string | null
  warnings: string[]
  preview: Song | null
  saved: Song | null
}

export function isKeyChoice(value: string): value is KeyChoice {
  return (KEYS as readonly string[]).includes(value)
}

export function slugifyTitle(title: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base || 'song'
}

export function songIdForTitle(title: string, taken: readonly string[]): string {
  const base = slugifyTitle(title)
  if (!taken.includes(base)) return base
  let n = 2
  while (taken.includes(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

export function nextSongOrder(userSongs: readonly { order: number }[]): number {
  const highest = userSongs.reduce((max, song) => Math.max(max, song.order), BUILTIN_SONGS.length - 1)
  return highest + 1
}

function noteToken(note: SongNote): string {
  const pitch = note.pitch ? pitchText(note.pitch) : 'r'
  return `${pitch}:${note.duration}${note.dotted ? '.' : ''}`
}

export function formatMeasures(measures: readonly Measure[]): string {
  return measures.map((measure) => measure.map(noteToken).join(' ')).join(' | ')
}

export function draftFromSong(song: Song): SongDraft {
  const signature = TIME_SIGNATURES.find(
    (item) => item.beats === song.timeSignature[0] && item.beatValue === song.timeSignature[1],
  )
  return {
    title: song.title,
    key: isKeyChoice(song.key) ? song.key : 'A',
    beats: signature?.beats ?? song.timeSignature[0],
    beatValue: signature?.beatValue ?? song.timeSignature[1],
    tempo: String(song.tempoBpm),
    pickup: song.pickupBeats ? String(song.pickupBeats) : '',
    notes: formatMeasures(song.measures),
  }
}

function warningsFor(measures: readonly Measure[]): string[] {
  const warnings: string[] = []
  for (const measure of measures) {
    for (const note of measure) {
      if (!note.pitch) continue
      if (!primaryPlacement(midiOf(note.pitch))) warnings.push(`${pitchText(note.pitch)} is outside first position.`)
    }
  }
  return [...new Set(warnings)]
}

function makeSong(
  id: string,
  title: string,
  order: number,
  draft: SongDraft,
  measures: Measure[],
  tempo: number,
  pickup: number | undefined,
): Song {
  const song: Song = {
    id: id as SongId,
    title,
    source: 'user',
    key: draft.key,
    timeSignature: [draft.beats, draft.beatValue],
    tempoBpm: tempo,
    measures,
    skills: skillsForMeasures(measures),
    order,
  }
  if (pickup !== undefined && pickup > 0) song.pickupBeats = pickup
  return song
}

export function viewDraft(draft: SongDraft, context: DraftContext): DraftView {
  const title = draft.title.trim()
  const titleError = title ? null : 'Give the song a title.'
  const tempo = Number(draft.tempo)
  const tempoError =
    Number.isFinite(tempo) && tempo >= 40 && tempo <= 200 ? null : 'Tempo needs to be between 40 and 200.'
  let pickup: number | undefined
  let pickupError: string | null = null
  if (draft.pickup.trim() !== '') {
    const value = Number(draft.pickup)
    if (!Number.isFinite(value) || value < 0) pickupError = 'Pickup beats need to be zero or more.'
    else if (value > 0) pickup = value
  }

  let measures: Measure[]
  try {
    measures = parseMeasures(draft.notes)
  } catch (error) {
    const notesError = error instanceof Error ? error.message : 'Could not read the notes.'
    return { notesError, titleError, tempoError, pickupError, warnings: [], preview: null, saved: null }
  }
  if (measures.length === 0 || measures.every((measure) => measure.every((note) => note.pitch === null))) {
    return {
      notesError: 'Write at least one note.',
      titleError,
      tempoError,
      pickupError,
      warnings: [],
      preview: null,
      saved: null,
    }
  }

  const warnings = warningsFor(measures)
  const previewTempo = tempoError ? 72 : tempo
  const preview = makeSong('preview', title || 'Preview', 0, draft, measures, previewTempo, pickup)
  const saved =
    titleError || tempoError || pickupError
      ? null
      : makeSong(
          context.editing ? context.editing.id : songIdForTitle(title, context.existingIds),
          title,
          context.editing ? context.editing.order : context.nextOrder,
          draft,
          measures,
          tempo,
          pickup,
        )
  return { notesError: null, titleError, tempoError, pickupError, warnings, preview, saved }
}

export function skillTitles(skills: readonly SkillId[]): string[] {
  return skills.map((id) => SKILL_BY_ID[id].title)
}
