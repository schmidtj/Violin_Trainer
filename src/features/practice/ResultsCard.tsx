import { tendencyWords } from './coaching'
import type { ResultCard } from './practiceState'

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
  onNextSection(stageIndex: number, sectionIndex: number): void
  onListenSection(stageIndex: number, sectionIndex: number): void
  onPracticeMeasure(measure: number): void
  onStartOver?(): void
}

export function ResultsCard({
  card,
  onAgain,
  onListen,
  onNextSection,
  onListenSection,
  onPracticeMeasure,
  onStartOver,
}: ResultsCardProps) {
  if (card.kind === 'section-done') {
    return (
      <section className="card practice-results" aria-label="Section complete">
        <StarRow stars={card.repsRequired} of={card.repsRequired} />
        <h2>You nailed {card.sectionLabel}!</h2>
        <p className="practice-tip">
          {card.sectionIndex + 1} of {card.totalSections} {card.stageTitle.toLowerCase()} complete.
        </p>
        <div className="practice-results-actions">
          <button onClick={() => onNextSection(card.stageIndex, card.nextSectionIndex)}>
            ▶ Next: {card.nextSectionLabel}
          </button>
          <button
            className="secondary"
            onClick={() => onListenSection(card.stageIndex, card.nextSectionIndex)}
          >
            👂 Hear {card.nextSectionLabel}
          </button>
          <button className="secondary" onClick={onAgain}>
            🔁 Play {card.sectionLabel} again
          </button>
        </div>
      </section>
    )
  }

  if (card.kind === 'stage-done') {
    const isFullSongNext = card.nextStageSectionCount === 1
    return (
      <section className="card practice-results is-celebrate" aria-label="Stage complete">
        <StarRow stars={3} />
        <h2>🎉 You finished all the {card.completedStageTitle.toLowerCase()}!</h2>
        <p className="practice-tip">
          {isFullSongNext
            ? "You're ready to put it all together and play the full song!"
            : `Now let's put them together into ${card.nextStageTitle.toLowerCase()} (${card.nextStageSectionCount} parts).`}
        </p>
        <div className="practice-results-actions">
          <button onClick={() => onNextSection(card.nextStageIndex, 0)}>
            {isFullSongNext ? '🎵 Start Full song' : `🚀 Start ${card.nextStageTitle}`}
          </button>
          <button className="secondary" onClick={onAgain}>
            🔁 Replay section
          </button>
        </div>
      </section>
    )
  }

  if (card.kind === 'section-paused') {
    const remaining = Math.max(0, card.repsRequired - card.repsDone)
    return (
      <section className="card practice-results" aria-label="Section progress saved">
        <StarRow stars={card.repsDone} of={card.repsRequired} />
        <h2>
          Nice work on {card.sectionLabel}! ({card.repsDone} of {card.repsRequired})
        </h2>
        <p className="practice-tip">
          Your progress is saved. {remaining === 1 ? '1 more good play' : `${remaining} more good plays`} to unlock the
          next part!
        </p>
        <div className="practice-results-actions">
          <button onClick={onAgain}>🎻 Keep going</button>
          <button className="secondary" onClick={onListen}>
            👂 Listen first
          </button>
        </div>
      </section>
    )
  }

  if (card.kind !== 'song') return null

  const { summary, partial, finishedLadder } = card
  return (
    <section className="card practice-results" aria-label="How it went">
      <StarRow stars={summary.stars} />
      <h2>{finishedLadder ? `🎉 You played the whole song! ${summary.message}` : summary.message}</h2>
      {partial && <p className="practice-tip">That was part of the song. Play it to the end next time!</p>}

      {summary.troubleMeasures.length > 0 && (
        <div className="practice-trouble">
          <p>Practice a tricky spot:</p>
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
        {onStartOver && (
          <button className="secondary" onClick={onStartOver}>
            🔄 Practice from short sections
          </button>
        )}
      </div>
    </section>
  )
}
