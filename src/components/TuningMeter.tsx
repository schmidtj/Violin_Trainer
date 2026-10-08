import { needlePercent, tuningPhrase, zonePercent } from './tuning'
import './TuningMeter.css'

export interface TuningMeterProps {
  cents: number | null
  tolerance: number
}

export function TuningMeter({ cents, tolerance }: TuningMeterProps) {
  const phrase = tuningPhrase(cents, tolerance)
  const zone = zonePercent(tolerance)
  const idle = cents == null || Number.isNaN(cents)
  const tone = idle ? 'idle' : phrase === 'just right!' ? 'good' : 'off'

  return (
    <div className={`vl-meter meter-${tone}`} role="img" aria-label={phrase}>
      <div className="meter-track">
        <div className="meter-zone" style={{ left: `${zone.left}%`, width: `${zone.width}%` }} />
        <div
          className={idle ? 'meter-needle is-idle' : 'meter-needle'}
          style={{ left: `${needlePercent(cents)}%` }}
        />
      </div>
      <p className="meter-words">{phrase}</p>
    </div>
  )
}
