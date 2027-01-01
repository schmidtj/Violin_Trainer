import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { playMelody, type Playback } from '../../audio/synth'
import type { DetectedNote } from '../../audio/types'
import type { ListenerStatus } from '../../audio/useListener'
import { Fingerboard, type FingerMark } from '../../components/Fingerboard'
import { Staff } from '../../components/Staff'
import { TuningMeter } from '../../components/TuningMeter'
import type { NoteResult, NoteVerdict } from '../../music/results'
import {
  buildSongPlan,
  shortSectionForMeasure,
  shortSectionForNote,
  type SongPlan,
} from '../../music/sections'
import type { SkillId } from '../../music/skills'
import { playableNotes, type PlayableNote, type Song } from '../../music/song'
import {
  advancePolishRep,
  buildPolishRound,
  checkPolishRep,
  findPolishStepForMeasure,
  isPolishStepUnlocked,
  polishStepLabel,
  remainingPolishDrillSteps,
  savePolishPartialReps,
  type PolishRound,
} from '../../music/songAnalysis'
import { BUILTIN_SONGS } from '../../songs/library'
import { useAllSongs } from '../../songs/useSongs'
import type { SongAttempt, SongProgress } from '../../store/db'
import { recordSession, recordSongAttempt } from '../../store/history'
import { useProfile } from '../../store/profile'
import { checkAndApplyUnlocks } from '../../store/progression'
import {
  advanceSongProgress,
  dismissPolishRound,
  overallProgressFraction,
  resetSongProgress,
  saveSongProgress,
  sectionStatus,
  stageStatus,
  useSongProgress,
} from '../../store/songProgress'
import { Celebration } from '../shared/Celebration'
import { SimPanel } from '../shared/SimPanel'
import { useNoteInput } from '../shared/useNoteInput'
import { coach, targetPlacement, targetWords } from './coaching'
import { PolishJourneyCard } from './PolishJourneyCard'
import {
  activePolishStep,
  activeSection,
  activeStage,
  attemptFrom,
  initPractice,
  isCleanRep,
  phaseReducer,
  practiceNotes,
  practiceReducer,
  repMilestoneText,
  type MicTrouble,
  type Phase,
  type PolishOffer,
  type Setup,
} from './practiceState'
import { ResultsCard, StarRow } from './ResultsCard'
import './practice.css'

export default function PracticePage() {
  const { songId } = useParams()
  const songs = useAllSongs()
  const profile = useProfile()
  if (!songs || !profile) return <p className="practice-wait">Getting your music ready…</p>
  const song = songs.find((s) => s.id === songId)
  if (!song) {
    return (
      <div className="card practice-missing">
        <h1>Hmm, I can't find that song.</h1>
        <Link to="/songs" className="practice-back">
          ← Pick a song
        </Link>
      </div>
    )
  }
  return <SongPracticeLoader key={song.id} song={song} centsTolerance={profile.centsTolerance} />
}

function SongPracticeLoader({ song, centsTolerance }: { song: Song; centsTolerance: number }) {
  const plan = useMemo(() => buildSongPlan(song), [song])
  const progress = useSongProgress(song.id, plan)
  if (!progress) return <p className="practice-wait">Getting your music ready…</p>
  return (
    <SongPractice
      key={`${song.id}:${plan.structureKey}`}
      song={song}
      plan={plan}
      initialProgress={progress}
      centsTolerance={centsTolerance}
    />
  )
}

async function saveAttempt(attempt: SongAttempt): Promise<SkillId | null> {
  await recordSongAttempt(attempt)
  await recordSession({
    kind: 'song',
    startedAt: attempt.startedAt,
    endedAt: attempt.startedAt + attempt.durationMs,
    detail: attempt.songId,
    score: attempt.accuracy,
  })
  return checkAndApplyUnlocks(BUILTIN_SONGS)
}

function buildPolishOffer(round: PolishRound, plan: SongPlan): PolishOffer {
  const spots = round.steps.flatMap((step, stepIndex) => {
    if (step.kind !== 'isolate') return []
    const section = plan.stages[step.stageIndex]?.sections[step.sectionIndex]
    const measure = step.troubleMeasures[0] ?? section?.measureRange[0] ?? 0
    return [{ stepIndex, label: polishStepLabel(step, plan), measure }]
  })
  return {
    roundNumber: round.roundNumber,
    spotCount: spots.length,
    totalRoughCount: round.sourceRoughCount,
    ...(round.previousRoughCount !== undefined ? { previousRoughCount: round.previousRoughCount } : {}),
    spots,
  }
}

function SongPractice({
  song,
  plan,
  initialProgress,
  centsTolerance,
}: {
  song: Song
  plan: SongPlan
  initialProgress: SongProgress
  centsTolerance: number
}) {
  const allNotes = useMemo(() => playableNotes(song), [song])
  const [progress, setProgress] = useState<SongProgress>(initialProgress)
  const [practice, send] = useReducer(practiceReducer, undefined, () => {
    if (initialProgress.polishRound && !initialProgress.polishRound.completed) {
      return initPractice(
        allNotes,
        plan,
        { mode: 'polish', stepIndex: initialProgress.polishRound.currentStepIndex },
        centsTolerance,
        initialProgress.polishRound,
      )
    }
    const initialSetup: Setup =
      plan.stages.length > 0
        ? { mode: 'guided', stageIndex: initialProgress.stageIndex, sectionIndex: initialProgress.sectionIndex }
        : { mode: 'play-through' }
    return initPractice(allNotes, plan, initialSetup, centsTolerance)
  })
  const [phase, go] = useReducer(phaseReducer, { name: 'idle' })
  const [slow, setSlow] = useState(false)
  const [unlocked, setUnlocked] = useState<SkillId | null>(null)
  const [heldNote, setHeldNote] = useState<DetectedNote | null>(null)
  const playback = useRef<Playback | null>(null)
  const lastPartialResultsRef = useRef<readonly NoteResult[] | null>(null)
  const [params] = useSearchParams()
  const simulating = import.meta.env.DEV && params.has('sim')

  const listening = phase.name === 'listening'
  const input = useNoteInput((e) => {
    if (!listening) return
    if (e.type === 'note-start') setHeldNote(e.note)
    if (e.type === 'note-end') setHeldNote(null)
    if (e.type === 'note-update') return
    send(e)
    const next = practiceReducer(practice, e)
    if (next.follower.status === 'finished') {
      endAttempt(next)
    }
  })
  const { start, stop, status } = input

  useEffect(() => {
    if (listening) void start()
    else stop()
  }, [listening, start, stop])

  useEffect(() => {
    // The sim panel stands in for a violin, so a missing mic shouldn't stop it from being heard.
    if (simulating) return
    if (status === 'denied' || status === 'error') go({ type: 'mic-failed', trouble: status })
  }, [status, simulating])

  useEffect(() => () => playback.current?.stop(), [])

  const { setup, follower } = practice
  const activePolishRound =
    progress.polishRound && !progress.polishRound.completed ? progress.polishRound : undefined
  const showingSongResults = phase.name === 'results' && phase.card.kind === 'song'
  const showingPolishOffer =
    phase.name === 'results' && phase.card.kind === 'song' && phase.card.polishOffer !== undefined
  const effectivePolishRound =
    setup.mode === 'polish'
      ? showingSongResults
        ? practice.polishRound
        : (activePolishRound ?? practice.polishRound)
      : activePolishRound
  const polishStep = activePolishStep(effectivePolishRound, setup)
  const stage = activeStage(plan, setup, effectivePolishRound)
  const section = activeSection(plan, setup, effectivePolishRound)
  const isPolishDrill =
    setup.mode === 'polish' && polishStep !== undefined && polishStep.kind !== 'full-song'
  const isMultiRepSection =
    (setup.mode === 'guided' && stage !== undefined && stage.sections.length > 1) || isPolishDrill
  const isFrontier =
    setup.mode === 'guided' &&
    !progress.completed &&
    setup.stageIndex === progress.stageIndex &&
    setup.sectionIndex === progress.sectionIndex

  function save(attempt: SongAttempt) {
    saveAttempt(attempt)
      .then((skill) => skill && setUnlocked(skill))
      .catch((err: unknown) => console.error('Could not save the attempt', err))
  }

  function persistProgress(next: SongProgress) {
    setProgress(next)
    saveSongProgress(next).catch((err: unknown) => console.error('Could not save song progress', err))
  }

  function endAttempt(currentPractice = practice) {
    if (phase.name !== 'listening') return
    const now = Date.now()
    const currentFollower = currentPractice.follower
    const done = attemptFrom(currentPractice, song.id, phase.repStartedAt, now)
    const currentRound = activePolishRound ?? currentPractice.polishRound
    const currentPolishStep = activePolishStep(currentRound, currentPractice.setup)

    if (currentPractice.setup.mode === 'polish' && currentRound && currentPolishStep && currentPolishStep.kind !== 'full-song') {
      const stepIndex = currentPractice.setup.stepIndex
      const stepLabel = polishStepLabel(currentPolishStep, plan)
      if (currentFollower.status !== 'finished' || !done) {
        if (done) save(done.attempt)
        if (phase.repsDone > 0) {
          if (!currentPolishStep.completed) {
            const updatedRound = savePolishPartialReps(currentRound, stepIndex, phase.repsDone, now)
            persistProgress({ ...progress, polishRound: updatedRound, updatedAt: now })
          }
          go({
            type: 'finished',
            card: {
              kind: 'polish-paused',
              stepIndex,
              stepLabel,
              repsDone: phase.repsDone,
              repsRequired: currentPolishStep.repsRequired,
              ...(currentPolishStep.completed ? { replaying: true } : {}),
            },
          })
        } else {
          go({ type: 'stop' })
        }
        return
      }

      save(done.attempt)

      const check = checkPolishRep(currentPolishStep.kind, currentFollower.results)
      if (!check.passed) {
        go({
          type: 'rep-progress',
          repsDone: phase.repsDone,
          repNote: {
            tone: 'retry',
            text:
              check.reason === 'wrong-note'
                ? 'Almost! Play every note right on the first try.'
                : 'Almost! Play that section once more smoothly.',
          },
          at: now,
        })
        send({ type: 'restart' })
        return
      }

      if (currentPolishStep.completed) {
        // Replaying an already-completed drill: track transient reps in phase state without mutating saved progress.
        const nextRepsDone = phase.repsDone + 1
        if (nextRepsDone < currentPolishStep.repsRequired) {
          go({
            type: 'rep-progress',
            repsDone: nextRepsDone,
            repNote: { tone: 'good', text: repMilestoneText(nextRepsDone, currentPolishStep.repsRequired) },
            at: now,
          })
          send({ type: 'restart' })
          return
        }
        const outcome = advancePolishRep(currentRound, stepIndex, now)
        const nextStepIndex = outcome.kind === 'step-done' ? outcome.nextStepIndex : currentRound.currentStepIndex
        const nextStep = outcome.round.steps[nextStepIndex] ?? currentPolishStep
        go({
          type: 'finished',
          card: {
            kind: 'polish-step-done',
            stepIndex,
            stepKind: currentPolishStep.kind,
            stepLabel,
            nextStepIndex,
            nextStepLabel: polishStepLabel(nextStep, plan),
            nextStepKind: nextStep.kind,
            repsRequired: currentPolishStep.repsRequired,
            stars: done.summary.stars,
          },
        })
        return
      }

      const outcome = advancePolishRep(currentRound, stepIndex, now)
      persistProgress({ ...progress, polishRound: outcome.round, updatedAt: now })
      if (outcome.kind === 'rep') {
        send({ type: 'setup', setup: currentPractice.setup, polishRound: outcome.round })
        go({
          type: 'rep-progress',
          repsDone: outcome.repsDone,
          repNote: { tone: 'good', text: repMilestoneText(outcome.repsDone, outcome.repsRequired) },
          at: now,
        })
        return
      }
      if (outcome.kind === 'step-done') {
        const nextStep = outcome.round.steps[outcome.nextStepIndex]
        go({
          type: 'finished',
          card: {
            kind: 'polish-step-done',
            stepIndex,
            stepKind: currentPolishStep.kind,
            stepLabel,
            nextStepIndex: outcome.nextStepIndex,
            nextStepLabel: polishStepLabel(nextStep, plan),
            nextStepKind: nextStep.kind,
            repsRequired: currentPolishStep.repsRequired,
            stars: done.summary.stars,
          },
        })
        return
      }
      return
    }

    if (isMultiRepSection && stage && section) {
      if (currentFollower.status !== 'finished' || !done) {
        if (done) save(done.attempt)
        if (phase.repsDone > 0) {
          go({
            type: 'finished',
            card: {
              kind: 'section-paused',
              stageIndex: stage.index,
              stageTitle: stage.title,
              sectionIndex: section.index,
              sectionLabel: section.label,
              repsDone: phase.repsDone,
              repsRequired: stage.repsRequired,
            },
          })
        } else {
          go({ type: 'stop' })
        }
        return
      }

      save(done.attempt)

      if (!isCleanRep(currentFollower.results)) {
        go({
          type: 'rep-progress',
          repsDone: phase.repsDone,
          repNote: { tone: 'retry', text: 'Almost! Play that section once more smoothly.' },
          at: now,
        })
        send({ type: 'restart' })
        return
      }

      const nextRepsDone = phase.repsDone + 1
      if (isFrontier) {
        const outcome = advanceSongProgress(progress, plan, stage.index, section.index, now)
        persistProgress(outcome.progress)
        if (outcome.kind === 'rep') {
          go({
            type: 'rep-progress',
            repsDone: outcome.repsDone,
            repNote: { tone: 'good', text: repMilestoneText(outcome.repsDone, outcome.repsRequired) },
            at: now,
          })
          send({ type: 'restart' })
          return
        }
        if (outcome.kind === 'section-done') {
          const nextSection = stage.sections[outcome.nextSectionIndex]
          go({
            type: 'finished',
            card: {
              kind: 'section-done',
              stageIndex: stage.index,
              stageTitle: stage.title,
              sectionIndex: section.index,
              sectionLabel: section.label,
              totalSections: stage.sections.length,
              nextSectionIndex: nextSection.index,
              nextSectionLabel: nextSection.label,
              repsRequired: stage.repsRequired,
              stars: done.summary.stars,
            },
          })
          return
        }
        if (outcome.kind === 'stage-done') {
          const nextStage = plan.stages[outcome.nextStageIndex]
          go({
            type: 'finished',
            card: {
              kind: 'stage-done',
              completedStageIndex: stage.index,
              completedStageTitle: stage.title,
              nextStageIndex: nextStage.index,
              nextStageTitle: nextStage.title,
              nextStageSectionCount: nextStage.sections.length,
              stars: done.summary.stars,
            },
          })
          return
        }
      }

      // Replaying an already-completed or targeted section (non-frontier)
      if (nextRepsDone < stage.repsRequired) {
        go({
          type: 'rep-progress',
          repsDone: nextRepsDone,
          repNote: { tone: 'good', text: repMilestoneText(nextRepsDone, stage.repsRequired) },
          at: now,
        })
        send({ type: 'restart' })
        return
      }

      if (section.index + 1 < stage.sections.length) {
        const nextSection = stage.sections[section.index + 1]
        go({
          type: 'finished',
          card: {
            kind: 'section-done',
            stageIndex: stage.index,
            stageTitle: stage.title,
            sectionIndex: section.index,
            sectionLabel: section.label,
            totalSections: stage.sections.length,
            nextSectionIndex: nextSection.index,
            nextSectionLabel: nextSection.label,
            repsRequired: stage.repsRequired,
            stars: done.summary.stars,
          },
        })
        return
      }

      const nextStage = plan.stages[stage.index + 1]
      if (nextStage) {
        go({
          type: 'finished',
          card: {
            kind: 'stage-done',
            completedStageIndex: stage.index,
            completedStageTitle: stage.title,
            nextStageIndex: nextStage.index,
            nextStageTitle: nextStage.title,
            nextStageSectionCount: nextStage.sections.length,
            stars: done.summary.stars,
          },
        })
        return
      }
    }

    // Full-song stage (guided wait), full-song play-through, or polish full-song check-in
    if (!done) {
      go({ type: 'stop' })
      return
    }
    save(done.attempt)
    const finishedSong = currentFollower.status === 'finished'
    let finishedLadder = false
    let nextProgress = progress
    if (finishedSong && isCleanRep(currentFollower.results)) {
      if (
        !progress.completed &&
        progress.stageIndex === plan.stages.length - 1 &&
        (setup.mode === 'guided' || setup.mode === 'polish')
      ) {
        const lastStage = plan.stages[plan.stages.length - 1]
        const outcome = advanceSongProgress(progress, plan, lastStage.index, 0, now)
        nextProgress = outcome.progress
        finishedLadder = true
      } else if (setup.mode === 'guided' && stage && section) {
        finishedLadder = true
      }
    }

    if (finishedSong) {
      lastPartialResultsRef.current = null
      const prevRound =
        progress.polishRound && !progress.polishRound.completed ? progress.polishRound : undefined
      const sourceMode: 'wait' | 'play-through' =
        setup.mode === 'play-through'
          ? 'play-through'
          : setup.mode === 'polish'
            ? (prevRound?.sourceMode ?? 'wait')
            : 'wait'
      const nextPolish = buildPolishRound(song, plan, currentFollower.results, {
        now,
        sourceMode,
        previousRoughCount: prevRound?.sourceRoughCount,
        previousRoundNumber: prevRound?.roundNumber,
      })
      if (nextPolish) {
        persistProgress({ ...nextProgress, polishRound: nextPolish, updatedAt: now })
        go({
          type: 'finished',
          card: {
            kind: 'song',
            summary: done.summary,
            partial: false,
            finishedLadder,
            polishOffer: buildPolishOffer(nextPolish, plan),
          },
        })
        return
      }
      const cleared = dismissPolishRound(nextProgress, now)
      if (prevRound || nextProgress !== progress) {
        persistProgress(cleared)
      }
      go({
        type: 'finished',
        card: {
          kind: 'song',
          summary: done.summary,
          partial: false,
          finishedLadder,
          ...(prevRound ? { polishedClean: { previousRoughCount: prevRound.sourceRoughCount } } : {}),
        },
      })
      return
    }

    lastPartialResultsRef.current = currentFollower.results.slice(0, currentFollower.position)
    go({
      type: 'finished',
      card: { kind: 'song', summary: done.summary, partial: true, finishedLadder: false },
    })
  }

  function stopDemo() {
    playback.current?.stop()
    playback.current = null
  }

  function startingRepsFor(
    targetSetup: Setup,
    targetPolishRound: PolishRound | undefined,
  ): { repsDone: number; repsRequired: number } {
    if (targetSetup.mode === 'polish') {
      const step = activePolishStep(targetPolishRound, targetSetup)
      if (!step || step.kind === 'full-song') return { repsDone: 0, repsRequired: 1 }
      return {
        repsDone: step.completed ? 0 : step.repsDone,
        repsRequired: step.repsRequired,
      }
    }
    if (targetSetup.mode !== 'guided') return { repsDone: 0, repsRequired: 1 }
    const targetStage = plan.stages[targetSetup.stageIndex]
    if (!targetStage) return { repsDone: 0, repsRequired: 1 }
    const onFrontier =
      !progress.completed &&
      targetSetup.stageIndex === progress.stageIndex &&
      targetSetup.sectionIndex === progress.sectionIndex
    return {
      repsDone: onFrontier ? progress.repsDone : 0,
      repsRequired: targetStage.repsRequired,
    }
  }

  function listen(next?: Setup, nextPolishRound?: PolishRound | null) {
    // Only ever called from click handlers; the purity rule can't see that through the results card props.
    // oxlint-disable-next-line react/purity
    const now = Date.now()
    stopDemo()
    lastPartialResultsRef.current = null
    const targetSetup = next ?? setup
    const resolvedRound =
      nextPolishRound === null
        ? undefined
        : nextPolishRound !== undefined
          ? nextPolishRound
          : targetSetup.mode === 'polish'
            ? activePolishRound
            : undefined
    if (next) {
      send(
        nextPolishRound !== undefined
          ? { type: 'setup', setup: next, polishRound: resolvedRound }
          : { type: 'setup', setup: next },
      )
    } else if (nextPolishRound !== undefined) {
      send({ type: 'setup', setup: targetSetup, polishRound: resolvedRound })
    } else {
      send({ type: 'restart' })
    }
    const { repsDone, repsRequired } = startingRepsFor(targetSetup, resolvedRound)
    go({ type: 'listen', at: now, repsDone, repsRequired })
  }

  function choose(next: Setup, nextPolishRound?: PolishRound) {
    stopDemo()
    if (phase.name !== 'idle') go({ type: 'stop' })
    send(
      nextPolishRound !== undefined
        ? { type: 'setup', setup: next, polishRound: nextPolishRound }
        : { type: 'setup', setup: next },
    )
  }

  function playDemoNotes(notes: readonly PlayableNote[]) {
    stopDemo()
    const firstBeat = notes[0]?.startBeat ?? 0
    go({ type: 'demo-start' })
    playback.current = playMelody(
      notes.map((n) => ({ midi: n.midi, beats: n.beats, startBeat: n.startBeat - firstBeat })),
      slow ? song.tempoBpm / 2 : song.tempoBpm,
      {
        onNote: (i) => go({ type: 'demo-note', index: notes[i].index }),
        onEnd: () => {
          playback.current = null
          go({ type: 'stop' })
        },
      },
    )
  }

  function polishFullSongFallback(): Setup {
    return practice.polishRound?.sourceMode === 'play-through'
      ? { mode: 'play-through' }
      : plan.stages.length > 0
        ? { mode: 'guided', stageIndex: plan.stages.length - 1, sectionIndex: 0 }
        : { mode: 'play-through' }
  }

  function listenFirst() {
    if (setup.mode === 'polish' && showingSongResults) {
      const notesToPlay = follower.notes
      send({ type: 'setup', setup: polishFullSongFallback(), polishRound: undefined })
      playDemoNotes(notesToPlay)
      return
    }
    playDemoNotes(follower.notes)
  }

  function listenSection(stageIndex: number, sectionIndex: number) {
    const nextSetup: Setup = { mode: 'guided', stageIndex, sectionIndex }
    send({ type: 'setup', setup: nextSetup })
    playDemoNotes(practiceNotes(allNotes, plan, nextSetup))
  }

  function listenPolishStep(stepIndex: number) {
    if (!activePolishRound || !isPolishStepUnlocked(activePolishRound, stepIndex)) return
    const nextSetup: Setup = { mode: 'polish', stepIndex }
    send({ type: 'setup', setup: nextSetup, polishRound: activePolishRound })
    playDemoNotes(practiceNotes(allNotes, plan, nextSetup, activePolishRound))
  }

  function handleDismissPolish() {
    stopDemo()
    if (phase.name !== 'idle') go({ type: 'stop' })
    // oxlint-disable-next-line react/purity
    const now = Date.now()
    persistProgress(dismissPolishRound(progress, now))
    const nextSetup: Setup =
      plan.stages.length > 0
        ? { mode: 'guided', stageIndex: progress.stageIndex, sectionIndex: progress.sectionIndex }
        : { mode: 'play-through' }
    send({ type: 'setup', setup: nextSetup, polishRound: undefined })
  }

  function handleStartOver() {
    stopDemo()
    if (phase.name !== 'idle') go({ type: 'stop' })
    // oxlint-disable-next-line react/purity
    const now = Date.now()
    resetSongProgress(song.id, plan, now)
      .then((fresh) => {
        setProgress(fresh)
        send({
          type: 'setup',
          setup: { mode: 'guided', stageIndex: 0, sectionIndex: 0 },
          polishRound: undefined,
        })
      })
      .catch((err: unknown) => console.error('Could not reset song progress', err))
  }

  const measureRange = useMemo(
    () => (section ? section.measureRange : undefined),
    [section],
  )
  const noteRange = useMemo(
    () => (section ? ([section.startIndex, section.endIndex] as const) : undefined),
    [section],
  )
  const verdicts = useMemo(() => {
    const out: Partial<Record<number, NoteVerdict>> = {}
    follower.results.slice(0, follower.position).forEach((r) => (out[r.index] = r.verdict))
    return out
  }, [follower.results, follower.position])

  const currentIndex =
    phase.name === 'demo'
      ? (phase.index ?? undefined)
      : phase.name === 'results'
        ? undefined
        : follower.notes[follower.position]?.index

  const coaching = coach(song, follower)
  const activeNote =
    phase.name === 'demo'
      ? phase.index !== null
        ? allNotes[phase.index]
        : undefined
      : follower.notes[follower.position]
  const activeSpot = activeNote && targetPlacement(song, activeNote)
  const marks: FingerMark[] = listening
    ? coaching.marks
    : phase.name === 'idle'
      ? coaching.marks.filter((m) => m.tone === 'target')
      : activeSpot
        ? [{ string: activeSpot.string, spot: activeSpot.spot.id, tone: 'target' }]
        : []
  const sounding = input.currentNote ?? heldNote
  const expected = follower.sounding ? follower.notes[follower.sounding.index] : follower.notes[follower.position]
  const liveCents =
    listening && sounding && expected && (sounding.midi - expected.midi) % 12 === 0 ? sounding.cents : null

  const displayedReps =
    phase.name === 'listening'
      ? phase.repsDone
      : isPolishDrill && polishStep
        ? polishStep.completed
          ? 0
          : polishStep.repsDone
        : isFrontier
          ? progress.repsDone
          : 0

  const progressPct = Math.round(overallProgressFraction(progress, plan) * 100)
  const frontierStage = plan.stages[progress.stageIndex]
  const frontierSection = frontierStage?.sections[progress.sectionIndex]
  const viewingEarlier =
    setup.mode === 'guided' &&
    !progress.completed &&
    (setup.stageIndex !== progress.stageIndex || setup.sectionIndex !== progress.sectionIndex)

  const canTapToShortSection =
    plan.stages.length > 1 &&
    setup.mode !== 'polish' &&
    (setup.mode === 'play-through' || (setup.mode === 'guided' && setup.stageIndex > 0))

  const polishDrillsLeft = activePolishRound ? remainingPolishDrillSteps(activePolishRound) : 0
  const sectionRepsRequired = isPolishDrill && polishStep ? polishStep.repsRequired : (stage?.repsRequired ?? 1)
  const sectionHeadingLabel =
    isPolishDrill && polishStep ? polishStepLabel(polishStep, plan) : section?.label

  const sectionGoalCopy = useMemo(() => {
    if (isPolishDrill && polishStep) {
      return polishStep.kind === 'isolate'
        ? `${polishStep.reason} · Play ${polishStep.repsRequired} times right on the first try`
        : `${polishStep.reason} · Play ${polishStep.repsRequired} times smoothly`
    }
    if (!stage || !section || stage.sections.length <= 1) return null
    if (!isFrontier) {
      return `Reviewing ${section.label} (${section.noteCount} notes)`
    }
    const nextSection = stage.sections[section.index + 1]
    if (nextSection) {
      return `Play ${stage.repsRequired} times smoothly to unlock ${nextSection.label}`
    }
    const nextStage = plan.stages[stage.index + 1]
    if (nextStage) {
      return `Last part of ${stage.title.toLowerCase()}! Play ${stage.repsRequired} times to unlock ${nextStage.title}`
    }
    return null
  }, [isPolishDrill, polishStep, stage, section, isFrontier, plan.stages])

  return (
    <div className="practice">
      <header className="practice-head">
        <Link to="/songs" className="practice-back" aria-label="Back to songs">
          ←
        </Link>
        <h1>{song.title}</h1>
      </header>

      <div className="practice-modes" role="radiogroup" aria-label="How do you want to practice?">
        <button
          role="radio"
          aria-checked={setup.mode === 'guided'}
          className={setup.mode === 'guided' ? 'practice-mode is-on' : 'practice-mode'}
          onClick={() =>
            setup.mode !== 'guided' &&
            plan.stages.length > 0 &&
            choose({ mode: 'guided', stageIndex: progress.stageIndex, sectionIndex: progress.sectionIndex })
          }
          disabled={plan.stages.length === 0}
        >
          <span aria-hidden>🪜</span> Learn step by step
        </button>
        {activePolishRound && (
          <button
            role="radio"
            aria-checked={setup.mode === 'polish'}
            className={setup.mode === 'polish' ? 'practice-mode is-on' : 'practice-mode'}
            onClick={() =>
              setup.mode !== 'polish' &&
              choose({ mode: 'polish', stepIndex: activePolishRound.currentStepIndex }, activePolishRound)
            }
          >
            <span aria-hidden>✨</span> Polish latest run{' '}
            <span className="practice-mode-badge">
              {polishDrillsLeft > 0 ? `${polishDrillsLeft} left` : 'Full song ready'}
            </span>
          </button>
        )}
        <button
          role="radio"
          aria-checked={setup.mode === 'play-through'}
          className={setup.mode === 'play-through' ? 'practice-mode is-on' : 'practice-mode'}
          onClick={() => setup.mode !== 'play-through' && choose({ mode: 'play-through' })}
        >
          <span aria-hidden>🎵</span> Play full song
        </button>
      </div>

      {setup.mode === 'polish' && activePolishRound && (
        <PolishJourneyCard
          round={activePolishRound}
          plan={plan}
          selectedStepIndex={showingPolishOffer ? -1 : setup.stepIndex}
          onSelectStep={(stepIndex) => {
            if (isPolishStepUnlocked(activePolishRound, stepIndex)) {
              choose({ mode: 'polish', stepIndex }, activePolishRound)
            }
          }}
          onDismiss={handleDismissPolish}
        />
      )}

      {setup.mode === 'guided' && plan.stages.length > 0 && stage && (
        <section className="card practice-journey" aria-label="Song learning path">
          <div className="journey-top">
            <div className="journey-summary">
              <strong>
                Stage {stage.index + 1} of {plan.stages.length}: {stage.title}
              </strong>
              <span className="journey-meta">
                {progress.completed
                  ? 'All stages completed — pick any section to practice!'
                  : stage.sections.length > 1
                    ? `${Math.min(
                        progress.stageIndex === stage.index ? progress.sectionIndex : stage.sections.length,
                        stage.sections.length,
                      )} of ${stage.sections.length} parts done`
                    : 'Play the whole song from start to finish!'}
              </span>
            </div>
            <div className="journey-actions">
              {viewingEarlier && frontierStage && frontierSection && (
                <button
                  className="secondary journey-jump"
                  onClick={() =>
                    choose({
                      mode: 'guided',
                      stageIndex: progress.stageIndex,
                      sectionIndex: progress.sectionIndex,
                    })
                  }
                >
                  Back to {frontierSection.label} →
                </button>
              )}
              {(progress.completed || progress.stageIndex > 0 || progress.sectionIndex > 0 || progress.repsDone > 0) && (
                <button className="secondary journey-reset" onClick={handleStartOver}>
                  Start over
                </button>
              )}
            </div>
          </div>

          <progress
            className="journey-progress"
            value={progressPct}
            max={100}
            aria-label="Overall song learning progress"
          />

          {plan.stages.length > 1 && (
            <ol className="journey-stages" role="list" aria-label="Learning stages">
              {plan.stages.map((st) => {
                const stState = stageStatus(progress, st.index)
                const isSelected = st.index === stage.index
                const locked = stState === 'locked'
                return (
                  <li key={st.index}>
                    <button
                      type="button"
                      className={`journey-stage is-${stState}${isSelected ? ' is-selected' : ''}`}
                      disabled={locked}
                      aria-current={isSelected ? 'step' : undefined}
                      onClick={() => {
                        if (locked) return
                        const targetSection =
                          !progress.completed && st.index === progress.stageIndex ? progress.sectionIndex : 0
                        choose({ mode: 'guided', stageIndex: st.index, sectionIndex: targetSection })
                      }}
                    >
                      <span className="journey-stage-badge" aria-hidden>
                        {stState === 'done' ? '✓' : locked ? '🔒' : st.index + 1}
                      </span>
                      <span className="journey-stage-text">
                        <span>{st.title}</span>
                        <small>
                          {st.sections.length === 1
                            ? `${st.sections[0].noteCount} notes`
                            : `${st.sections.length} parts`}
                        </small>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}

          {stage.sections.length > 1 && (
            <ol className="journey-sections" role="list" aria-label={`${stage.title} parts`}>
              {stage.sections.map((sec) => {
                const secState = sectionStatus(progress, stage.index, sec.index)
                const isSelected = section?.index === sec.index
                const locked = secState === 'locked'
                const showPartialReps =
                  secState === 'current' && !progress.completed && progress.repsDone > 0
                return (
                  <li key={sec.index}>
                    <button
                      type="button"
                      className={`journey-pill is-${secState}${isSelected ? ' is-selected' : ''}`}
                      disabled={locked}
                      aria-current={isSelected ? 'step' : undefined}
                      onClick={() => !locked && choose({ mode: 'guided', stageIndex: stage.index, sectionIndex: sec.index })}
                    >
                      <span aria-hidden>{secState === 'done' ? '✓' : locked ? '🔒' : '▶'}</span>
                      <span>{sec.label}</span>
                      {showPartialReps && (
                        <span className="journey-pill-reps">
                          {progress.repsDone}/{stage.repsRequired}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      )}

      {phase.name === 'results' ? (
        <>
          <section className="card practice-staff">
            <Staff
              song={song}
              measureRange={measureRange}
              noteRange={noteRange}
              currentIndex={currentIndex}
              verdicts={verdicts}
              showFingerings
              showNoteNames
            />
          </section>
          <ResultsCard
            card={phase.card}
            onAgain={() => {
              if (setup.mode === 'polish' && showingSongResults) {
                listen(polishFullSongFallback(), null)
                return
              }
              listen(undefined, setup.mode === 'polish' ? activePolishRound : undefined)
            }}
            onListen={listenFirst}
            onNextSection={(stageIndex, sectionIndex) => choose({ mode: 'guided', stageIndex, sectionIndex })}
            onListenSection={listenSection}
            onStartPolish={(stepIndex) => {
              if (activePolishRound && isPolishStepUnlocked(activePolishRound, stepIndex)) {
                choose({ mode: 'polish', stepIndex }, activePolishRound)
              }
            }}
            onListenPolishStep={listenPolishStep}
            onPracticeMeasure={(measure) => {
              if (activePolishRound) {
                const stepIndex = findPolishStepForMeasure(activePolishRound, plan, measure)
                if (stepIndex !== null) {
                  choose({ mode: 'polish', stepIndex }, activePolishRound)
                  return
                }
                const shortIdx = shortSectionForMeasure(plan, measure)
                if (shortIdx !== null) {
                  choose({ mode: 'guided', stageIndex: 0, sectionIndex: shortIdx })
                }
                return
              }
              if (plan.stages.length > 1 && lastPartialResultsRef.current) {
                // oxlint-disable-next-line react/purity
                const now = Date.now()
                const sourceMode: 'wait' | 'play-through' =
                  setup.mode === 'play-through' ? 'play-through' : 'wait'
                const round = buildPolishRound(song, plan, lastPartialResultsRef.current, { now, sourceMode })
                if (round) {
                  const stepIndex = findPolishStepForMeasure(round, plan, measure) ?? 0
                  const targetRound: PolishRound = { ...round, currentStepIndex: stepIndex }
                  persistProgress({ ...progress, polishRound: targetRound, updatedAt: now })
                  choose({ mode: 'polish', stepIndex }, targetRound)
                  return
                }
              }
              const shortIdx = shortSectionForMeasure(plan, measure)
              if (shortIdx !== null) {
                listen({ mode: 'guided', stageIndex: 0, sectionIndex: shortIdx })
              }
            }}
            onStartOver={plan.stages.length > 1 ? handleStartOver : undefined}
          />
        </>
      ) : (
        <div className="practice-workspace">
          <div className="practice-main">
            <section className="card practice-controls">
              {isMultiRepSection && sectionHeadingLabel && (
                <div className="practice-section-bar">
                  <div className="practice-section-heading">
                    <span className="practice-section-tag">{sectionHeadingLabel}</span>
                    {sectionGoalCopy && <span className="practice-section-goal">{sectionGoalCopy}</span>}
                  </div>
                  <span
                    className="practice-reps"
                    aria-label={`${displayedReps} of ${sectionRepsRequired} plays`}
                  >
                    <StarRow stars={displayedReps} of={sectionRepsRequired} />
                  </span>
                </div>
              )}

              <div className="practice-toolbar">
                {phase.name === 'demo' ? (
                  <button
                    className="practice-go"
                    onClick={() => {
                      stopDemo()
                      go({ type: 'stop' })
                    }}
                  >
                    ⏹ Stop the music
                  </button>
                ) : listening ? (
                  <button className="practice-go is-stop" onClick={() => endAttempt()}>
                    ⏹ Stop
                  </button>
                ) : (
                  <button className="practice-go" onClick={() => listen()}>
                    🎻 Start playing
                  </button>
                )}

                <div className="practice-listen">
                  <button className="secondary" onClick={listenFirst} disabled={phase.name === 'demo'}>
                    👂 Listen first
                  </button>
                  <label className="practice-slow">
                    <input type="checkbox" checked={slow} onChange={(e) => setSlow(e.target.checked)} />
                    🐌 Slow
                  </label>
                </div>

                <ListenStatus
                  phaseName={phase.name}
                  status={status}
                  trouble={phase.name === 'idle' ? phase.trouble : undefined}
                  simulating={simulating}
                />
              </div>

              {phase.name === 'listening' && phase.repNote && (
                <p className={`practice-rep-banner is-${phase.repNote.tone}`} role="status">
                  {phase.repNote.text}
                </p>
              )}
            </section>

            <section className="card practice-staff">
              <Staff
                song={song}
                measureRange={measureRange}
                noteRange={noteRange}
                currentIndex={currentIndex}
                verdicts={verdicts}
                showFingerings
                showNoteNames
                onNoteClick={(index) => {
                  if (listening || !canTapToShortSection) return
                  const shortIdx = shortSectionForNote(plan, index)
                  if (shortIdx !== null) choose({ mode: 'guided', stageIndex: 0, sectionIndex: shortIdx })
                }}
              />
              {!listening && phase.name !== 'demo' && canTapToShortSection && (
                <p className="practice-tip">Tap a note to practice its short section.</p>
              )}
            </section>
          </div>

          <section className="card practice-coach">
            {activeNote && <p className="practice-target">{targetWords(activeNote, activeSpot)}</p>}
            <Fingerboard marks={marks} showNoteNames size="md" />
            <TuningMeter cents={liveCents} tolerance={follower.centsTolerance} />
            {listening && coaching.bubble && (
              <p className={`practice-bubble is-${coaching.bubble.tone}`} role="status">
                {coaching.bubble.text}
              </p>
            )}
          </section>
        </div>
      )}

      <SimPanel input={input} />
      {unlocked && <Celebration skillId={unlocked} onClose={() => setUnlocked(null)} />}
    </div>
  )
}

function ListenStatus({
  phaseName,
  status,
  trouble,
  simulating,
}: {
  phaseName: Phase['name']
  status: ListenerStatus
  trouble: MicTrouble | undefined
  simulating: boolean
}) {
  if (trouble === 'denied') {
    return (
      <p className="practice-note is-warn" role="alert">
        I can't hear you yet. Ask a grown-up to click the 🔒 next to the web address, set Microphone to Allow, then
        press Start again.
      </p>
    )
  }
  if (trouble === 'error') {
    return (
      <p className="practice-note is-warn" role="alert">
        The microphone didn't start. Check that it's plugged in, then press Start again.
      </p>
    )
  }
  if (phaseName === 'demo') return <p className="practice-note">Listen to how it goes…</p>
  if (phaseName !== 'listening') return null
  if (status === 'requesting') return <p className="practice-note">Say yes to the microphone 🎤</p>
  if (status === 'listening' || simulating) return <p className="practice-note is-good">I'm listening! 👂</p>
  return null
}
