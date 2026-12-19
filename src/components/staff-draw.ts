import {
  Accidental,
  Annotation,
  AnnotationHorizontalJustify,
  AnnotationVerticalJustify,
  BarlineType,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveNote,
  Voice,
} from 'vexflow'
import { noteName } from '../music/pitch'
import type { Measure, SongNote } from '../music/song'
import type { ViolinString } from '../music/violin'
import {
  STAFF_SCALE,
  lineMeasureIndexes,
  measuresPerLine,
  noteFingering,
  notePaint,
  playableIndexGrid,
  stringColor,
  themeColor,
  vexKey,
  type NotePaint,
  type StaffDrawInput,
  type ThemeName,
} from './notation'

const MARGIN = 8
/**
 * VexFlow's treble clef paints about 11px above the stave origin, and note names
 * end about 28px below the bottom line. The pitch clears both, and no more.
 */
const STAVE_Y = 18
const LINE_PITCH = 130
const BELOW_STAFF = 46
const MEASURE_BASE = 132

interface ThemeColors {
  brand: string
  good: string
  warn: string
  oops: string
  strings: Record<ViolinString, string>
}

function colorsOf(host: HTMLElement): ThemeColors {
  const read = (name: ThemeName) => themeColor(host, name)
  return {
    brand: read('brand'),
    good: read('good'),
    warn: read('warn'),
    oops: read('oops'),
    strings: {
      G: stringColor(host, 'G'),
      D: stringColor(host, 'D'),
      A: stringColor(host, 'A'),
      E: stringColor(host, 'E'),
    },
  }
}

function paintColor(paint: NotePaint, colors: ThemeColors): { fill: string; stroke: string } | undefined {
  switch (paint) {
    case 'plain':
      return undefined
    case 'outside':
      return { fill: '#cbc3db', stroke: '#cbc3db' }
    case 'current':
      return { fill: colors.brand, stroke: colors.brand }
    case 'correct':
      return { fill: colors.good, stroke: colors.good }
    case 'out-of-tune':
      return { fill: colors.warn, stroke: colors.warn }
    case 'wrong-note':
    case 'missed':
      return { fill: colors.oops, stroke: colors.oops }
    default: {
      const neverPaint: never = paint
      return neverPaint
    }
  }
}

function label(text: string, where: 'top' | 'bottom'): Annotation {
  const annotation = new Annotation(text)
  annotation.setVerticalJustification(
    where === 'top' ? AnnotationVerticalJustify.TOP : AnnotationVerticalJustify.BOTTOM,
  )
  annotation.setJustification(AnnotationHorizontalJustify.CENTER)
  annotation.setFont({ family: 'Nunito, sans-serif', size: 15, weight: 'bold' })
  return annotation
}

interface BuiltNote {
  note: StaveNote
  fingeringAnnotation?: Annotation
  fingeringString?: ViolinString
}

function buildStaveNote(
  songNote: SongNote,
  showFingerings: boolean,
  showNoteNames: boolean,
  colors: ThemeColors,
): BuiltNote {
  const dots = songNote.dotted ? 1 : 0
  const note = songNote.pitch
    ? new StaveNote({ keys: [vexKey(songNote.pitch)], duration: songNote.duration, dots, clef: 'treble' })
    : new StaveNote({ keys: ['b/4'], duration: `${songNote.duration}r`, dots, clef: 'treble' })
  if (dots) Dot.buildAndAttach([note])
  let fingeringAnnotation: Annotation | undefined
  let fingeringString: ViolinString | undefined
  if (songNote.pitch && showFingerings) {
    const fingering = noteFingering(songNote)
    if (fingering) {
      const color = colors.strings[fingering.string]
      fingeringAnnotation = label(String(fingering.finger), 'top')
      fingeringAnnotation.setStyle({ fillStyle: color, strokeStyle: color })
      fingeringString = fingering.string
      note.addModifier(fingeringAnnotation, 0)
    }
  }
  if (songNote.pitch && showNoteNames) {
    note.addModifier(label(noteName(songNote.pitch), 'bottom'), 0)
  }
  return { note, fingeringAnnotation, fingeringString }
}

function clampRange(count: number, range: readonly [number, number] | undefined): { from: number; to: number } {
  if (count === 0) return { from: 0, to: -1 }
  if (!range) return { from: 0, to: count - 1 }
  const from = Math.max(0, Math.min(range[0], count - 1))
  const to = Math.max(from, Math.min(range[1], count - 1))
  return { from, to }
}

function lineWidths(measureCount: number, lineIndex: number, unscaledWidth: number): number[] {
  const lead = lineIndex === 0 ? 108 : 60
  const natural = Array.from({ length: measureCount }, (_, index) => MEASURE_BASE + (index === 0 ? lead : 0))
  const sum = natural.reduce((total, width) => total + width, 0)
  const usable = Math.max(unscaledWidth - MARGIN * 2, 1)
  return natural.map((width) => (width / sum) * usable)
}

function styleNote(note: StaveNote, paint: NotePaint, colors: ThemeColors): void {
  const color = paintColor(paint, colors)
  if (!color) return
  const style = {
    fillStyle: color.fill,
    strokeStyle: color.stroke,
    lineWidth: paint === 'current' ? 2.6 : 1.6,
  }
  note.setStyle(style)
  note.setStemStyle(style)
  note.setFlagStyle(style)
  note.setLedgerLineStyle(style)
  note.setKeyStyle(0, style)
}

function paintBeam(beam: Beam, paintOf: Map<StaveNote, NotePaint>, colors: ThemeColors): void {
  const paints = beam.notes.map((note) => (note instanceof StaveNote ? paintOf.get(note) : undefined))
  const first = paints[0]
  if (!first || first === 'plain' || paints.some((paint) => paint !== first)) return
  const color = paintColor(first, colors)
  if (!color) return
  beam.setStyle({ fillStyle: color.fill, strokeStyle: color.stroke })
}

function drawMeasure(
  ctx: ReturnType<Renderer['getContext']>,
  measure: Measure,
  measureIndex: number,
  x: number,
  y: number,
  width: number,
  options: {
    key: string
    time: string
    groups: ReturnType<typeof Beam.getDefaultBeamGroups>
    lead: boolean
    firstLine: boolean
    last: boolean
    grid: (number | null)[][]
    input: StaffDrawInput
    colors: ThemeColors
  },
): void {
  const stave = new Stave(x, y, width)
  if (options.lead) {
    stave.addClef('treble')
    stave.addKeySignature(options.key)
    if (options.firstLine) stave.addTimeSignature(options.time)
  }
  stave.setBegBarType(options.lead ? BarlineType.SINGLE : BarlineType.NONE)
  stave.setEndBarType(options.last ? BarlineType.END : BarlineType.SINGLE)
  stave.setContext(ctx)

  const showFingerings = options.input.showFingerings ?? true
  const showNoteNames = options.input.showNoteNames ?? false
  const built = measure.map((songNote, noteIndex) => {
    const playableIndex = options.grid[measureIndex]?.[noteIndex] ?? null
    const paint = notePaint(playableIndex, options.input.currentIndex, options.input.verdicts, options.input.noteRange)
    const active = paint !== 'outside'
    const { note, fingeringAnnotation, fingeringString } = buildStaveNote(
      songNote,
      showFingerings && active,
      showNoteNames && active,
      options.colors,
    )
    styleNote(note, paint, options.colors)
    return { note, fingeringAnnotation, fingeringString, playableIndex, paint }
  })

  if (built.length === 0) {
    stave.draw()
    return
  }

  const voice = new Voice(options.time).setMode(Voice.Mode.SOFT)
  voice.addTickables(built.map((item) => item.note))
  Accidental.applyAccidentals([voice], options.key)
  const beams = Beam.applyAndGetBeams(voice, undefined, options.groups)
  const paintOf = new Map(built.map((item) => [item.note, item.paint]))
  for (const beam of beams) paintBeam(beam, paintOf, options.colors)
  new Formatter().joinVoices([voice]).formatToStave([voice], stave)
  stave.draw()
  voice.draw(ctx, stave)
  for (const beam of beams) beam.setContext(ctx).drawWithStyle()

  for (const item of built) {
    if (item.fingeringAnnotation && item.fingeringString) {
      const fingeringEl = item.fingeringAnnotation.getSVGElement()
      if (fingeringEl) fingeringEl.setAttribute('data-string', item.fingeringString)
    }
    if (item.playableIndex == null) continue
    const element = item.note.getSVGElement()
    if (!element) continue
    element.setAttribute('data-playable', String(item.playableIndex))
    element.setAttribute('data-paint', item.paint)
    element.style.pointerEvents = 'auto'
  }
}

export function drawStaff(host: HTMLDivElement, input: StaffDrawInput, pixelWidth: number): void {
  host.replaceChildren()
  try {
    const range = clampRange(input.song.measures.length, input.measureRange)
    if (range.to < range.from) return
    const perLine = measuresPerLine(pixelWidth)
    const sliceCount = range.to - range.from + 1
    const lines = lineMeasureIndexes(sliceCount, perLine)
    const unscaledWidth = pixelWidth / STAFF_SCALE
    const contentBottom = STAVE_Y + (lines.length - 1) * LINE_PITCH + 80 + BELOW_STAFF
    const pixelHeight = Math.ceil(contentBottom * STAFF_SCALE)
    const renderer = new Renderer(host, Renderer.Backends.SVG)
    renderer.resize(pixelWidth, pixelHeight)
    const ctx = renderer.getContext()
    ctx.scale(STAFF_SCALE, STAFF_SCALE)

    const colors = colorsOf(host)
    const grid = playableIndexGrid(input.song.measures)
    const time = `${input.song.timeSignature[0]}/${input.song.timeSignature[1]}`
    const groups = Beam.getDefaultBeamGroups(time)

    lines.forEach((line, lineIndex) => {
      const widths = lineWidths(line.length, lineIndex, unscaledWidth)
      let x = MARGIN
      line.forEach((sliceIndex, indexOnLine) => {
        const measureIndex = range.from + sliceIndex
        const measure = input.song.measures[measureIndex] ?? []
        drawMeasure(ctx, measure, measureIndex, x, STAVE_Y + lineIndex * LINE_PITCH, widths[indexOnLine] ?? MEASURE_BASE, {
          key: input.song.key,
          time,
          groups,
          lead: indexOnLine === 0,
          firstLine: lineIndex === 0,
          last: measureIndex === range.to,
          grid,
          input,
          colors,
        })
        x += widths[indexOnLine] ?? 0
      })
    })

    if (input.currentIndex != null) {
      const current = host.querySelector(`[data-playable="${input.currentIndex}"]`)
      if (current && typeof current.scrollIntoView === 'function') {
        current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
    }
  } catch (error) {
    host.replaceChildren()
    const message = document.createElement('p')
    message.className = 'vl-staff-error'
    message.textContent = 'This music could not be drawn.'
    host.append(message)
    console.error(error)
  }
}
