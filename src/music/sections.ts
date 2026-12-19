import { noteBeats, playableNotes, type PlayableNote, type Song } from './song'

export const SECTION_REPS = 3
export const FULL_SONG_REPS = 1

const MIN_SHORT_NOTES = 3
const MAX_SHORT_NOTES = 10
const EPS = 1e-6

export interface SongSection {
  /** 0-based index within its stage. */
  index: number
  /** Inclusive playable-note index range in `playableNotes(song)`. */
  startIndex: number
  endIndex: number
  /** Inclusive measure index range spanned by this section's notes. */
  measureRange: readonly [from: number, to: number]
  /** Kid-friendly label such as "Part 1", "First half", or "Full song". */
  label: string
  /** Number of playable notes in this section. */
  noteCount: number
}

export interface SongStage {
  /** 0-based stage index (0 = shortest sections, last = full song). */
  index: number
  /** Kid-friendly stage title, e.g. "Short sections", "Longer sections", "Full song". */
  title: string
  /** Good reps required to complete each section in this stage. */
  repsRequired: number
  sections: readonly SongSection[]
}

export interface SongPlan {
  stages: readonly SongStage[]
  /** Structural fingerprint of the song's notes so edited custom songs reset stale progress cleanly. */
  structureKey: string
}

interface BoundaryContext {
  notes: readonly PlayableNote[]
  /** Beat offset inside its own measure for each playable note. */
  beatInMeasure: readonly number[]
  /** True when a rest separates note `i` from note `i + 1`. */
  restAfter: readonly boolean[]
  /** True when note `i + 1` starts a melodic motif that recurs elsewhere in the song. */
  motifStart: readonly boolean[]
  medianBeats: number
  measureBeats: number
  pickupBeats: number
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 1
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function buildContext(song: Song, notes: readonly PlayableNote[]): BoundaryContext {
  const beatInMeasure: number[] = []
  for (const measure of song.measures) {
    let beat = 0
    for (const note of measure) {
      if (note.pitch) beatInMeasure.push(beat)
      beat += noteBeats(note)
    }
  }

  const restAfter = notes.map((note, i) => {
    const next = notes[i + 1]
    if (!next) return false
    return next.startBeat - (note.startBeat + note.beats) > EPS
  })

  // Detect recurring 4-note pitch motifs so repeated phrases align cleanly at their entry note.
  const motifLen = 4
  const occurrences = new Map<string, number[]>()
  for (let i = 0; i <= notes.length - motifLen; i += 1) {
    const key = `${notes[i].midi},${notes[i + 1].midi},${notes[i + 2].midi},${notes[i + 3].midi}`
    const list = occurrences.get(key) ?? []
    list.push(i)
    occurrences.set(key, list)
  }
  const hasMatch = new Array<boolean>(notes.length).fill(false)
  for (const list of occurrences.values()) {
    if (list.length < 2) continue
    // Only count recurrences separated by at least motifLen notes so sustained repetitions don't spam every note.
    if (list[list.length - 1] - list[0] < motifLen) continue
    for (const idx of list) hasMatch[idx] = true
  }
  const motifStart = notes.map((_, i) => i > 0 && hasMatch[i] && !hasMatch[i - 1])

  const measureBeats = song.timeSignature[0] * (4 / song.timeSignature[1])
  return {
    notes,
    beatInMeasure,
    restAfter,
    motifStart,
    medianBeats: median(notes.map((n) => n.beats)),
    measureBeats,
    pickupBeats: song.pickupBeats ?? 0,
  }
}

/**
 * Musical strength of ending a section right after `notes[i]` (before `notes[i + 1]`).
 * Higher scores indicate stronger phrase / motif boundaries.
 */
function boundaryScore(ctx: BoundaryContext, i: number): number {
  const { notes, beatInMeasure, restAfter, motifStart, medianBeats, measureBeats, pickupBeats } = ctx
  const cur = notes[i]
  const next = notes[i + 1]
  if (!next) return 0

  let score = 0

  // 1. A rest between notes is the clearest breathing point in a melody.
  if (restAfter[i]) score += 11

  // 2. Cadential / held notes that are noticeably longer than surrounding notes.
  // Only count shorter-than-half-note values (e.g. a quarter note in an eighth-note piece)
  // as cadential when they land at a measure, pickup, or rest boundary — not mid-bar rhythmic figures.
  const atBarline = cur.measureIndex < next.measureIndex
  const nextBeat = beatInMeasure[i + 1] ?? 0
  const atPickupBoundary = pickupBeats > EPS && Math.abs(nextBeat - (measureBeats - pickupBeats)) < EPS
  const structuralBoundary = atBarline || atPickupBoundary || restAfter[i]

  const muchLonger = cur.beats >= medianBeats * 1.75 - EPS
  const longerThanNext = cur.beats > next.beats + EPS
  if (cur.beats >= 2 - EPS) {
    score += muchLonger ? 7.5 : 5
  } else if (muchLonger && structuralBoundary) {
    score += longerThanNext ? 6.5 : 4.5
  } else if (cur.beats > medianBeats * 1.15 && longerThanNext && structuralBoundary) {
    score += 3.5
  }

  // 3. Measure / pickup-aligned phrase boundaries.
  if (pickupBeats > EPS) {
    // In pickup songs, phrases begin at the anacrusis beat (e.g. beat 1.5 in 2/4 with an 8th pickup),
    // not after the barline following the pickup.
    if (atPickupBoundary) {
      score += 4.5
    } else if (atBarline && cur.measureIndex > 0) {
      // Secondary barline (not immediately after the opening pickup bar).
      score += 1.5
    }
  } else if (atBarline) {
    score += 3.5
    // 2-bar hypermeter (end of bar 2, 4, 6...) is the backbone of classical & folk phrases.
    if (cur.measureIndex % 2 === 1) score += 2.5
  } else if (measureBeats >= 4 - EPS && Math.abs(nextBeat - measureBeats / 2) < EPS) {
    // Mid-measure strong beat in 4/4 (useful for continuous eighth-note pieces like Perpetual Motion).
    score += 1.2
  }

  // 4. Recurring melodic motif starting on the next note.
  if (motifStart[i + 1]) score += 3.5

  // 5. Repeated-note rhythmic landing (e.g. `E5:8 E5:8` or `G4:q G4:q` closing a cell).
  if (
    i > 0 &&
    cur.midi === notes[i - 1].midi &&
    cur.midi !== next.midi &&
    Math.abs(cur.beats - notes[i - 1].beats) < EPS
  ) {
    score += 1.5
  }

  return score
}

/** Preference curve for short-section note counts: sweet spot 5–8 notes, gentle drop at 4/9, steep at 3/10. */
function lengthScore(len: number): number {
  switch (len) {
    case 6:
    case 7:
    case 8:
      return 0
    case 5:
      return -0.6
    case 9:
      return -1.5
    case 4:
      return -2.2
    case 10:
      return -4.5
    case 3:
      return -5.5
    default:
      return -20
  }
}

function makeSection(
  notes: readonly PlayableNote[],
  index: number,
  startIndex: number,
  endIndex: number,
  label: string,
): SongSection {
  return {
    index,
    startIndex,
    endIndex,
    measureRange: [notes[startIndex].measureIndex, notes[endIndex].measureIndex],
    label,
    noteCount: endIndex - startIndex + 1,
  }
}

/**
 * Optimal dynamic-programming segmentation of a song's note sequence into short,
 * musically coherent sections (Stage 1).
 */
function segmentIntoShortSections(
  notes: readonly PlayableNote[],
  scores: readonly number[],
): { startIndex: number; endIndex: number }[] {
  const n = notes.length
  if (n === 0) return []
  if (n <= MAX_SHORT_NOTES) return [{ startIndex: 0, endIndex: n - 1 }]

  // dp[k] = best total score for segmenting notes[0..k-1].
  const dp = new Array<number>(n + 1).fill(-Infinity)
  const prev = new Array<number>(n + 1).fill(-1)
  dp[0] = 0

  // Small per-cut regularization so a clean 7-8 note phrase beats splitting into 4+4 without a strong reason.
  const cutPenalty = 1.2

  for (let end = MIN_SHORT_NOTES; end <= n; end += 1) {
    const minStart = Math.max(0, end - MAX_SHORT_NOTES)
    const maxStart = end - MIN_SHORT_NOTES
    for (let start = minStart; start <= maxStart; start += 1) {
      if (dp[start] === -Infinity) continue
      const len = end - start
      const cutBonus = end < n ? scores[end - 1] - cutPenalty : 0
      const candidate = dp[start] + lengthScore(len) + cutBonus
      if (candidate > dp[end]) {
        dp[end] = candidate
        prev[end] = start
      }
    }
  }

  // Fallback for very unusual lengths (should never happen for n > MAX_SHORT_NOTES since 3..10 span all n >= 6).
  if (prev[n] === -1) return [{ startIndex: 0, endIndex: n - 1 }]

  const spans: { startIndex: number; endIndex: number }[] = []
  let cur = n
  while (cur > 0) {
    const start = prev[cur]
    spans.push({ startIndex: start, endIndex: cur - 1 })
    cur = start
  }
  spans.reverse()
  return spans
}

/**
 * Merges `sections` into `targetCount` larger contiguous sections by keeping
 * the strongest musical boundaries while keeping group sizes balanced.
 */
function mergeStageSpans(
  spans: readonly { startIndex: number; endIndex: number }[],
  scores: readonly number[],
  targetCount: number,
): { startIndex: number; endIndex: number }[] {
  const m = spans.length
  if (targetCount <= 1 || m <= 1) {
    return [{ startIndex: spans[0].startIndex, endIndex: spans[m - 1].endIndex }]
  }
  const minGroup = Math.floor(m / targetCount)
  const maxGroup = Math.ceil(m / targetCount)

  // dp[g][k] = best sum of kept boundary scores forming g groups covering spans[0..k-1].
  const dp: number[][] = Array.from({ length: targetCount + 1 }, () => new Array<number>(m + 1).fill(-Infinity))
  const prev: number[][] = Array.from({ length: targetCount + 1 }, () => new Array<number>(m + 1).fill(-1))
  dp[0][0] = 0

  for (let g = 1; g <= targetCount; g += 1) {
    for (let end = g * minGroup; end <= Math.min(m, g * maxGroup); end += 1) {
      for (let size = minGroup; size <= maxGroup; size += 1) {
        const start = end - size
        if (start < 0 || dp[g - 1][start] === -Infinity) continue
        // Boundary kept at the end of this group (except the very end of the song).
        const keptBoundary = end < m ? scores[spans[end - 1].endIndex] : 0
        const candidate = dp[g - 1][start] + keptBoundary
        if (candidate > dp[g][end]) {
          dp[g][end] = candidate
          prev[g][end] = start
        }
      }
    }
  }

  const out: { startIndex: number; endIndex: number }[] = []
  let cur = m
  for (let g = targetCount; g >= 1; g -= 1) {
    const start = prev[g][cur]
    out.push({ startIndex: spans[start].startIndex, endIndex: spans[cur - 1].endIndex })
    cur = start
  }
  out.reverse()
  return out
}

function stageTitle(stageIndex: number, totalStages: number, sectionCount: number): string {
  if (stageIndex === totalStages - 1) return 'Full song'
  if (stageIndex === 0) return 'Short sections'
  if (sectionCount === 2) return 'Half the song'
  if (totalStages >= 5 && stageIndex === 2) return 'Long sections'
  return totalStages >= 4 && stageIndex === 1 ? 'Medium sections' : 'Longer sections'
}

function sectionLabel(sectionIndex: number, sectionCount: number): string {
  if (sectionCount === 1) return 'Full song'
  if (sectionCount === 2) return sectionIndex === 0 ? 'First half' : 'Second half'
  return `Part ${sectionIndex + 1}`
}

export function songStructureKey(song: Song, notes: readonly PlayableNote[] = playableNotes(song)): string {
  return `${song.measures.length}:${notes.length}:${notes.map((n) => n.midi).join(',')}`
}

/**
 * Builds the progressive learning ladder for `song`:
 * - Stage 1: short logical musical sections based on note sequences (phrases/motifs)
 * - Middle stages: progressively merged longer sections
 * - Final stage: the full song
 */
export function buildSongPlan(song: Song): SongPlan {
  const notes = playableNotes(song)
  const structureKey = songStructureKey(song, notes)
  if (notes.length === 0) return { stages: [], structureKey }

  const ctx = buildContext(song, notes)
  const scores = notes.map((_, i) => boundaryScore(ctx, i))

  const stageSpans: { startIndex: number; endIndex: number }[][] = []
  let current = segmentIntoShortSections(notes, scores)
  stageSpans.push(current)

  while (current.length > 1) {
    const nextCount = current.length <= 3 ? 1 : Math.floor(current.length / 2)
    current = mergeStageSpans(current, scores, nextCount)
    stageSpans.push(current)
  }

  const totalStages = stageSpans.length
  const stages: SongStage[] = stageSpans.map((spans, stageIndex) => ({
    index: stageIndex,
    title: stageTitle(stageIndex, totalStages, spans.length),
    repsRequired: spans.length === 1 ? FULL_SONG_REPS : SECTION_REPS,
    sections: spans.map((span, sectionIndex) =>
      makeSection(notes, sectionIndex, span.startIndex, span.endIndex, sectionLabel(sectionIndex, spans.length)),
    ),
  }))

  return { stages, structureKey }
}

/** Finds the Stage 1 (shortest) section containing a playable note index. */
export function shortSectionForNote(plan: SongPlan, noteIndex: number): number | null {
  const first = plan.stages[0]
  if (!first) return null
  const match = first.sections.find((s) => noteIndex >= s.startIndex && noteIndex <= s.endIndex)
  return match ? match.index : null
}

/** Finds the Stage 1 (shortest) section overlapping a given measure index. */
export function shortSectionForMeasure(plan: SongPlan, measureIndex: number): number | null {
  const first = plan.stages[0]
  if (!first) return null
  const match = first.sections.find((s) => measureIndex >= s.measureRange[0] && measureIndex <= s.measureRange[1])
  return match ? match.index : null
}
