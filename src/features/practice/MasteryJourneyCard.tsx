import { useState } from 'react'
import {
  MASTERY_TIER_LABEL,
  hasMasteryPlanProgress,
  isMasteryStepUnlocked,
  masteryProgressFraction,
  masteryStepLabel,
  type MasteryPlan,
  type MasteryStepKind,
  type MasteryTier,
  type MasteryTrend,
  type SongMasteryAnalysis,
} from '../../music/masteryAnalysis'
import type { SongPlan } from '../../music/sections'

const TIER_ICON: Record<MasteryTier, string> = {
  mastered: '✓',
  growing: '↗',
  shaky: '~',
  'needs-work': '!',
}

const TREND_LABEL: Record<MasteryTrend, string> = {
  improving: 'Improving',
  slipping: 'Slipping',
  steady: 'Steady',
  new: 'New',
}

const STEP_TAG: Record<MasteryStepKind, string | null> = {
  isolate: 'slow',
  stitch: 'stitch',
  transition: 'transition',
  'tuning-focus': 'tuning',
  reinforce: 'refresh',
  'full-song': null,
}

function formatMeasureRange(range: readonly [number, number]): string {
  return range[0] === range[1] ? `Measure ${range[0] + 1}` : `Measures ${range[0] + 1}–${range[1] + 1}`
}

export interface MasteryJourneyCardProps {
  analysis: SongMasteryAnalysis
  masteryPlan: MasteryPlan
  plan: SongPlan
  selectedStepIndex: number
  hasNewerData: boolean
  coachNote?: string
  onSelectStep(stepIndex: number): void
  onRefreshPlan(): void
  onPracticeSection(sectionIndex: number): void
}

export function MasteryJourneyCard({
  analysis,
  masteryPlan,
  plan,
  selectedStepIndex,
  hasNewerData,
  coachNote,
  onSelectStep,
  onRefreshPlan,
  onPracticeSection,
}: MasteryJourneyCardProps) {
  const [inspectedSection, setInspectedSection] = useState<number | null>(null)
  const progressPct = Math.round(masteryProgressFraction(masteryPlan) * 100)
  const showStaleBanner = hasNewerData && hasMasteryPlanProgress(masteryPlan)
  const trimmedCoachNote = coachNote?.trim()
  const hasFullRuns = analysis.fullSongRunCount > 0
  const inspected =
    hasFullRuns && inspectedSection !== null
      ? (analysis.sections.find((s) => s.sectionIndex === inspectedSection) ?? null)
      : null

  return (
    <section className="card practice-journey" aria-label="Mastery plan">
      <div className="journey-top">
        <div className="journey-summary">
          <strong>{analysis.allMastered ? '🏆 Song Mastered!' : 'Mastery plan'}</strong>
          <span className="journey-meta">
            {hasFullRuns
              ? `${analysis.masteredCount} of ${analysis.totalSections} sections mastered · ${analysis.fullSongRunCount} full-song runs`
              : 'Focus plan · set by parent'}
          </span>
        </div>
      </div>

      {trimmedCoachNote && (
        <p className="mastery-coach-note" role="note">
          <span aria-hidden>📝</span> Coach note: {trimmedCoachNote}
        </p>
      )}

      {showStaleBanner && (
        <div className="mastery-stale-banner" role="status">
          <span>New practice data ready</span>
          <button type="button" className="secondary" onClick={onRefreshPlan}>
            🔄 Update plan
          </button>
        </div>
      )}

      {hasFullRuns && (
        <>
          <ol className="mastery-map" role="list" aria-label="Section health map">
            {analysis.sections.map((sec) => {
              const isInspected = inspectedSection === sec.sectionIndex
              const unplayed = sec.fullSongRuns === 0
              return (
                <li key={sec.sectionIndex}>
                  <button
                    type="button"
                    className={`mastery-tile ${unplayed ? 'is-unplayed' : `is-${sec.tier}`}${isInspected ? ' is-inspected' : ''}`}
                    aria-pressed={isInspected}
                    onClick={() =>
                      setInspectedSection((prev) => (prev === sec.sectionIndex ? null : sec.sectionIndex))
                    }
                  >
                    <span className="mastery-tile-icon" aria-hidden>
                      {unplayed ? '—' : TIER_ICON[sec.tier]}
                    </span>
                    <span className="mastery-tile-label">{sec.label}</span>{' '}
                    <small className="mastery-tile-tier">
                      {unplayed ? 'Not played yet' : MASTERY_TIER_LABEL[sec.tier]}
                    </small>
                  </button>
                </li>
              )
            })}
          </ol>

          {inspected && (
            <div className="mastery-inspector" aria-label={`${inspected.label} details`}>
              <div className="mastery-inspector-head">
                <strong>
                  {inspected.label} · {formatMeasureRange(inspected.measureRange)}
                </strong>
                <span className="mastery-inspector-badges">
                  <span
                    className={`mastery-tier-badge ${inspected.fullSongRuns === 0 ? 'is-unplayed' : `is-${inspected.tier}`}`}
                  >
                    {inspected.fullSongRuns === 0 ? 'Not played yet' : MASTERY_TIER_LABEL[inspected.tier]}
                  </span>
                  {inspected.fullSongRuns > 0 && (
                    <span className="mastery-trend-badge">{TREND_LABEL[inspected.trend]}</span>
                  )}
                </span>
              </div>
              <div className="mastery-inspector-metrics">
                <span>
                  Full song:{' '}
                  {inspected.fullSongRuns === 0
                    ? 'Not played yet'
                    : `${Math.round(inspected.fullSongHealth * 100)}%`}
                </span>
                {inspected.drillRuns > 0 && inspected.drillHealth !== null && (
                  <span>
                    Drills: {Math.round(inspected.drillHealth * 100)}% ({inspected.drillRuns}{' '}
                    {inspected.drillRuns === 1 ? 'run' : 'runs'})
                  </span>
                )}
              </div>
              <p className="mastery-inspector-summary">{inspected.summary}</p>
              <button
                type="button"
                className="secondary"
                onClick={() => onPracticeSection(inspected.sectionIndex)}
              >
                Practice {inspected.label}
              </button>
            </div>
          )}
        </>
      )}

      <progress
        className="journey-progress"
        value={progressPct}
        max={100}
        aria-label="Overall mastery plan progress"
      />

      <ol className="journey-sections" role="list" aria-label="Mastery steps">
        {masteryPlan.steps.map((step, idx) => {
          const unlocked = isMasteryStepUnlocked(masteryPlan, idx)
          const state = step.completed ? 'done' : unlocked ? 'current' : 'locked'
          const isSelected = idx === selectedStepIndex
          const label = masteryStepLabel(step, plan)
          const tag = STEP_TAG[step.kind]
          const showPartialReps = !step.completed && step.repsDone > 0
          const nextStep = masteryPlan.steps[idx + 1]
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
                {step.pinned && (
                  <>
                    {' '}
                    <span className="polish-step-tag is-pinned">pinned</span>
                  </>
                )}
                {tag && (
                  <>
                    {' '}
                    <span className="polish-step-tag">{tag}</span>
                  </>
                )}
                {showPartialReps && (
                  <>
                    {' '}
                    <span className="journey-pill-reps">
                      {step.repsDone}/{step.repsRequired}
                    </span>
                  </>
                )}
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
