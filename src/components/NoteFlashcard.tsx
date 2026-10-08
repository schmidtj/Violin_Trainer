import { useLayoutEffect, useRef } from 'react'
import { Accidental, Formatter, Renderer, Stave, StaveNote, Voice } from 'vexflow'
import type { SpelledPitch } from '../music/pitch'
import { flashcardMetrics } from './flashcard-layout'
import { themeColor, vexKey } from './notation'
import './NoteFlashcard.css'

export interface NoteFlashcardProps {
  pitch: SpelledPitch
  keySignature?: string
  verdict?: 'correct' | 'wrong'
}

function drawCard(host: HTMLDivElement, props: NoteFlashcardProps): void {
  host.replaceChildren()
  const metrics = flashcardMetrics()
  const renderer = new Renderer(host, Renderer.Backends.SVG)
  renderer.resize(metrics.logicalWidth * metrics.scale, metrics.logicalHeight * metrics.scale)
  const ctx = renderer.getContext()
  ctx.scale(metrics.scale, metrics.scale)

  const stave = new Stave(metrics.staveX, metrics.staveY, metrics.staveWidth)
  stave.addClef('treble')
  if (props.keySignature) stave.addKeySignature(props.keySignature)
  stave.setContext(ctx)

  const note = new StaveNote({
    keys: [vexKey(props.pitch)],
    duration: 'w',
    clef: 'treble',
  })
  if (props.verdict === 'correct') {
    const fill = themeColor(host, 'good')
    note.setStyle({ fillStyle: fill, strokeStyle: fill })
    note.setLedgerLineStyle({ fillStyle: fill, strokeStyle: fill })
  } else if (props.verdict === 'wrong') {
    const fill = themeColor(host, 'oops')
    note.setStyle({ fillStyle: fill, strokeStyle: fill })
    note.setLedgerLineStyle({ fillStyle: fill, strokeStyle: fill })
  }

  const voice = new Voice('4/4').setMode(Voice.Mode.SOFT).addTickables([note])
  if (props.keySignature) Accidental.applyAccidentals([voice], props.keySignature)
  new Formatter().joinVoices([voice]).formatToStave([voice], stave)
  stave.draw()
  voice.draw(ctx, stave)
}

export function NoteFlashcard({ pitch, keySignature, verdict }: NoteFlashcardProps) {
  const host = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!host.current) return
    drawCard(host.current, { pitch, keySignature, verdict })
  }, [pitch, keySignature, verdict])

  return (
    <div
      ref={host}
      className="vl-flashcard"
      data-verdict={verdict ?? 'none'}
      role="img"
      aria-label="Note card"
    />
  )
}
