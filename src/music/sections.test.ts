import { describe, expect, it } from 'vitest'
import { BUILTIN_SONGS } from '../songs/library'
import { parseMeasures, playableNotes, type Song, type SongId } from './song'
import { buildSongPlan, FULL_SONG_REPS, SECTION_REPS, shortSectionForMeasure, shortSectionForNote } from './sections'

function songFromSpec(notes: string, opts: Partial<Song> = {}): Song {
  return {
    id: 'test-song' as SongId,
    title: 'Test',
    source: 'user',
    key: 'A',
    timeSignature: [4, 4],
    tempoBpm: 72,
    measures: parseMeasures(notes),
    skills: ['open-a-e'],
    order: 0,
    ...opts,
  }
}

describe('buildSongPlan', () => {
  it('breaks Twinkle into its 6 exact 7-note musical phrases, then 3 lines, then the full song', () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    expect(plan.stages.map((s) => ({ title: s.title, count: s.sections.length, reps: s.repsRequired }))).toEqual([
      { title: 'Short sections', count: 6, reps: SECTION_REPS },
      { title: 'Longer sections', count: 3, reps: SECTION_REPS },
      { title: 'Full song', count: 1, reps: FULL_SONG_REPS },
    ])
    // Every Stage 1 phrase is 7 notes ending on a half note (2 bars each)
    expect(plan.stages[0].sections.map((s) => [s.startIndex, s.endIndex])).toEqual([
      [0, 6],
      [7, 13],
      [14, 20],
      [21, 27],
      [28, 34],
      [35, 41],
    ])
    // Stage 2 merges pairs into A, B, A (4 bars each)
    expect(plan.stages[1].sections.map((s) => [s.startIndex, s.endIndex])).toEqual([
      [0, 13],
      [14, 27],
      [28, 41],
    ])
    // Stage 3 is the full song
    expect(plan.stages[2].sections.map((s) => [s.startIndex, s.endIndex])).toEqual([[0, 41]])
  })

  it('respects rests and pickups in O Come, Little Children so phrases never orphan a pickup note', () => {
    const song = BUILTIN_SONGS.find((s) => s.id === 'o-come-little-children')!
    const notes = playableNotes(song)
    const plan = buildSongPlan(song)
    const shortSections = plan.stages[0].sections

    // Every internal rest boundary should be a section cut (never crossing a rest inside a short section)
    for (let i = 0; i < notes.length - 1; i += 1) {
      const hasRest = notes[i + 1].startBeat - (notes[i].startBeat + notes[i].beats) > 1e-6
      if (hasRest) {
        expect(shortSections.some((s) => s.endIndex === i)).toBe(true)
      }
    }
    // Opening pickup E5:8 is grouped with its phrase, not isolated as a 1-note section
    expect(shortSections[0].noteCount).toBeGreaterThanOrEqual(4)
  })

  it('breaks Lightly Row into 8 -> 4 -> 2 -> 1 progressive stages', () => {
    const song = BUILTIN_SONGS.find((s) => s.id === 'lightly-row')!
    const plan = buildSongPlan(song)
    expect(plan.stages.map((s) => s.sections.length)).toEqual([8, 4, 2, 1])
    expect(plan.stages.map((s) => s.title)).toEqual([
      'Short sections',
      'Medium sections',
      'Half the song',
      'Full song',
    ])
    expect(plan.stages[2].sections.map((s) => s.label)).toEqual(['First half', 'Second half'])
  })

  it('breaks dense continuous eighth-note songs into balanced progressive stages up to the full song', () => {
    const bar = 'A4:8 B4:8 C#5:8 C#5:8 B4:8 C#5:8 D5:8 D5:8'
    const song = songFromSpec(Array.from({ length: 16 }, () => bar).join(' | '), {
      id: 'dense-etude' as SongId,
      title: 'Dense Etude',
    })
    const plan = buildSongPlan(song)
    const counts = plan.stages.map((s) => s.sections.length)
    expect(counts[0]).toBeGreaterThanOrEqual(16)
    expect(counts[counts.length - 1]).toBe(1)
    // Strictly decreasing section count (increasing section lengths) at every stage
    for (let i = 1; i < counts.length; i += 1) {
      expect(counts[i]).toBeLessThan(counts[i - 1])
    }
  })

  it('handles songs with pickup beats and mid-measure rests cleanly across every stage', () => {
    const song = songFromSpec(
      'D4:8 E4:8 | F#4:q F#4:8 A4:8 G4:q G4:8 B4:8 | A4:q A4:8 G4:8 F#4:q F#4:8 A4:8 | G4:q G4:8 F#4:8 E4:q F#4:8 E4:8 | D4:h r:q D4:8 F#4:8 | E4:q A3:8 A3:8 A3:q E4:8 G4:8 | F#4:q D4:8 D4:8 D4:q F#4:8 A4:8 | D4:h r:q',
      {
        id: 'pickup-study' as SongId,
        title: 'Pickup Study',
        key: 'D',
        pickupBeats: 1,
      },
    )
    const notes = playableNotes(song)
    const plan = buildSongPlan(song)
    const shortSections = plan.stages[0].sections
    // Internal rest splits sections cleanly so pickup notes stay attached to the following phrase
    for (let i = 0; i < notes.length - 1; i += 1) {
      const hasRest = notes[i + 1].startBeat - (notes[i].startBeat + notes[i].beats) > 1e-6
      if (hasRest) {
        expect(shortSections.some((s) => s.endIndex === i)).toBe(true)
      }
    }
    expect(plan.stages[plan.stages.length - 1].sections).toHaveLength(1)
  })

  it('produces valid, contiguous, strictly expanding stages for every built-in song', () => {
    for (const song of BUILTIN_SONGS) {
      const notes = playableNotes(song)
      const plan = buildSongPlan(song)
      expect(plan.stages.length, song.title).toBeGreaterThanOrEqual(2)

      for (const stage of plan.stages) {
        // Sections partition 0..notes.length - 1 contiguously with no gaps or overlaps
        expect(stage.sections[0].startIndex, `${song.title} stage ${stage.index}`).toBe(0)
        expect(stage.sections[stage.sections.length - 1].endIndex, `${song.title} stage ${stage.index}`).toBe(
          notes.length - 1,
        )
        for (let i = 1; i < stage.sections.length; i += 1) {
          expect(stage.sections[i].startIndex).toBe(stage.sections[i - 1].endIndex + 1)
        }
      }

      // Each later stage merges exact boundaries from the previous stage
      for (let s = 1; s < plan.stages.length; s += 1) {
        const prevEnds = new Set(plan.stages[s - 1].sections.map((sec) => sec.endIndex))
        for (const sec of plan.stages[s].sections) {
          expect(prevEnds.has(sec.endIndex), `${song.title} stage ${s}`).toBe(true)
        }
        expect(plan.stages[s].sections.length).toBeLessThan(plan.stages[s - 1].sections.length)
      }

      // Final stage is always a single full-song section
      const last = plan.stages[plan.stages.length - 1]
      expect(last.title).toBe('Full song')
      expect(last.sections).toHaveLength(1)
      expect(last.repsRequired).toBe(FULL_SONG_REPS)
    }
  })

  it('handles tiny songs with a single full-song stage and empty songs safely', () => {
    const tiny = songFromSpec('A4:q B4:q C#5:q D5:q')
    const tinyPlan = buildSongPlan(tiny)
    expect(tinyPlan.stages).toHaveLength(1)
    expect(tinyPlan.stages[0].title).toBe('Full song')
    expect(tinyPlan.stages[0].sections).toHaveLength(1)

    const empty = songFromSpec('r:w')
    expect(buildSongPlan(empty).stages).toEqual([])
  })

  it('maps notes and measures back to their Stage 1 short section', () => {
    const twinkle = BUILTIN_SONGS.find((s) => s.id === 'twinkle')!
    const plan = buildSongPlan(twinkle)
    expect(shortSectionForNote(plan, 0)).toBe(0)
    expect(shortSectionForNote(plan, 6)).toBe(0)
    expect(shortSectionForNote(plan, 7)).toBe(1)
    expect(shortSectionForMeasure(plan, 0)).toBe(0)
    expect(shortSectionForMeasure(plan, 1)).toBe(0)
    expect(shortSectionForMeasure(plan, 2)).toBe(1)
  })
})
