import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Accidental, StaveNote, Voice } from 'vexflow'
import { parsePitch } from '../music/pitch'
import { parseMeasures } from '../music/song'
import ComponentGallery from './ComponentGallery'
import { Fingerboard } from './Fingerboard'
import { flashcardMetrics } from './flashcard-layout'
import { NoteFlashcard } from './NoteFlashcard'
import { Staff } from './Staff'
import { TuningMeter } from './TuningMeter'
import { STRING_COLOR_FALLBACK, vexKey } from './notation'

const song = {
  key: 'A',
  timeSignature: [4, 4] as const,
  measures: parseMeasures('A4:q r:q C#5:8 D5:8 E5:q | F5:8 F#5:8 G#5:h A5:q'),
}

beforeAll(() => {
  const box = {
    x: 0,
    y: 0,
    width: 16,
    height: 16,
    top: 0,
    left: 0,
    right: 16,
    bottom: 16,
    toJSON() {
      return {}
    },
  }
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => box,
  })
  const measure = {
    measureText: (text: string) => ({
      width: text.length * 8,
      actualBoundingBoxAscent: 10,
      actualBoundingBoxDescent: 3,
    }),
    font: '',
  }
  HTMLCanvasElement.prototype.getContext = (() => measure) as unknown as HTMLCanvasElement['getContext']
})

describe('notation rendering', () => {
  it('asks VexFlow for a natural on F in A major and no accidental on C#', () => {
    const natural = new StaveNote({ keys: [vexKey(parsePitch('F5'))], duration: 'q' })
    const inKey = new StaveNote({ keys: [vexKey(parsePitch('C#5'))], duration: 'q' })
    const voice = new Voice('4/4').setMode(Voice.Mode.SOFT).addTickables([natural, inKey])
    Accidental.applyAccidentals([voice], 'A')
    const accidentalTypes = (note: StaveNote) =>
      note
        .getModifiers()
        .filter((modifier) => modifier instanceof Accidental)
        .map((modifier) => modifier.type)
    expect(accidentalTypes(natural)).toEqual(['n'])
    expect(accidentalTypes(inKey)).toEqual([])
  })

  it('draws every sounding note, skips rests, and beams each pair of eighths', () => {
    const { container } = render(
      <Staff song={song} showFingerings showNoteNames currentIndex={4} verdicts={{ 0: 'correct' }} />,
    )
    expect([...container.querySelectorAll('[data-playable]')].map((node) => node.getAttribute('data-playable'))).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ])
    const correct = container.querySelector('[data-playable="0"]')
    const current = container.querySelector('[data-playable="4"]')
    expect(correct?.getAttribute('data-paint')).toBe('correct')
    expect(correct?.getAttribute('fill')).toBe('#2e9d5b')
    expect(current?.getAttribute('data-paint')).toBe('current')
    expect(current?.getAttribute('fill')).toBe('#7a4cc2')
    expect(container.querySelectorAll('.vf-keysignature')).toHaveLength(1)
    expect(container.querySelectorAll('.vf-timesignature')).toHaveLength(1)
    expect(container.querySelectorAll('.vf-beam')).toHaveLength(2)
    const labels = [...container.querySelectorAll('.vf-annotation')].map((node) => node.textContent)
    expect(labels).toContain('0')
    expect(labels).toContain('2')
    expect(labels).toContain('C♯')
    expect(container.querySelector('svg')).toBeInstanceOf(SVGSVGElement)
  })

  it('keeps song indexes when only the second measure is on screen', () => {
    const { container } = render(<Staff song={song} measureRange={[1, 1]} showFingerings={false} />)
    expect([...container.querySelectorAll('[data-playable]')].map((node) => node.getAttribute('data-playable'))).toEqual([
      '4',
      '5',
      '6',
      '7',
    ])
    expect(container.querySelectorAll('.vf-keysignature')).toHaveLength(1)
  })

  it('draws the staff at the container width', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640)
    const { container } = render(<Staff song={song} showFingerings showNoteNames />)
    const frame = container.querySelector('.vl-staff')
    const style = frame ? getComputedStyle(frame) : null
    const padX = (parseFloat(style?.paddingLeft ?? '') || 0) + (parseFloat(style?.paddingRight ?? '') || 0)
    const expected = Math.floor(640 - padX)
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('width')).toBe(String(expected))
    const viewBox = svg?.getAttribute('viewBox')?.split(' ').map(Number) ?? []
    expect(viewBox[2]).toBeCloseTo(expected / 1.6, 5)
    width.mockRestore()
  })

  it('repeats the key signature on every line when the staff is narrow', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
    const { container } = render(<Staff song={song} />)
    expect(container.querySelectorAll('.vf-keysignature')).toHaveLength(2)
    expect(container.querySelectorAll('.vf-clef')).toHaveLength(2)
    expect(container.querySelectorAll('.vf-timesignature')).toHaveLength(1)
    width.mockRestore()
  })

  it('reports the playable index of a clicked note', () => {
    const onNoteClick = vi.fn()
    const { container } = render(<Staff song={song} onNoteClick={onNoteClick} />)
    const note = container.querySelector('[data-playable="3"]')
    expect(note).toBeInstanceOf(Element)
    if (note) fireEvent.click(note)
    expect(onNoteClick.mock.calls).toEqual([[3]])
  })

  it('prints the hinted finger instead of the open string', () => {
    const hinted = {
      key: 'C',
      timeSignature: [4, 4] as const,
      measures: [
        [
          { pitch: parsePitch('E5'), duration: 'q' as const, fingering: { string: 'A' as const, spot: '4' as const } },
          { pitch: parsePitch('E5'), duration: 'q' as const },
          { pitch: parsePitch('E5'), duration: 'q' as const },
          { pitch: parsePitch('E5'), duration: 'q' as const },
        ],
      ],
    }
    const { container } = render(<Staff song={hinted} showFingerings />)
    const labels = [...container.querySelectorAll('.vf-annotation')].map((node) => node.textContent)
    expect(labels.filter((label) => label === '4')).toHaveLength(1)
    expect(labels.filter((label) => label === '0')).toHaveLength(3)
    const hintedGroup = container.querySelector('.vf-annotation[data-string="A"]')
    expect(hintedGroup?.textContent).toBe('4')
    expect(hintedGroup?.getAttribute('fill')).toBe(STRING_COLOR_FALLBACK.A)
  })

  it('color-codes fingering numbers above notes to match each string, even on styled notes', () => {
    const fourStrings = {
      key: 'D',
      timeSignature: [4, 4] as const,
      measures: parseMeasures('A3:q F#4:q B4:q E5:q'),
    }
    const { container } = render(
      <Staff song={fourStrings} showFingerings currentIndex={1} verdicts={{ 0: 'correct' }} />,
    )
    const expected = [
      { string: 'G', text: '1', fill: STRING_COLOR_FALLBACK.G },
      { string: 'D', text: '2', fill: STRING_COLOR_FALLBACK.D },
      { string: 'A', text: '1', fill: STRING_COLOR_FALLBACK.A },
      { string: 'E', text: '0', fill: STRING_COLOR_FALLBACK.E },
    ]
    const annotations = [...container.querySelectorAll('.vf-annotation[data-string]')]
    expect(
      annotations.map((el) => ({
        string: el.getAttribute('data-string'),
        text: el.textContent,
        fill: el.getAttribute('fill'),
      })),
    ).toEqual(expected)
  })
})

describe('flashcard, fingerboard, and meter', () => {
  it('centers the staff between room for B5 and room for G3', () => {
    const metrics = flashcardMetrics()
    const staffCenter = (metrics.topLine + metrics.bottomLine) / 2
    expect(staffCenter).toBeCloseTo(metrics.logicalHeight / 2, 5)
    expect(metrics.topLine).toBeGreaterThanOrEqual(2 * 10)
    expect(metrics.logicalHeight - metrics.bottomLine).toBeGreaterThanOrEqual(3 * 10)
    const heights = ['G3', 'A4', 'B5'].map((name) => {
      const view = render(<NoteFlashcard pitch={parsePitch(name)} />)
      const height = view.container.querySelector('svg')?.getAttribute('height')
      view.unmount()
      return height
    })
    expect(heights).toEqual([
      String(metrics.logicalHeight * metrics.scale),
      String(metrics.logicalHeight * metrics.scale),
      String(metrics.logicalHeight * metrics.scale),
    ])
  })

  it('draws one whole note, and a key signature only when one is given', () => {
    const keyed = render(<NoteFlashcard pitch={parsePitch('F5')} keySignature="A" verdict="wrong" />)
    expect(keyed.container.querySelectorAll('.vf-stavenote')).toHaveLength(1)
    expect(keyed.container.querySelectorAll('.vf-keysignature')).toHaveLength(1)
    expect(keyed.container.querySelector('svg')?.innerHTML).toContain('#e2665a')
    keyed.unmount()

    const plain = render(<NoteFlashcard pitch={parsePitch('A4')} verdict="correct" />)
    expect(plain.container.querySelectorAll('.vf-keysignature')).toHaveLength(0)
    expect(plain.container.querySelector('svg')?.innerHTML).toContain('#2e9d5b')
  })

  it('offers Book 1 spots, keeps a long mark beside the dot, and only clicks enabled spots', () => {
    const onSpotClick = vi.fn()
    render(
      <Fingerboard
        showNoteNames
        enabledSpots={(string, spot) => string === 'A' && spot === 'open'}
        onSpotClick={onSpotClick}
        marks={[{ string: 'E', spot: '3', tone: 'target', label: 'here' }]}
      />,
    )
    expect(screen.getAllByRole('button')).toHaveLength(24)
    expect(screen.queryByRole('button', { name: 'A string, Low 1' })).toBeNull()
    expect(screen.getByRole('button', { name: 'D string, Open' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('button', { name: 'A string, Open' })).toHaveTextContent('A')
    fireEvent.click(screen.getByRole('button', { name: 'D string, Open' }))
    fireEvent.click(screen.getByRole('button', { name: 'A string, Open' }))
    expect(onSpotClick.mock.calls.map((call) => `${call[0].string}:${call[0].spot.id}`)).toEqual(['A:open'])
    const marked = screen.getByRole('button', { name: 'E string, 3' })
    expect(marked).toHaveTextContent('here')
    expect(marked.querySelector('.spot-label')?.textContent).toBe('3')
  })

  it('color-codes all four strings and badges on the fingerboard', () => {
    const { container } = render(<Fingerboard />)
    for (const s of ['G', 'D', 'A', 'E'] as const) {
      const lower = s.toLowerCase()
      expect(container.querySelector(`line.string.string-${lower}[data-string="${s}"]`)).toBeInstanceOf(Element)
      expect(container.querySelector(`circle.string-badge.string-${lower}`)).toBeInstanceOf(Element)
    }
  })

  it('draws low 1 when a mark targets it, and every spot when showAllSpots is set', () => {
    const marked = render(<Fingerboard marks={[{ string: 'D', spot: 'low1', tone: 'hint' }]} />)
    expect(marked.getAllByRole('button', { name: /Low 1/ })).toHaveLength(4)
    expect(marked.queryByRole('button', { name: /High 3/ })).toBeNull()
    marked.unmount()

    const all = render(<Fingerboard showAllSpots />)
    expect(all.container.querySelectorAll('[role="button"]')).toHaveLength(32)
    all.unmount()
  })

  it('says where the note sits', () => {
    render(
      <div>
        <TuningMeter cents={-40} tolerance={10} />
        <TuningMeter cents={0} tolerance={10} />
        <TuningMeter cents={15} tolerance={10} />
        <TuningMeter cents={null} tolerance={10} />
      </div>,
    )
    expect(screen.getByText('a little low')).toBeInTheDocument()
    expect(screen.getByText('just right!')).toBeInTheDocument()
    expect(screen.getByText('a little high')).toBeInTheDocument()
    expect(screen.getByText('play a note')).toBeInTheDocument()
  })

  it('shows every sample, including each fingerboard tone', () => {
    const { container } = render(<ComponentGallery />)
    expect(screen.getByRole('heading', { name: 'Component gallery' })).toBeInTheDocument()
    expect(container.querySelectorAll('.tone-hint')).toHaveLength(1)
    expect(container.querySelectorAll('.tone-target')).toHaveLength(1)
    expect(container.querySelectorAll('.tone-played')).toHaveLength(1)
    expect(container.querySelectorAll('.tone-good')).toHaveLength(1)
    expect(container.querySelectorAll('.tone-oops')).toHaveLength(1)
    expect(container.querySelectorAll('svg')).toHaveLength(9)
  })
})
