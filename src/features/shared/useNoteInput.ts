import { useCallback, useEffect, useRef } from 'react'
import type { MicSettings, SegmenterEvent } from '../../audio/types'
import { useListener, type Listener } from '../../audio/useListener'
import { midiToHz, type Midi } from '../../music/pitch'
import { useProfile } from '../../store/profile'

export interface NoteInput extends Listener {
  /** Feeds a played note through the same path the microphone uses. */
  simulate(midi: Midi, cents?: number, durationMs?: number): void
}

/**
 * Microphone listening with the profile's mic settings, plus `simulate` so the
 * dev-only SimPanel can drive every listening feature without a violin.
 */
export function useNoteInput(onEvent?: (e: SegmenterEvent) => void): NoteInput {
  const profile = useProfile()
  const listener = useListener(onEvent, profile?.mic as MicSettings | undefined)
  const onEventRef = useRef(onEvent)
  useEffect(() => {
    onEventRef.current = onEvent
  })

  const simulate = useCallback((midi: Midi, cents = 0, durationMs = 400) => {
    const startTime = performance.now() / 1000
    const note = { startTime, endTime: startTime, midi, cents, hz: midiToHz(midi + cents / 100) }
    onEventRef.current?.({ type: 'note-start', note })
    setTimeout(() => {
      onEventRef.current?.({ type: 'note-end', note: { ...note, endTime: startTime + durationMs / 1000 } })
    }, durationMs)
  }, [])

  return { ...listener, simulate }
}
