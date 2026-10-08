import { describe, expect, it } from 'vitest'
import { layoutFingerboard } from './fingerboard-layout'

describe('fingerboard geometry', () => {
  const layout = layoutFingerboard('lg')
  const onA = layout.spots.filter((spot) => spot.string === 'A')
  const y = (id: string) => onA.find((spot) => spot.spot.id === id)?.y ?? 0

  it('runs G to E from left to right, with the G string thicker than the E', () => {
    expect(layout.strings.map((string) => string.id)).toEqual(['G', 'D', 'A', 'E'])
    const [g, d, a, e] = layout.strings
    expect(g?.x).toBeLessThan(d?.x ?? 0)
    expect(d?.x).toBeLessThan(a?.x ?? 0)
    expect(a?.x).toBeLessThan(e?.x ?? 0)
    expect(g?.width).toBeGreaterThan(e?.width ?? 0)
  })

  it('puts open strings on the nut, and keeps every spot below the one above it', () => {
    expect(onA.map((spot) => spot.spot.id)).toEqual(['open', 'low1', '1', 'low2', 'high2', '3', 'high3', '4'])
    expect(y('open')).toBe(layout.nut.y + layout.nut.height / 2)
    expect(y('open')).toBeLessThan(y('low1'))
    expect(y('low1')).toBeLessThan(y('1'))
    expect(y('1')).toBeLessThan(y('low2'))
    expect(y('low2')).toBeLessThan(y('high2'))
    expect(y('high2')).toBeLessThan(y('3'))
    expect(y('3')).toBeLessThan(y('high3'))
    expect(y('high3')).toBeLessThan(y('4'))
  })

  it('sits low 2 next to 1 and high 2 next to 3, with the tapes on 1, high 2, and 3', () => {
    expect(y('low2') - y('1')).toBeLessThan(y('high2') - y('low2'))
    expect(y('3') - y('high2')).toBeLessThan(y('high2') - y('low2'))
    expect(layout.tapes.map((tape) => tape.spot)).toEqual(['1', 'high2', '3'])
    for (const tape of layout.tapes) {
      expect(tape.y).toBe(y(tape.spot))
    }
  })
})
