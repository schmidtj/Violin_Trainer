import { describe, expect, it } from 'vitest'
import { needlePercent, tuningPhrase, zonePercent } from './tuning'

describe('tuning meter', () => {
  it('names the three places a note can sit, and waits when there is no pitch', () => {
    expect(tuningPhrase(-40, 10)).toBe('a little low')
    expect(tuningPhrase(0, 10)).toBe('just right!')
    expect(tuningPhrase(10, 10)).toBe('just right!')
    expect(tuningPhrase(15, 10)).toBe('a little high')
    expect(tuningPhrase(null, 10)).toBe('play a note')
  })

  it('parks the needle in the middle when idle and clamps it at the ends', () => {
    expect(needlePercent(null)).toBe(50)
    expect(needlePercent(0)).toBe(50)
    expect(needlePercent(-50)).toBe(0)
    expect(needlePercent(50)).toBe(100)
    expect(needlePercent(-80)).toBe(0)
    expect(needlePercent(80)).toBe(100)
  })

  it('sizes the in-tune band from the tolerance', () => {
    expect(zonePercent(10)).toEqual({ left: 40, width: 20 })
    expect(zonePercent(0)).toEqual({ left: 50, width: 0 })
    expect(zonePercent(50)).toEqual({ left: 0, width: 100 })
  })
})
