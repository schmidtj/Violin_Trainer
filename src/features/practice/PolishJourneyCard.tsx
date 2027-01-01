import type { SongPlan } from '../../music/sections'
import {
  isPolishStepUnlocked,
  polishProgressFraction,
  polishStepLabel,
  type PolishRound,
} from '../../music/songAnalysis'

export interface PolishJourneyCardProps {
  round: PolishRound
  plan: SongPlan
  selectedStepIndex: number
  onSelectStep(stepIndex: number): void
  onDismiss(): void
}

export function PolishJourneyCard({
  round,
  plan,
  selectedStepIndex,
  onSelectStep,
  onDismiss,
}: PolishJourneyCardProps) {
  const doneCount = round.steps.filter((s) => s.completed).length
  const progressPct = Math.round(polishProgressFraction(round) * 100)

  return (
    <section className="card practice-journey" aria-label="Polish round progress">
      <div className="journey-top">
        <div className="journey-summary">
          <strong>{round.roundNumber > 1 ? `Polish round ${round.roundNumber}` : 'Polish round'}</strong>
          <span className="journey-meta">
            {doneCount} of {round.steps.length} steps done
          </span>
        </div>
        <div className="journey-actions">
          <button type="button" className="secondary journey-reset" onClick={onDismiss}>
            Dismiss round
          </button>
        </div>
      </div>

      <progress
        className="journey-progress"
        value={progressPct}
        max={100}
        aria-label="Polish round progress"
      />

      <ol className="journey-sections" role="list" aria-label="Polish steps">
        {round.steps.map((step, idx) => {
          const unlocked = isPolishStepUnlocked(round, idx)
          const state = step.completed ? 'done' : unlocked ? 'current' : 'locked'
          const isSelected = idx === selectedStepIndex
          const label = polishStepLabel(step, plan)
          const showPartialReps = !step.completed && step.repsDone > 0
          const nextStep = round.steps[idx + 1]
          const isGroupEnd =
            step.groupId !== undefined && nextStep !== undefined && nextStep.groupId !== step.groupId

          return (
            <li
              key={`${step.kind}:${step.stageIndex}:${step.sectionIndex}:${idx}`}
              className={isGroupEnd ? 'polish-group-end' : undefined}
            >
              <button
                type="button"
                className={`journey-pill is-${state}${isSelected ? ' is-selected' : ''}`}
                disabled={!unlocked}
                aria-current={isSelected ? 'step' : undefined}
                title={step.reason}
                onClick={() => unlocked && onSelectStep(idx)}
              >
                <span aria-hidden>{step.completed ? '✓' : !unlocked ? '🔒' : '▶'}</span>
                <span>{label}</span>
                {step.kind === 'stitch' && <span className="polish-step-tag">stitch</span>}
                {showPartialReps && (
                  <span className="journey-pill-reps">
                    {step.repsDone}/{step.repsRequired}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
