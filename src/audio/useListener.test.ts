import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MicPermissionError, startMicrophone } from './microphone'
import type { PitchFrame, SegmenterEvent } from './types'
import { useListener } from './useListener'

vi.mock('./microphone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./microphone')>()),
  startMicrophone: vi.fn(),
}))

const mockStart = vi.mocked(startMicrophone)
let emit: (f: PitchFrame) => void
const micStop = vi.fn()

beforeEach(() => {
  micStop.mockClear()
  mockStart.mockReset()
  mockStart.mockImplementation(async (onFrame) => {
    emit = onFrame
    return { stop: micStop, sampleRate: 48000 }
  })
})

function playA4(fromFrame: number, frames: number) {
  for (let i = fromFrame; i < fromFrame + frames; i++) emit({ time: i * 0.02, hz: 440, clarity: 0.95, rms: 0.2 })
}

describe('useListener', () => {
  it('turns microphone frames into note events and the current note', async () => {
    const events: SegmenterEvent['type'][] = []
    const { result } = renderHook(() => useListener((e) => events.push(e.type)))

    await act(() => result.current.start())
    expect(result.current.status).toBe('listening')

    act(() => playA4(0, 10))
    expect(events).toEqual(['note-start', 'note-update'])
    expect(result.current.currentNote?.midi).toBe(69)
    expect(result.current.frame?.time).toBe(0.18)

    act(() => {
      emit({ time: 0.2, hz: null, clarity: 0, rms: 0.001 })
      emit({ time: 0.22, hz: null, clarity: 0, rms: 0.001 })
    })
    expect(events.at(-1)).toBe('note-end')
    expect(result.current.currentNote).toBeNull()
  })

  it('reports a denied permission', async () => {
    mockStart.mockRejectedValue(new MicPermissionError('denied'))
    const { result } = renderHook(() => useListener())
    await act(() => result.current.start())
    expect(result.current.status).toBe('denied')
  })

  it('reports other microphone failures as errors', async () => {
    mockStart.mockRejectedValue(new DOMException('no device', 'NotFoundError'))
    const { result } = renderHook(() => useListener())
    await act(() => result.current.start())
    expect(result.current.status).toBe('error')
  })

  it('releases the microphone on unmount', async () => {
    const { result, unmount } = renderHook(() => useListener())
    await act(() => result.current.start())
    unmount()
    expect(micStop).toHaveBeenCalledTimes(1)
  })
})
