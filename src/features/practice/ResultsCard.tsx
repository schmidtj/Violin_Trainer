import { tendencyWords } from './coaching'
import { LOOP_REPS, type ResultCard } from './practiceState'

export function StarRow({ stars, of = 3 }: { stars: number; of?: number }) {
  return (
    <span className="star-row" role="img" aria-label={`${stars} of ${of} stars`}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={i < stars ? 'star is-on' : 'star'} aria-hidden>
          ★
        </span>
      ))}
    </span>
  )
}

export interface ResultsCardProps {
  card: ResultCard
  onAgain(): void
  onListen(): void
  onPracticeMeasure(measure: number): void
  onPlayAll(): void
}

export function ResultsCard({ card, onAgain, onListen, onPracticeMeasure, onPlayAll }: ResultsCardProps) {
  if (card.kind === 'loop') {
    const done = card.reps.length >= LOOP_REPS
    return (
      <section className="card practice-results" aria-label="How it went">
        <StarRow stars={card.reps.length} of={LOOP_REPS} />
        <h2>
          {done
            ? `You played measure ${card.measure + 1} three times!`
            : `You played measure ${card.measure + 1} ${card.reps.length === 1 ? 'once' : 'twice'}!`}
        </h2>
        <div className="practice-results-actions">
          <button onClick={onAgain}>🔁 Again</button>
          <button className="secondary" onClick={onPlayAll}>
            🎵 Play it all
          </button>
        </div>
      </section>
    )
  }

  const { summary, partial } = card
  return (
    <section className="card practice-results" aria-label="How it went">
      <StarRow stars={summary.stars} />
      <h2>{summary.message}</h2>
      {partial && <p className="practice-tip">That was part of the song. Play it to the end next time!</p>}

      {summary.troubleMeasures.length > 0 && (
        <div className="practice-trouble">
          <p>Practice a tricky measure:</p>
          {summary.troubleMeasures.slice(0, 3).map((t) => (
            <button key={t.measureIndex} className="secondary" onClick={() => onPracticeMeasure(t.measureIndex)}>
              🔁 Measure {t.measureIndex + 1}
            </button>
          ))}
        </div>
      )}

      {summary.tuning.length > 0 && (
        <ul className="practice-tuning">
          {summary.tuning.slice(0, 2).map((t) => (
            <li key={`${t.string}:${t.spot}`}>{tendencyWords(t)}</li>
          ))}
        </ul>
      )}

      <div className="practice-results-actions">
        <button onClick={onAgain}>🎻 Play again</button>
        <button className="secondary" onClick={onListen}>
          👂 Listen first
        </button>
      </div>
    </section>
  )
}
