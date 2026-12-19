import { useLayoutEffect, useRef } from 'react'
import type { StaffDrawInput } from './notation'
import { drawStaff } from './staff-draw'
import './Staff.css'

export interface StaffProps extends StaffDrawInput {
  onNoteClick?: (index: number) => void
}

export function Staff({
  song,
  measureRange,
  noteRange,
  currentIndex,
  verdicts,
  showFingerings,
  showNoteNames,
  onNoteClick,
}: StaffProps) {
  const frame = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const frameEl = frame.current
    const hostEl = host.current
    if (!frameEl || !hostEl) return
    let lastWidth = -1
    const draw = () => {
      const style = getComputedStyle(frameEl)
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
      const inner = Math.floor(frameEl.clientWidth - padX)
      const width = inner > 0 ? inner : 720
      if (width === lastWidth && hostEl.querySelector('svg')) return
      lastWidth = width
      drawStaff(hostEl, { song, measureRange, noteRange, currentIndex, verdicts, showFingerings, showNoteNames }, width)
    }
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(draw)
    observer.observe(frameEl)
    return () => observer.disconnect()
  }, [song, measureRange, noteRange, currentIndex, verdicts, showFingerings, showNoteNames])

  return (
    <div
      ref={frame}
      className="vl-staff"
      role="group"
      aria-label="Song staff"
      onClick={(event) => {
        const hit = (event.target as Element).closest('[data-playable]')
        if (!hit) return
        const raw = hit.getAttribute('data-playable')
        if (raw == null) return
        const index = Number(raw)
        if (!Number.isInteger(index)) return
        onNoteClick?.(index)
      }}
    >
      <div ref={host} className="vl-staff-score" />
    </div>
  )
}
