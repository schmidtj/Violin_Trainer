import type { MasteryTier } from '../../music/masteryAnalysis'
import { tendencyWords } from './coaching'
import type { ResultCard } from './practiceState'

const MASTERY_TIER_LABEL: Record<MasteryTier, string> = {
  mastered: 'Mastered',
  growing: 'Growing',
  shaky: 'Shaky',
  'needs-work': 'Needs work',
}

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
  onStartPolish(stepIndex: number): void
  onListenPolishStep(stepIndex: number): void
  onStartMastery(stepIndex?: number): void
  onListenMasteryStep(stepIndex: number): void
  onPracticeMeasure(measure: number): void
  onStartOver?(): void
}

export function ResultsCard({
  card,
  onAgain,
  onListen,
  onNextSection,
  onListenSection,
  onStartPolish,
  onListenPolishStep,
  onStartMastery,
  onListenMasteryStep,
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

  if (card.kind === 'polish-step-done') {
    return (
      <section className="card practice-results is-celebrate" aria-label="Polish step complete">
        <StarRow stars={card.repsRequired} of={card.repsRequired} />
        <h2>You nailed {card.stepLabel}!</h2>
        <div className="practice-results-actions">
          <button onClick={() => onStartPolish(card.nextStepIndex)}>
            {card.nextStepKind === 'full-song' ? '🎵 Play full song' : `▶ Next: ${card.nextStepLabel}`}
          </button>
          <button className="secondary" onClick={() => onListenPolishStep(card.nextStepIndex)}>
            👂 Hear {card.nextStepLabel}
          </button>
          <button className="secondary" onClick={onAgain}>
            🔁 Play {card.stepLabel} again
          </button>
        </div>
      </section>
    )
  }

  if (card.kind === 'polish-paused') {
    const remaining = Math.max(0, card.repsRequired - card.repsDone)
    return (
      <section
        className="card practice-results"
        aria-label={card.replaying ? 'Polish replay paused' : 'Polish progress saved'}
      >
        <StarRow stars={card.repsDone} of={card.repsRequired} />
        <h2>
          Nice work on {card.stepLabel}! ({card.repsDone} of {card.repsRequired})
        </h2>
        <p className="practice-tip">
          {card.replaying
            ? 'Nice replay! Press Keep going to run it through again.'
            : `Your progress is saved. ${remaining === 1 ? '1 more good play' : `${remaining} more good plays`} to finish this step!`}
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

  if (card.kind === 'mastery-step-done') {
    return (
      <section className="card practice-results is-celebrate" aria-label="Mastery step complete">
        <StarRow stars={card.repsRequired} of={card.repsRequired} />
        <h2>You nailed {card.stepLabel}!</h2>
        <div className="practice-results-actions">
          <button onClick={() => onStartMastery(card.nextStepIndex)}>
            {card.nextStepKind === 'full-song' ? '🎵 Play full song' : `▶ Next: ${card.nextStepLabel}`}
          </button>
          <button className="secondary" onClick={() => onListenMasteryStep(card.nextStepIndex)}>
            👂 Hear {card.nextStepLabel}
          </button>
          <button className="secondary" onClick={onAgain}>
            🔁 Play {card.stepLabel} again
          </button>
        </div>
      </section>
    )
  }

  if (card.kind === 'mastery-paused') {
    const remaining = Math.max(0, card.repsRequired - card.repsDone)
    return (
      <section
        className="card practice-results"
        aria-label={card.replaying ? 'Mastery replay paused' : 'Mastery progress saved'}
      >
        <StarRow stars={card.repsDone} of={card.repsRequired} />
        <h2>
          Nice work on {card.stepLabel}! ({card.repsDone} of {card.repsRequired})
        </h2>
        <p className="practice-tip">
          {card.replaying
            ? 'Nice replay! Press Keep going to run it through again.'
            : `Your progress is saved. ${remaining === 1 ? '1 more good play' : `${remaining} more good plays`} to finish this step!`}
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

  const { summary, partial, finishedLadder, polishOffer, polishedClean, masteryResult, canOpenMastery } = card
  const celebrate =
    Boolean(polishedClean) ||
    Boolean(finishedLadder) ||
    Boolean(masteryResult?.allMastered) ||
    Boolean(masteryResult && masteryResult.levelUps.length > 0)

  return (
    <section
      className={celebrate ? 'card practice-results is-celebrate' : 'card practice-results'}
      aria-label="How it went"
    >
      <StarRow stars={summary.stars} />
      <h2>
        {masteryResult
          ? masteryResult.allMastered
            ? '🏆 Song Mastered!'
            : '🎯 Mastery updated!'
          : polishedClean
            ? `🎉 Clean full song! You fixed all ${polishedClean.previousRoughCount} tricky ${polishedClean.previousRoughCount === 1 ? 'spot' : 'spots'}!`
            : finishedLadder
              ? `🎉 You played the whole song! ${summary.message}`
              : summary.message}
      </h2>
      {partial && <p className="practice-tip">That was part of the song. Play it to the end next time!</p>}

      {masteryResult && (
        <>
          <p className="practice-polish-compare">
            {masteryResult.masteredCount} of {masteryResult.totalSections} sections mastered
          </p>
          {masteryResult.levelUps.length > 0 && (
            <ul className="practice-levelups" aria-label="Section level-ups">
              {masteryResult.levelUps.map((lu) => (
                <li key={lu.sectionIndex}>
                  {lu.label}: {MASTERY_TIER_LABEL[lu.fromTier]} → {MASTERY_TIER_LABEL[lu.toTier]}!
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {!masteryResult && polishOffer?.previousRoughCount !== undefined && (
        <p className="practice-polish-compare">
          Tricky spots: {polishOffer.previousRoughCount} → {polishOffer.totalRoughCount}
          {polishOffer.totalRoughCount < polishOffer.previousRoughCount ? '!' : ''}
        </p>
      )}

      {!masteryResult &&
        (polishOffer ? (
          <div className="practice-trouble">
            <button onClick={() => onStartPolish(0)}>
              {polishOffer.roundNumber > 1
                ? `✨ Start Round ${polishOffer.roundNumber} (${polishOffer.spotCount} ${polishOffer.spotCount === 1 ? 'spot' : 'spots'})`
                : `✨ Polish tricky spots (${polishOffer.spotCount} ${polishOffer.spotCount === 1 ? 'spot' : 'spots'})`}
            </button>
            <div className="practice-trouble-spots">
              <p>Or jump right to a spot:</p>
              {polishOffer.spots.map((spot) => (
                <button key={spot.stepIndex} className="secondary" onClick={() => onStartPolish(spot.stepIndex)}>
                  🔁 Measure {spot.measure + 1} · {spot.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          summary.troubleMeasures.length > 0 && (
            <div className="practice-trouble">
              <p>Practice a tricky spot:</p>
              {summary.troubleMeasures.slice(0, 3).map((t) => (
                <button key={t.measureIndex} className="secondary" onClick={() => onPracticeMeasure(t.measureIndex)}>
                  🔁 Measure {t.measureIndex + 1}
                </button>
              ))}
            </div>
          )
        ))}

      {summary.tuning.length > 0 && (
        <ul className="practice-tuning">
          {summary.tuning.slice(0, 2).map((t) => (
            <li key={`${t.string}:${t.spot}`}>{tendencyWords(t)}</li>
          ))}
        </ul>
      )}

      <div className="practice-results-actions">
        {masteryResult ? (
          <>
            <button onClick={() => onStartMastery(0)}>🎯 Continue Mastery plan</button>
            {polishOffer && (
              <button className="secondary" onClick={() => onStartPolish(0)}>
                ✨ Polish this run
              </button>
            )}
          </>
        ) : (
          !polishOffer &&
          canOpenMastery && (
            <button className="secondary" onClick={() => onStartMastery()}>
              🎯 Open Mastery plan
            </button>
          )
        )}
        <button className={masteryResult || polishOffer ? 'secondary' : undefined} onClick={onAgain}>
          🎻 Play again
        </button>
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
