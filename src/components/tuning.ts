const METER_SPAN = 50

export function tuningPhrase(cents: number | null, tolerance: number): string {
  if (cents == null || Number.isNaN(cents)) return 'play a note'
  if (Math.abs(cents) <= tolerance) return 'just right!'
  return cents < 0 ? 'a little low' : 'a little high'
}

/** Needle position as a percent of the track. 0 is 50 cents flat, 100 is 50 cents sharp. */
export function needlePercent(cents: number | null): number {
  if (cents == null || Number.isNaN(cents)) return 50
  const clamped = Math.max(-METER_SPAN, Math.min(METER_SPAN, cents))
  return ((clamped + METER_SPAN) / (METER_SPAN * 2)) * 100
}

/** In-tune band, in percent of the track, clamped to the visible ±50 cent range. */
export function zonePercent(tolerance: number): { left: number; width: number } {
  const tol = Math.max(0, Math.min(METER_SPAN, tolerance))
  return {
    left: ((METER_SPAN - tol) / (METER_SPAN * 2)) * 100,
    width: (tol / METER_SPAN) * 100,
  }
}
