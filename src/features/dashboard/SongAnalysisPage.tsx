import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Fingerboard, type FingerMark } from '../../components/Fingerboard'
import { Staff } from '../../components/Staff'
import {
  MASTERY_COACH_NOTE_MAX_LEN,
  MASTERY_MAX_PRIORITY_SPOTS,
  MASTERY_TIER_LABEL,
  buildMasteryPlan,
  hasActiveParentPins,
  masteryStepLabel,
  type MasteryStepKind,
  type ParentFocus,
  type ParentSectionPin,
  type ParentStrategyOverride,
} from '../../music/masteryAnalysis'
import type { PracticeMode } from '../../music/results'
import { buildSongPlan, type SongPlan } from '../../music/sections'
import { playableNotes, type Song } from '../../music/song'
import { useAllSongs } from '../../songs/useSongs'
import type { SongProgress } from '../../store/db'
import {
  applyParentFocus,
  clearParentFocus,
  saveSongProgress,
  useSongProgress,
} from '../../store/songProgress'
import { useSongAttempts } from '../../store/stats'
import { intonationSentence, missedNoteLabel } from './advice'
import {
  buildSongDiagnostics,
  type FullSongRunPoint,
  type SongDiagnostics,
  type SongTroubleNote,
} from './songAnalysisView'

const STRATEGY_OPTIONS: readonly { value: ParentStrategyOverride; label: string; minStages: number }[] = [
  { value: 'auto', label: 'Auto', minStages: 2 },
  { value: 'wrong-notes', label: 'Slow isolation', minStages: 2 },
  { value: 'transition', label: 'Transition focus', minStages: 3 },
  { value: 'intonation', label: 'Tuning focus', minStages: 2 },
  { value: 'reinforce', label: 'Reinforce', minStages: 2 },
]

const STEP_KIND_LABEL: Record<MasteryStepKind, string> = {
  isolate: 'Slow isolation',
  stitch: 'Stitch',
  transition: 'Transition',
  'tuning-focus': 'Tuning focus',
  reinforce: 'Reinforce',
  'full-song': 'Full song',
}

const MODE_LABEL: Record<PracticeMode, string> = {
  wait: 'Wait',
  'play-through': 'Play-through',
  loop: 'Loop',
}

function formatPct(value: number): string {
  return `${Math.round(value * 100)}%`
}

function formatMeasureSpan(range: readonly [number, number]): string {
  return range[0] === range[1] ? `M${range[0] + 1}` : `M${range[0] + 1}–M${range[1] + 1}`
}

function formatDuration(durationMs: number): string {
  const totalSec = Math.max(0, Math.round(durationMs / 1000))
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  return min > 0 ? `${min}:${String(sec).padStart(2, '0')}` : `${sec}s`
}

function formatRunDate(startedAt: number): string {
  const date = new Date(startedAt)
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function formatTroubleBreakdown(note: SongTroubleNote): string {
  const parts: string[] = []
  if (note.wrong > 0) parts.push(`${note.wrong} wrong`)
  if (note.missed > 0) parts.push(`${note.missed} missed`)
  if (note.hesitations > 0) parts.push(`${note.hesitations} hesitant`)
  return parts.join(', ')
}

type StatusMessage = { tone: 'ok' | 'error'; text: string }

function samePinnedSections(
  a: readonly ParentSectionPin[],
  b: readonly ParentSectionPin[],
): boolean {
  if (a.length !== b.length) return false
  return a.every(
    (pin, idx) => pin.sectionIndex === b[idx].sectionIndex && pin.strategy === b[idx].strategy,
  )
}

function buildNormalizedDraft(
  pins: readonly ParentSectionPin[],
  coachNote: string,
  updatedAt: number,
): ParentFocus | undefined {
  const seen = new Set<number>()
  const pinnedSections: ParentSectionPin[] = []
  for (const pin of pins) {
    if (seen.has(pin.sectionIndex)) continue
    seen.add(pin.sectionIndex)
    pinnedSections.push({ sectionIndex: pin.sectionIndex, strategy: pin.strategy })
    if (pinnedSections.length >= MASTERY_MAX_PRIORITY_SPOTS) break
  }
  const trimmed = coachNote.trim().slice(0, MASTERY_COACH_NOTE_MAX_LEN).trimEnd()
  if (pinnedSections.length === 0 && trimmed.length === 0) return undefined
  return {
    pinnedSections,
    ...(trimmed.length > 0 ? { coachNote: trimmed } : {}),
    updatedAt,
  }
}

export default function SongAnalysisPage() {
  const { id } = useParams()
  const songs = useAllSongs()

  if (!songs) {
    return <p className="parent-loading">Loading song analysis…</p>
  }

  const song = songs.find((item) => item.id === id)
  if (!song) {
    return (
      <section className="card analysis-missing">
        <h1>Song not found</h1>
        <p className="parent-muted">This song is no longer in the library.</p>
        <Link className="parent-add" to="/parent/songs">
          ← Back to songs
        </Link>
      </section>
    )
  }

  return <SongAnalysisLoaded key={song.id} song={song} />
}

function SongAnalysisLoaded({ song }: { song: Song }) {
  const plan = useMemo(() => buildSongPlan(song), [song])
  const noteCount = useMemo(() => playableNotes(song).length, [song])
  const attempts = useSongAttempts(song.id)
  const progress = useSongProgress(song.id, plan)
  const diagnostics = useMemo(
    () => (attempts !== undefined ? buildSongDiagnostics(song, plan, attempts) : null),
    [song, plan, attempts],
  )
  const [zoomedSectionIndex, setZoomedSectionIndex] = useState<number | null>(null)
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null)

  if (attempts === undefined || progress === undefined || diagnostics === null) {
    return (
      <>
        <h1>{song.title}</h1>
        <p className="parent-loading">Loading song analysis…</p>
      </>
    )
  }

  const activeZoomIndex =
    zoomedSectionIndex !== null && plan.stages[0]?.sections[zoomedSectionIndex]
      ? zoomedSectionIndex
      : null

  return (
    <SongAnalysisBody
      key={`${song.id}:${plan.structureKey}:${progress.parentFocus?.updatedAt ?? 0}`}
      song={song}
      plan={plan}
      noteCount={noteCount}
      progress={progress}
      diagnostics={diagnostics}
      zoomedSectionIndex={activeZoomIndex}
      onToggleZoom={(idx) => setZoomedSectionIndex((prev) => (prev === idx ? null : idx))}
      onClearZoom={() => setZoomedSectionIndex(null)}
      statusMessage={statusMessage}
      onStatus={setStatusMessage}
    />
  )
}

interface SongAnalysisBodyProps {
  song: Song
  plan: SongPlan
  noteCount: number
  progress: SongProgress
  diagnostics: SongDiagnostics
  zoomedSectionIndex: number | null
  onToggleZoom: (sectionIndex: number) => void
  onClearZoom: () => void
  statusMessage: StatusMessage | null
  onStatus: (message: StatusMessage | null) => void
}

function SongAnalysisBody({
  song,
  plan,
  noteCount,
  progress,
  diagnostics,
  zoomedSectionIndex,
  onToggleZoom,
  onClearZoom,
  statusMessage,
  onStatus,
}: SongAnalysisBodyProps) {
  const [draftPins, setDraftPins] = useState<ParentSectionPin[]>(
    () => progress.parentFocus?.pinnedSections ?? [],
  )
  const [draftCoachNote, setDraftCoachNote] = useState<string>(
    () => progress.parentFocus?.coachNote ?? '',
  )
  const [saving, setSaving] = useState(false)

  const isMultiStage = plan.stages.length > 1
  const sourceMode: 'wait' | 'play-through' =
    progress.masteryPlan?.sourceMode ??
    (diagnostics.fullSongRuns.at(-1)?.mode === 'play-through' ? 'play-through' : 'wait')

  const draftFocus = useMemo(
    () => buildNormalizedDraft(draftPins, draftCoachNote, 0),
    [draftPins, draftCoachNote],
  )

  const previewPlan = useMemo(
    () =>
      buildMasteryPlan(song, plan, diagnostics.analysis, {
        now: 0,
        sourceMode,
        parentFocus: draftFocus,
      }),
    [song, plan, diagnostics.analysis, sourceMode, draftFocus],
  )

  const strategyOptions = useMemo(
    () => STRATEGY_OPTIONS.filter((option) => plan.stages.length >= option.minStages),
    [plan.stages.length],
  )

  const pinRankBySection = useMemo(() => {
    const map = new Map<number, { rank: number; strategy: ParentStrategyOverride }>()
    draftPins.forEach((pin, idx) => map.set(pin.sectionIndex, { rank: idx, strategy: pin.strategy }))
    return map
  }, [draftPins])

  const atPinLimit = draftPins.length >= MASTERY_MAX_PRIORITY_SPOTS
  const hasFullRuns = diagnostics.fullSongRuns.length > 0
  const zoomedStage0 =
    zoomedSectionIndex !== null ? (plan.stages[0]?.sections[zoomedSectionIndex] ?? null) : null

  const troubleMarks = useMemo<FingerMark[]>(() => {
    const seen = new Set<string>()
    const marks: FingerMark[] = []
    for (const note of diagnostics.troubleNotes) {
      const item = missedNoteLabel({ midi: note.midi, wrong: note.wrong, missed: note.missed })
      if (!item.placement) continue
      const key = `${item.placement.string}:${item.placement.spot}`
      if (seen.has(key)) continue
      seen.add(key)
      marks.push({
        string: item.placement.string,
        spot: item.placement.spot,
        tone: note.wrong + note.missed > 0 ? 'oops' : 'hint',
        label: item.name,
      })
    }
    return marks
  }, [diagnostics.troubleNotes])

  function handleTogglePin(sectionIndex: number) {
    onStatus(null)
    setDraftPins((prev) => {
      if (prev.some((pin) => pin.sectionIndex === sectionIndex)) {
        return prev.filter((pin) => pin.sectionIndex !== sectionIndex)
      }
      if (prev.length >= MASTERY_MAX_PRIORITY_SPOTS) return prev
      return [...prev, { sectionIndex, strategy: 'auto' }]
    })
  }

  function handleStrategyChange(sectionIndex: number, strategy: ParentStrategyOverride) {
    onStatus(null)
    setDraftPins((prev) =>
      prev.map((pin) => (pin.sectionIndex === sectionIndex ? { ...pin, strategy } : pin)),
    )
  }

  async function handleApply() {
    const now = Date.now()
    const normalizedDraft = buildNormalizedDraft(draftPins, draftCoachNote, now)
    if (!normalizedDraft && !progress.parentFocus) return
    setSaving(true)
    try {
      const pinsUnchanged = samePinnedSections(
        normalizedDraft?.pinnedSections ?? [],
        progress.parentFocus?.pinnedSections ?? [],
      )
      const nextPlan =
        pinsUnchanged && progress.masteryPlan !== undefined
          ? progress.masteryPlan
          : (buildMasteryPlan(song, plan, diagnostics.analysis, {
              now,
              sourceMode,
              parentFocus: normalizedDraft,
            }) ?? undefined)
      if (!normalizedDraft) {
        const nextProgress = clearParentFocus(progress, nextPlan, now)
        await saveSongProgress(nextProgress)
        onStatus({ tone: 'ok', text: 'Reset to automatic practice plan.' })
        return
      }
      const nextProgress = applyParentFocus(progress, normalizedDraft, nextPlan, now)
      await saveSongProgress(nextProgress)
      onStatus({ tone: 'ok', text: 'Mastery plan updated!' })
    } catch {
      onStatus({ tone: 'error', text: 'Could not save changes. Try again.' })
    } finally {
      setSaving(false)
    }
  }

  async function handleReset() {
    setSaving(true)
    try {
      const now = Date.now()
      const autoPlan = buildMasteryPlan(song, plan, diagnostics.analysis, {
        now,
        sourceMode,
      })
      const nextProgress = clearParentFocus(progress, autoPlan ?? undefined, now)
      await saveSongProgress(nextProgress)
      setDraftPins([])
      setDraftCoachNote('')
      onStatus({ tone: 'ok', text: 'Reset to automatic practice plan.' })
    } catch {
      onStatus({ tone: 'error', text: 'Could not reset plan. Try again.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="analysis">
      <header className="analysis-head">
        <div>
          <Link className="analysis-back" to="/parent/songs">
            ← Songs
          </Link>
          <h1>{song.title}</h1>
          <p className="parent-muted analysis-subtitle">
            {song.composer ? `${song.composer} · ` : ''}
            Key of {song.key} · {song.timeSignature[0]}/{song.timeSignature[1]} ·{' '}
            {song.measures.length} measures · {noteCount} notes
          </p>
        </div>
        <Link className="parent-add" to={`/songs/${encodeURIComponent(song.id)}`}>
          Open in practice →
        </Link>
      </header>

      <section className="card analysis-metrics" aria-label="Song summary metrics">
        <div>
          <span className="analysis-metric-label">Full-song runs</span>
          <strong>{diagnostics.stats.attempts}</strong>
        </div>
        <div>
          <span className="analysis-metric-label">Best accuracy</span>
          <strong>{diagnostics.stats.best !== null ? formatPct(diagnostics.stats.best) : '—'}</strong>
        </div>
        <div>
          <span className="analysis-metric-label">Latest accuracy</span>
          <strong>
            {diagnostics.stats.recent !== null ? formatPct(diagnostics.stats.recent) : '—'}
          </strong>
        </div>
        <div>
          <span className="analysis-metric-label">Overall health</span>
          <strong>
            {hasFullRuns ? formatPct(diagnostics.analysis.overallHealth) : 'Not played yet'}
          </strong>
        </div>
        <div>
          <span className="analysis-metric-label">Mastered parts</span>
          <strong>
            {hasFullRuns
              ? `${diagnostics.analysis.masteredCount} of ${diagnostics.analysis.totalSections}`
              : '—'}
          </strong>
        </div>
      </section>

      <section className="card" aria-label="Run history">
        <h2>Run history</h2>
        <RunHistoryContent
          runs={diagnostics.fullSongRuns}
          totalRuns={diagnostics.stats.attempts}
        />
      </section>

      <section className="card" aria-label="Annotated staff">
        <div className="analysis-card-head">
          <h2>
            {zoomedStage0
              ? `Annotated staff — ${zoomedStage0.label} (${formatMeasureSpan(zoomedStage0.measureRange)})`
              : 'Annotated staff'}
          </h2>
          {zoomedStage0 && (
            <button type="button" className="secondary" onClick={onClearZoom}>
              Show full song
            </button>
          )}
        </div>
        <div className="analysis-staff">
          <Staff
            song={song}
            measureRange={zoomedStage0?.measureRange}
            noteRange={zoomedStage0 ? [zoomedStage0.startIndex, zoomedStage0.endIndex] : undefined}
            verdicts={hasFullRuns ? diagnostics.latestFullVerdicts : undefined}
            showFingerings
            showNoteNames
          />
        </div>
        <p className="parent-muted analysis-caption">
          {hasFullRuns
            ? 'Colors show the latest full-song run. Click any part in Section Breakdown to zoom in.'
            : 'No full-song runs yet. Click any part below to zoom in on its notes.'}
        </p>
      </section>

      <section className="card" aria-label="Section breakdown">
        <div className="analysis-card-head">
          <h2>Section breakdown</h2>
          {isMultiStage && (
            <span className="parent-muted">
              {draftPins.length}/{MASTERY_MAX_PRIORITY_SPOTS} parts pinned
            </span>
          )}
        </div>
        {!isMultiStage ? (
          <p className="parent-empty">
            This song is too short for section plans and strategy pinning.
          </p>
        ) : (
          <div className="analysis-table-wrap">
            <table className="parent-table analysis-section-table" aria-label="Section breakdown">
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Measures</th>
                  <th>Status</th>
                  <th>Full-song</th>
                  <th>Drills</th>
                  <th>Summary</th>
                  <th>Pin</th>
                  <th>Strategy</th>
                </tr>
              </thead>
              <tbody>
                {diagnostics.analysis.sections.map((sec) => {
                  const unplayed = sec.fullSongRuns === 0
                  const isZoomed = zoomedSectionIndex === sec.sectionIndex
                  const pinInfo = pinRankBySection.get(sec.sectionIndex)
                  const isPinned = pinInfo !== undefined
                  return (
                    <tr
                      key={sec.sectionIndex}
                      className={isZoomed ? 'is-zoomed' : undefined}
                      onClick={() => onToggleZoom(sec.sectionIndex)}
                    >
                      <td>
                        <button
                          type="button"
                          className="analysis-part-btn"
                          aria-pressed={isZoomed}
                          onClick={(event) => {
                            event.stopPropagation()
                            onToggleZoom(sec.sectionIndex)
                          }}
                        >
                          {sec.label}
                        </button>
                      </td>
                      <td>{formatMeasureSpan(sec.measureRange)}</td>
                      <td>
                        <span
                          className={`analysis-tier ${unplayed ? 'is-unplayed' : `is-${sec.tier}`}`}
                        >
                          {unplayed ? 'Not played yet' : MASTERY_TIER_LABEL[sec.tier]}
                        </span>
                      </td>
                      <td>{unplayed ? '—' : formatPct(sec.fullSongHealth)}</td>
                      <td>
                        {sec.drillRuns > 0 && sec.drillHealth !== null
                          ? `${formatPct(sec.drillHealth)} (${sec.drillRuns})`
                          : '—'}
                      </td>
                      <td className="parent-muted">
                        {unplayed ? 'No full-song runs yet' : sec.summary}
                      </td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <button
                          type="button"
                          className={isPinned ? 'analysis-pin-btn is-pinned' : 'secondary analysis-pin-btn'}
                          aria-pressed={isPinned}
                          aria-label={isPinned ? `Unpin ${sec.label}` : `Pin ${sec.label}`}
                          disabled={!isPinned && atPinLimit}
                          onClick={() => handleTogglePin(sec.sectionIndex)}
                        >
                          {isPinned ? `Pinned #${pinInfo.rank + 1}` : 'Pin'}
                        </button>
                      </td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <select
                          aria-label={`Strategy for ${sec.label}`}
                          value={pinInfo?.strategy ?? 'auto'}
                          disabled={!isPinned}
                          onChange={(event) =>
                            handleStrategyChange(
                              sec.sectionIndex,
                              event.target.value as ParentStrategyOverride,
                            )
                          }
                        >
                          {strategyOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" aria-label="Practice strategy">
        <div className="analysis-card-head">
          <h2>Practice strategy</h2>
          {isMultiStage && (
            <span className="parent-muted">
              {hasActiveParentPins(draftFocus)
                ? 'Steered by parent pins'
                : diagnostics.analysis.unlocked
                  ? 'Automatic from practice history'
                  : 'Waiting for 2 full-song runs'}
            </span>
          )}
        </div>
        {!isMultiStage ? (
          <p className="parent-empty">
            This song is too short for section-by-section mastery plans. Practice the full song
            directly.
          </p>
        ) : (
          <>
            {previewPlan === null ? (
              <p className="parent-empty">
                Play at least 2 full-song runs to unlock an automatic mastery plan, or pin up to{' '}
                {MASTERY_MAX_PRIORITY_SPOTS} parts above to steer practice right away.
              </p>
            ) : (
              <ol className="analysis-strategy-list">
                {previewPlan.steps.map((step, idx) => (
                  <li key={`${step.kind}:${step.stageIndex}:${step.sectionIndex}:${idx}`}>
                    <div className="analysis-strategy-top">
                      <strong>{masteryStepLabel(step, plan)}</strong>
                      <span className={`analysis-badge ${step.pinned ? 'is-pinned' : 'is-auto'}`}>
                        {step.pinned ? 'Pinned' : 'Auto'}
                      </span>
                      <span className="analysis-badge is-kind">{STEP_KIND_LABEL[step.kind]}</span>
                      <span className="parent-muted">
                        {step.repsRequired} {step.repsRequired === 1 ? 'rep' : 'reps'}
                      </span>
                    </div>
                    <p className="parent-muted analysis-step-reason">{step.reason}</p>
                    {step.tuningCue && (
                      <p className="analysis-tuning-cue">{step.tuningCue}</p>
                    )}
                  </li>
                ))}
              </ol>
            )}

            <div className="analysis-pin-controls">
              <div className="analysis-coach-field">
                <label className="parent-field" htmlFor="analysis-coach-note">
                  Coach note (shown on kid&apos;s Mastery card)
                </label>
                <div className="analysis-coach-row">
                  <input
                    id="analysis-coach-note"
                    type="text"
                    maxLength={MASTERY_COACH_NOTE_MAX_LEN}
                    value={draftCoachNote}
                    onChange={(event) => {
                      onStatus(null)
                      setDraftCoachNote(event.target.value)
                    }}
                    placeholder="e.g. Keep your wrist relaxed on Part 2"
                  />
                  <span className="parent-muted analysis-char-count">
                    {draftCoachNote.length}/{MASTERY_COACH_NOTE_MAX_LEN}
                  </span>
                </div>
              </div>
              <div className="analysis-actions">
                <button
                  type="button"
                  disabled={saving || (!draftFocus && !progress.parentFocus)}
                  onClick={() => void handleApply()}
                >
                  Apply to Mastery plan
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={saving}
                  onClick={() => void handleReset()}
                >
                  Reset to automatic
                </button>
              </div>
              {statusMessage && (
                <p
                  className={
                    statusMessage.tone === 'error' ? 'analysis-status is-error' : 'analysis-status'
                  }
                  role={statusMessage.tone === 'error' ? 'alert' : 'status'}
                >
                  {statusMessage.text}
                </p>
              )}
            </div>
          </>
        )}
      </section>

      <div className="analysis-bottom-grid">
        <section className="card" aria-label="Trouble notes">
          <h2>Trouble notes</h2>
          {diagnostics.troubleNotes.length === 0 ? (
            <p className="parent-empty">No trouble notes recorded yet for this song.</p>
          ) : (
            <>
              {troubleMarks.length > 0 && <Fingerboard size="md" marks={troubleMarks} />}
              <ul className="parent-list">
                {diagnostics.troubleNotes.map((note) => {
                  const item = missedNoteLabel({
                    midi: note.midi,
                    wrong: note.wrong,
                    missed: note.missed,
                  })
                  return (
                    <li key={note.midi}>
                      <strong>{item.name}</strong>
                      <span>{item.where}</span>
                      <span className="parent-muted">{formatTroubleBreakdown(note)}</span>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </section>

        <section className="card" aria-label="Song intonation">
          <h2>Song intonation</h2>
          {diagnostics.intonationSpots.length === 0 ? (
            <p className="parent-empty">
              No intonation drift trends yet. At least 3 readings at 8¢ or more are needed.
            </p>
          ) : (
            <ul className="parent-list analysis-intonation-list">
              {diagnostics.intonationSpots.map((spot) => (
                <li key={`${spot.string}:${spot.spot}`}>
                  <span>{intonationSentence(spot)}</span>
                  <span className="parent-muted">({spot.count} samples)</span>
                  {spot.isOpen && <span className="analysis-badge is-open">Open string</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function RunHistoryContent({
  runs,
  totalRuns,
}: {
  runs: readonly FullSongRunPoint[]
  totalRuns: number
}) {
  if (runs.length === 0) {
    return (
      <p className="parent-empty">
        No full-song runs yet. Play the full song in practice to see accuracy trends here.
      </p>
    )
  }

  const width = 360
  const height = 110
  const padLeft = 38
  const padRight = 16
  const padY = 14
  const plotW = width - padLeft - padRight
  const plotH = height - padY * 2
  const offset = Math.max(0, totalRuns - runs.length)
  const points = runs.map((run, idx) => {
    const x = runs.length > 1 ? padLeft + (idx / (runs.length - 1)) * plotW : padLeft + plotW / 2
    const y = padY + (1 - Math.max(0, Math.min(1, run.accuracy))) * plotH
    return { x, y, run, number: offset + idx + 1 }
  })
  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const newestFirst = [...runs].map((run, idx) => ({ run, number: offset + idx + 1 })).reverse()

  return (
    <>
      {runs.length >= 2 && (
        <svg
          className="analysis-sparkline"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Full-song accuracy over time"
        >
          <line className="spark-grid" x1={padLeft} y1={padY} x2={width - padRight} y2={padY} />
          <line
            className="spark-grid"
            x1={padLeft}
            y1={padY + plotH / 2}
            x2={width - padRight}
            y2={padY + plotH / 2}
          />
          <line
            className="spark-grid"
            x1={padLeft}
            y1={padY + plotH}
            x2={width - padRight}
            y2={padY + plotH}
          />
          <text className="spark-label" x={padLeft - 6} y={padY + 4}>
            100%
          </text>
          <text className="spark-label" x={padLeft - 6} y={padY + plotH / 2 + 4}>
            50%
          </text>
          <text className="spark-label" x={padLeft - 6} y={padY + plotH + 4}>
            0%
          </text>
          <polyline className="spark-line" points={polyline} />
          {points.map((p) => (
            <circle
              key={`${p.run.startedAt}-${p.number}`}
              className="spark-dot"
              cx={p.x}
              cy={p.y}
              r={4}
            >
              <title>
                Run {p.number}: {formatPct(p.run.accuracy)} ({formatRunDate(p.run.startedAt)})
              </title>
            </circle>
          ))}
        </svg>
      )}
      <div className="analysis-table-wrap">
        <table className="parent-table" aria-label="Full-song run history">
          <thead>
            <tr>
              <th>Run</th>
              <th>Date</th>
              <th>Mode</th>
              <th>Accuracy</th>
              <th>Smoothness</th>
              <th>Rough parts</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {newestFirst.map(({ run, number }) => (
              <tr key={`${run.startedAt}-${number}`}>
                <td>#{number}</td>
                <td>{formatRunDate(run.startedAt)}</td>
                <td>{MODE_LABEL[run.mode]}</td>
                <td>{formatPct(run.accuracy)}</td>
                <td>{formatPct(run.smoothness)}</td>
                <td>{run.roughSectionCount}</td>
                <td>{formatDuration(run.durationMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
