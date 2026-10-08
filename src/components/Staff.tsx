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
      const width = frameEl.clientWidth || 720
      const snapped = Math.max(360, Math.round(width / 8) * 8)
      if (snapped === lastWidth && hostEl.querySelector('svg')) return
      lastWidth = snapped
      drawStaff(hostEl, { song, measureRange, currentIndex, verdicts, showFingerings, showNoteNames }, snapped)
    }
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(draw)
    observer.observe(frameEl)
    return () => observer.disconnect()
  }, [song, measureRange, currentIndex, verdicts, showFingerings, showNoteNames])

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
