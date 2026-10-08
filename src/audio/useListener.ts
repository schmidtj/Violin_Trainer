import { useCallback, useEffect, useRef, useState } from 'react'
import { MicPermissionError, startMicrophone, type MicHandle } from './microphone'
import { createSegmenter } from './segmenter'
import { DEFAULT_MIC_SETTINGS, type DetectedNote, type MicSettings, type PitchFrame, type SegmenterEvent } from './types'

/** Frames arrive every 20 ms. Rendering every 60 ms (~16/s) still looks live on a tuner needle. */
const FRAME_RENDER_SECONDS = 0.06

export type ListenerStatus = 'idle' | 'requesting' | 'listening' | 'denied' | 'error'

export interface Listener {
  status: ListenerStatus
  frame: PitchFrame | null
  currentNote: DetectedNote | null
  start(): Promise<void>
  stop(): void
}

export function useListener(
  onEvent?: (e: SegmenterEvent) => void,
  settings: MicSettings = DEFAULT_MIC_SETTINGS,
): Listener {
  const [status, setStatus] = useState<ListenerStatus>('idle')
  const [frame, setFrame] = useState<PitchFrame | null>(null)
  const [currentNote, setCurrentNote] = useState<DetectedNote | null>(null)

  const onEventRef = useRef(onEvent)
  const settingsRef = useRef(settings)
  useEffect(() => {
    onEventRef.current = onEvent
    settingsRef.current = settings
  })

  const segmenterRef = useRef(createSegmenter())
  const handleRef = useRef<MicHandle | null>(null)
  /** The in-flight start. Cleared by stop so a start that resolves afterwards knows to shut itself down. */
  const pendingRef = useRef<Promise<MicHandle> | null>(null)
  const lastRenderRef = useRef(-Infinity)

  const stop = useCallback(() => {
    pendingRef.current = null
    handleRef.current?.stop()
    handleRef.current = null
    segmenterRef.current.reset()
    lastRenderRef.current = -Infinity
    setFrame(null)
    setCurrentNote(null)
    setStatus('idle')
  }, [])

  const start = useCallback(async () => {
    if (handleRef.current || pendingRef.current) return
    setStatus('requesting')

    const onFrame = (f: PitchFrame) => {
      for (const e of segmenterRef.current.push(f)) {
        setCurrentNote(e.type === 'note-end' ? null : e.note)
        onEventRef.current?.(e)
      }
      if (f.time - lastRenderRef.current >= FRAME_RENDER_SECONDS) {
        lastRenderRef.current = f.time
        setFrame(f)
      }
    }

    const pending = startMicrophone(onFrame, () => settingsRef.current)
    pendingRef.current = pending
    try {
      const handle = await pending
      if (pendingRef.current !== pending) {
        handle.stop()
        return
      }
      pendingRef.current = null
      handleRef.current = handle
      setStatus('listening')
    } catch (err) {
      if (pendingRef.current !== pending) return
      pendingRef.current = null
      setStatus(err instanceof MicPermissionError ? 'denied' : 'error')
    }
  }, [])

  useEffect(() => stop, [stop])

  return { status, frame, currentNote, start, stop }
}
