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

  it('is wide enough that neighboring strings clear the dots', () => {
    expect(layout.width).toBeGreaterThanOrEqual(360)
    expect(layout.width).toBeLessThanOrEqual(420)
    const xs = layout.strings.map((string) => string.x)
    for (let index = 1; index < xs.length; index += 1) {
      expect((xs[index] ?? 0) - (xs[index - 1] ?? 0)).toBeGreaterThanOrEqual(layout.dotRadius * 2)
    }
  })

  it('shows the Book 1 spots, and adds low 1 or high 3 only when asked', () => {
    expect(onA.map((spot) => spot.spot.id)).toEqual(['open', '1', 'low2', 'high2', '3', '4'])
    const asked = layoutFingerboard('lg', { reveal: ['low1'] })
    const askedIds = asked.spots.filter((spot) => spot.string === 'A').map((spot) => spot.spot.id)
    expect(askedIds).toEqual(['open', 'low1', '1', 'low2', 'high2', '3', '4'])
    const all = layoutFingerboard('lg', { showAllSpots: true })
    expect(all.spots.filter((spot) => spot.string === 'A').map((spot) => spot.spot.id)).toEqual([
      'open',
      'low1',
      '1',
      'low2',
      'high2',
      '3',
      'high3',
      '4',
    ])
  })

  it('puts open strings on the nut, and keeps every dot clear of the one above it', () => {
    const full = layoutFingerboard('lg', { showAllSpots: true })
    const column = full.spots.filter((spot) => spot.string === 'A')
    expect(column[0]?.y).toBe(full.nut.y + full.nut.height / 2)
    for (let index = 1; index < column.length; index += 1) {
      const below = column[index]?.y ?? 0
      const above = column[index - 1]?.y ?? 0
      expect(below - above).toBeGreaterThanOrEqual(full.dotRadius * 2)
    }
  })

  it('sits low 2 next to the 1 tape and high 2 next to the 3 tape', () => {
    const againstOne = y('low2') - y('1')
    const betweenTwos = y('high2') - y('low2')
    const againstThree = y('3') - y('high2')
    expect(againstOne).toBeGreaterThanOrEqual(layout.dotRadius * 2)
    expect(againstThree).toBeGreaterThanOrEqual(layout.dotRadius * 2)
    expect(againstOne).toBeLessThan(betweenTwos)
    expect(againstThree).toBeLessThan(betweenTwos)
    expect(betweenTwos).toBeLessThan(y('1') - y('open'))
    expect(layout.tapes.map((tape) => tape.spot)).toEqual(['1', 'high2', '3'])
    for (const tape of layout.tapes) {
      expect(tape.y).toBe(y(tape.spot))
    }
  })
})
