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
  enabledSpots?: (string: ViolinString, spot: SpotId) => boolean
  onSpotClick?: (placement: Placement) => void
  size?: 'md' | 'lg'
}

function markKey(string: ViolinString, spot: SpotId): string {
  return `${string}:${spot}`
}

export function Fingerboard({
  marks = [],
  showNoteNames = false,
  enabledSpots,
  onSpotClick,
  size = 'lg',
}: FingerboardProps) {
  const layout = layoutFingerboard(size)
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
      {layout.strings.map((string) => (
        <line
          key={string.id}
          className="string"
          x1={string.x}
          y1={string.y1}
          x2={string.x}
          y2={string.y2}
          strokeWidth={string.width}
        />
      ))}
      {layout.tapes.map((tape) => (
        <line key={tape.spot} className="tape" x1={tape.x1} y1={tape.y} x2={tape.x2} y2={tape.y} />
      ))}
      {layout.strings.map((string) => (
        <text key={`${string.id}-name`} className="string-name" x={string.x} y={layout.nameY}>
          {string.id}
        </text>
      ))}
      {layout.spots.map((laid) => {
        const mark = markBySpot.get(markKey(laid.string, laid.spot.id))
        const enabled = enabledSpots ? enabledSpots(laid.string, laid.spot.id) : true
        const placement: Placement = { string: laid.string, spot: laid.spot }
        const letter = noteName(spell(placementMidi(placement)))
        const label = mark?.label ?? String(laid.spot.finger)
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
            <circle className="spot-hit" cx={laid.x} cy={laid.y} r={Math.max(layout.dotRadius + 6, 24)} />
            <circle
              className={mark ? `spot-dot tone-${mark.tone}` : 'spot-dot spot-idle'}
              cx={laid.x}
              cy={laid.y}
              r={layout.dotRadius}
            />
            <text
              className={mark && mark.tone !== 'hint' ? 'spot-label' : 'spot-label is-ink'}
              x={laid.x}
              y={laid.y}
            >
              {label}
            </text>
            {showNoteNames ? (
              <text className="pitch-name" x={laid.x} y={laid.y + layout.dotRadius + 16}>
                {letter}
              </text>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}
