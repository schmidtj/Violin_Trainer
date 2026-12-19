import { noteName, spell } from '../music/pitch'
import type { SpotId, ViolinString } from '../music/violin'
import { placementMidi, type Placement } from '../music/violin'
import { layoutFingerboard } from './fingerboard-layout'
import './Fingerboard.css'

export type FingerTone = 'target' | 'played' | 'good' | 'oops' | 'hint'

export interface FingerMark {
  string: ViolinString
  spot: SpotId
  tone: FingerTone
  label?: string
}

export interface FingerboardProps {
  marks?: FingerMark[]
  showNoteNames?: boolean
  /** Draw low 1 and high 3 even when no mark lands on them. */
  showAllSpots?: boolean
  enabledSpots?: (string: ViolinString, spot: SpotId) => boolean
  onSpotClick?: (placement: Placement) => void
  size?: 'md' | 'lg'
}

const EXTRA_SPOTS: readonly SpotId[] = ['low1', 'high3']

function markKey(string: ViolinString, spot: SpotId): string {
  return `${string}:${spot}`
}

/** Short mark text stays in the dot. Longer text becomes a tag so it cannot spill out. */
function dotCaption(finger: number, label: string | undefined): { inside: string; tag?: string } {
  if (label != null && label.length > 2) return { inside: String(finger), tag: label }
  if (label != null && label.length > 0) return { inside: label }
  return { inside: String(finger) }
}

function tagWidth(text: string): number {
  return Math.ceil(text.length * 6.6 + 12)
}

export function Fingerboard({
  marks = [],
  showNoteNames = false,
  showAllSpots = false,
  enabledSpots,
  onSpotClick,
  size = 'lg',
}: FingerboardProps) {
  const reveal = marks.map((mark) => mark.spot).filter((spot) => EXTRA_SPOTS.includes(spot))
  const layout = layoutFingerboard(size, { showAllSpots, reveal })
  const markBySpot = new Map(marks.map((mark) => [markKey(mark.string, mark.spot), mark]))
  const { scroll, nut, board } = layout

  return (
    <svg
      className={`vl-fingerboard vl-fingerboard-${size}`}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={layout.width}
      height={layout.height}
      role="img"
      aria-label="Violin fingerboard, G string on the left"
    >
      <circle className="scroll-outer" cx={scroll.cx} cy={scroll.cy} r={scroll.r} />
      <circle className="scroll-eye" cx={scroll.cx - 4} cy={scroll.cy - 2} r={scroll.r * 0.28} />
      <rect className="neck" x={scroll.cx - 10} y={scroll.cy} width={20} height={nut.y - scroll.cy} rx={6} />
      <rect className="board" x={board.x} y={board.y} width={board.width} height={board.height} rx={board.rx} />
      <rect className="nut" x={nut.x} y={nut.y} width={nut.width} height={nut.height} rx={4} />
      {layout.tapes.map((tape) => (
        <line key={tape.spot} className="tape" x1={tape.x1} y1={tape.y} x2={tape.x2} y2={tape.y} />
      ))}
      {layout.strings.map((string) => (
        <g key={string.id} data-string={string.id}>
          <line
            className="string-edge"
            x1={string.x}
            y1={string.y1}
            x2={string.x}
            y2={string.y2}
            strokeWidth={string.width + 3}
          />
          <line
            className={`string string-${string.id.toLowerCase()}`}
            data-string={string.id}
            x1={string.x}
            y1={string.y1}
            x2={string.x}
            y2={string.y2}
            strokeWidth={string.width + 1}
          />
        </g>
      ))}
      {layout.strings.map((string) => (
        <g key={`${string.id}-name`} data-string={string.id}>
          <circle
            className={`string-badge string-${string.id.toLowerCase()}`}
            cx={string.x}
            cy={layout.nameY}
            r={size === 'lg' ? 14 : 11}
          />
          <text
            className={`string-name string-name-${string.id.toLowerCase()}`}
            x={string.x}
            y={layout.nameY}
          >
            {string.id}
          </text>
        </g>
      ))}
      {layout.spots.map((laid) => {
        const mark = markBySpot.get(markKey(laid.string, laid.spot.id))
        const enabled = enabledSpots ? enabledSpots(laid.string, laid.spot.id) : true
        const placement: Placement = { string: laid.string, spot: laid.spot }
        const letter = noteName(spell(placementMidi(placement)))
        const caption = dotCaption(laid.spot.finger, mark?.label)
        const onFill = mark != null && mark.tone !== 'hint'
        const tagW = caption.tag ? tagWidth(caption.tag) : 0
        const tagRight = laid.x + layout.dotRadius + 5 + tagW
        const tagX = tagRight > layout.width - 8 ? laid.x - layout.dotRadius - 5 - tagW : laid.x + layout.dotRadius + 5
        const tagH = 20
        const activate = () => {
          if (enabled) onSpotClick?.(placement)
        }
        return (
          <g
            key={markKey(laid.string, laid.spot.id)}
            className={enabled ? 'spot' : 'spot is-dim'}
            role="button"
            tabIndex={enabled ? 0 : -1}
            aria-disabled={!enabled}
            aria-label={`${laid.string} string, ${laid.spot.label}`}
            onClick={activate}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              activate()
            }}
          >
            <circle className="spot-hit" cx={laid.x} cy={laid.y} r={layout.dotRadius + 2} />
            <circle
              className={mark ? `spot-dot tone-${mark.tone}` : `spot-dot spot-idle spot-string-${laid.string.toLowerCase()}`}
              cx={laid.x}
              cy={laid.y}
              r={layout.dotRadius}
            />
            <text
              className={['spot-label', onFill ? '' : 'is-ink', showNoteNames ? 'is-stacked' : ''].filter(Boolean).join(' ')}
              x={laid.x}
              y={showNoteNames ? laid.y - 7 : laid.y}
            >
              {caption.inside}
            </text>
            {showNoteNames ? (
              <text className={onFill ? 'pitch-name on-fill' : 'pitch-name'} x={laid.x} y={laid.y + 9}>
                {letter}
              </text>
            ) : null}
            {caption.tag && mark ? (
              <g className={`spot-tag tag-${mark.tone}`}>
                <rect className="spot-tag-bg" x={tagX} y={laid.y - tagH / 2} width={tagW} height={tagH} rx={10} />
                <text className="spot-tag-text" x={tagX + tagW / 2} y={laid.y}>
                  {caption.tag}
                </text>
              </g>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}
