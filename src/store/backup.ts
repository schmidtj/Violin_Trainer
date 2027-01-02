import type {
  MasteryPlan,
  MasteryStep,
  MasteryStepKind,
  MasteryTier,
  ParentFocus,
  ParentSectionPin,
  ParentStrategyOverride,
  SectionDiagnosis,
} from '../music/masteryAnalysis'
import { DURATION_BEATS, type DurationValue, type Song, type SongId, type SongNote } from '../music/song'
import type { PolishRound, PolishStep, PolishStepKind } from '../music/songAnalysis'
import { STEPS, midi, type Midi, type SpelledPitch, type Step } from '../music/pitch'
import type { NoteResult, NoteVerdict, PracticeMode } from '../music/results'
import { SKILLS, type SkillId } from '../music/skills'
import { FINGER_SPOTS, STRINGS, type SpotId, type ViolinString } from '../music/violin'
import {
  db,
  type ActivityKind,
  type CardMode,
  type NoteCard,
  type PracticeSession,
  type Profile,
  type SongAttempt,
  type SongProgress,
  type ViolinDb,
} from './db'
import { profileWithDefaults } from './profile'

export const BACKUP_VERSION = 1 as const

export interface BackupFile {
  version: typeof BACKUP_VERSION
  profile: Profile[]
  noteCards: NoteCard[]
  sessions: PracticeSession[]
  songAttempts: SongAttempt[]
  userSongs: Song[]
  songProgress?: SongProgress[]
}

const CARD_MODES = new Set<string>(['name', 'find', 'play'])
const ACTIVITY_KINDS = new Set<string>(['game', 'song', 'explore'])
const PRACTICE_MODES = new Set<string>(['wait', 'loop', 'play-through'])
const VERDICTS = new Set<string>(['correct', 'out-of-tune', 'wrong-note', 'missed'])
const DURATIONS = new Set<string>(Object.keys(DURATION_BEATS))
const SKILL_IDS = new Set<string>(SKILLS.map((skill) => skill.id))
const SPOTS = new Set<string>(FINGER_SPOTS.map((spot) => spot.id))
const POLISH_STEP_KINDS = new Set<string>(['isolate', 'stitch', 'full-song'])
const POLISH_SOURCE_MODES = new Set<string>(['wait', 'play-through'])
const MASTERY_STEP_KINDS = new Set<string>([
  'isolate',
  'stitch',
  'transition',
  'tuning-focus',
  'reinforce',
  'full-song',
])
const SECTION_DIAGNOSES = new Set<string>([
  'mastered',
  'wrong-notes',
  'transition',
  'intonation',
  'reinforce',
])
const MASTERY_TIERS = new Set<string>(['mastered', 'growing', 'shaky', 'needs-work'])
const PARENT_STRATEGIES = new Set<string>([
  'auto',
  'wrong-notes',
  'transition',
  'intonation',
  'reinforce',
])

function invalid(where: string): never {
  throw new Error(`Invalid backup: ${where}`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(where)
  return value
}

function nonNegativeInt(value: unknown, where: string): number {
  const n = finiteNumber(value, where)
  if (!Number.isInteger(n) || n < 0) invalid(where)
  return n
}

function positiveInt(value: unknown, where: string): number {
  const n = finiteNumber(value, where)
  if (!Number.isInteger(n) || n < 1) invalid(where)
  return n
}

function text(value: unknown, where: string): string {
  if (typeof value !== 'string') invalid(where)
  return value
}

function flag(value: unknown, where: string): boolean {
  if (typeof value !== 'boolean') invalid(where)
  return value
}

function items<T>(value: unknown, where: string, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) invalid(where)
  return value.map((item) => parse(item))
}

function member<T extends string>(value: unknown, allowed: ReadonlySet<string>, where: string): T {
  if (typeof value !== 'string' || !allowed.has(value)) invalid(where)
  return value as T
}

function parseMidi(value: unknown, where: string): Midi {
  return midi(finiteNumber(value, where))
}

function parseSongId(value: unknown, where: string): SongId {
  return text(value, where) as SongId
}

function parseSkillId(value: unknown): SkillId {
  return member(value, SKILL_IDS, 'skill')
}

function parseProfile(value: unknown): Profile {
  if (!isRecord(value) || value.id !== 'me') invalid('profile')
  if (!isRecord(value.mic)) invalid('profile.mic')
  return {
    id: 'me',
    name: text(value.name, 'profile.name'),
    parentPin: text(value.parentPin, 'profile.parentPin'),
    centsTolerance: finiteNumber(value.centsTolerance, 'profile.centsTolerance'),
    unlockedSkills: items(value.unlockedSkills, 'profile.unlockedSkills', parseSkillId),
    autoUnlock: value.autoUnlock === undefined ? true : flag(value.autoUnlock, 'profile.autoUnlock'),
    assignedSongIds: items(value.assignedSongIds, 'profile.assignedSongIds', (item) => parseSongId(item, 'profile.song')),
    mic: {
      noiseGate: finiteNumber(value.mic.noiseGate, 'profile.mic'),
      minClarity: finiteNumber(value.mic.minClarity, 'profile.mic'),
    },
    createdAt: finiteNumber(value.createdAt, 'profile.createdAt'),
  }
}

function parseNoteCard(value: unknown): NoteCard {
  if (!isRecord(value)) invalid('card')
  const mode = member<CardMode>(value.mode, CARD_MODES, 'card.mode')
  const note = parseMidi(value.midi, 'card.midi')
  const box = finiteNumber(value.box, 'card.box')
  if (!Number.isInteger(box) || box < 1 || box > 5) invalid('card.box')
  const key = text(value.key, 'card.key')
  if (key !== `${mode}:${note}`) invalid('card.key')
  return {
    key,
    mode,
    midi: note,
    box,
    dueAt: finiteNumber(value.dueAt, 'card.dueAt'),
    correct: finiteNumber(value.correct, 'card.correct'),
    wrong: finiteNumber(value.wrong, 'card.wrong'),
    lastSeenAt: finiteNumber(value.lastSeenAt, 'card.lastSeenAt'),
  }
}

function parseSession(value: unknown): PracticeSession {
  if (!isRecord(value)) invalid('session')
  const id = finiteNumber(value.id, 'session.id')
  if (!Number.isInteger(id)) invalid('session.id')
  return {
    id,
    kind: member<ActivityKind>(value.kind, ACTIVITY_KINDS, 'session.kind'),
    startedAt: finiteNumber(value.startedAt, 'session.startedAt'),
    endedAt: finiteNumber(value.endedAt, 'session.endedAt'),
    detail: text(value.detail, 'session.detail'),
    score: finiteNumber(value.score, 'session.score'),
  }
}

function parseNoteResult(value: unknown): NoteResult {
  if (!isRecord(value)) invalid('result')
  return {
    index: finiteNumber(value.index, 'result.index'),
    expected: parseMidi(value.expected, 'result.expected'),
    played: value.played === null ? null : parseMidi(value.played, 'result.played'),
    cents: value.cents === null ? null : finiteNumber(value.cents, 'result.cents'),
    verdict: member<NoteVerdict>(value.verdict, VERDICTS, 'result.verdict'),
    wrongTries: items(value.wrongTries, 'result.wrongTries', (item) => parseMidi(item, 'result.wrongTries')),
  }
}

function parseAttempt(value: unknown): SongAttempt {
  if (!isRecord(value)) invalid('attempt')
  const id = finiteNumber(value.id, 'attempt.id')
  if (!Number.isInteger(id)) invalid('attempt.id')
  let measures: readonly [number, number] | undefined
  if (value.measures !== undefined) {
    if (!Array.isArray(value.measures) || value.measures.length !== 2) invalid('attempt.measures')
    measures = [
      finiteNumber(value.measures[0], 'attempt.measures'),
      finiteNumber(value.measures[1], 'attempt.measures'),
    ]
  }
  return {
    id,
    songId: parseSongId(value.songId, 'attempt.songId'),
    startedAt: finiteNumber(value.startedAt, 'attempt.startedAt'),
    durationMs: finiteNumber(value.durationMs, 'attempt.durationMs'),
    mode: member<PracticeMode>(value.mode, PRACTICE_MODES, 'attempt.mode'),
    measures,
    results: items(value.results, 'attempt.results', parseNoteResult),
    accuracy: finiteNumber(value.accuracy, 'attempt.accuracy'),
  }
}

function isStep(value: unknown): value is Step {
  return typeof value === 'string' && (STEPS as readonly string[]).includes(value)
}

function isStringName(value: unknown): value is ViolinString {
  return typeof value === 'string' && (STRINGS as readonly string[]).includes(value)
}

function isSpot(value: unknown): value is SpotId {
  return typeof value === 'string' && SPOTS.has(value)
}

function parsePitch(value: unknown): SpelledPitch {
  if (!isRecord(value) || !isStep(value.step)) invalid('pitch')
  if (value.alter !== -1 && value.alter !== 0 && value.alter !== 1) invalid('pitch.alter')
  const octave = finiteNumber(value.octave, 'pitch.octave')
  if (!Number.isInteger(octave)) invalid('pitch.octave')
  return { step: value.step, alter: value.alter, octave }
}

function parseSongNote(value: unknown): SongNote {
  if (!isRecord(value)) invalid('song.note')
  const duration = member<DurationValue>(value.duration, DURATIONS, 'song.duration')
  const note: SongNote = {
    pitch: value.pitch === null ? null : parsePitch(value.pitch),
    duration,
  }
  if (value.dotted !== undefined) note.dotted = flag(value.dotted, 'song.dotted')
  if (value.fingering !== undefined) {
    if (!isRecord(value.fingering) || !isStringName(value.fingering.string) || !isSpot(value.fingering.spot)) {
      invalid('song.fingering')
    }
    note.fingering = { string: value.fingering.string, spot: value.fingering.spot }
  }
  return note
}

function parseSong(value: unknown): Song {
  if (!isRecord(value)) invalid('song')
  if (!Array.isArray(value.timeSignature) || value.timeSignature.length !== 2) invalid('song.time')
  const source = value.source
  if (source !== 'builtin' && source !== 'user') invalid('song.source')
  if (!Array.isArray(value.measures)) invalid('song.measures')
  const song: Song = {
    id: parseSongId(value.id, 'song.id'),
    title: text(value.title, 'song.title'),
    source,
    key: text(value.key, 'song.key'),
    timeSignature: [
      finiteNumber(value.timeSignature[0], 'song.time'),
      finiteNumber(value.timeSignature[1], 'song.time'),
    ],
    tempoBpm: finiteNumber(value.tempoBpm, 'song.tempo'),
    measures: value.measures.map((measure) => {
      if (!Array.isArray(measure)) invalid('song.measures')
      return measure.map((note) => parseSongNote(note))
    }),
    skills: items(value.skills, 'song.skills', parseSkillId),
    order: finiteNumber(value.order, 'song.order'),
  }
  if (value.composer !== undefined) song.composer = text(value.composer, 'song.composer')
  return song
}

function parsePolishStep(value: unknown): PolishStep {
  if (!isRecord(value)) invalid('songProgress.polishRound.step')
  const step: PolishStep = {
    kind: member<PolishStepKind>(value.kind, POLISH_STEP_KINDS, 'songProgress.polishRound.step.kind'),
    stageIndex: nonNegativeInt(value.stageIndex, 'songProgress.polishRound.step.stageIndex'),
    sectionIndex: nonNegativeInt(value.sectionIndex, 'songProgress.polishRound.step.sectionIndex'),
    repsRequired: positiveInt(value.repsRequired, 'songProgress.polishRound.step.repsRequired'),
    repsDone: nonNegativeInt(value.repsDone, 'songProgress.polishRound.step.repsDone'),
    completed: flag(value.completed, 'songProgress.polishRound.step.completed'),
    troubleMeasures: items(value.troubleMeasures, 'songProgress.polishRound.step.troubleMeasures', (m) =>
      nonNegativeInt(m, 'songProgress.polishRound.step.troubleMeasures'),
    ),
    reason: text(value.reason, 'songProgress.polishRound.step.reason'),
  }
  if (value.groupId !== undefined) {
    step.groupId = nonNegativeInt(value.groupId, 'songProgress.polishRound.step.groupId')
  }
  return step
}

function parsePolishRound(value: unknown): PolishRound {
  if (!isRecord(value)) invalid('songProgress.polishRound')
  const round: PolishRound = {
    sourceAttemptAt: finiteNumber(value.sourceAttemptAt, 'songProgress.polishRound.sourceAttemptAt'),
    sourceMode: member<'wait' | 'play-through'>(
      value.sourceMode,
      POLISH_SOURCE_MODES,
      'songProgress.polishRound.sourceMode',
    ),
    sourceRoughCount: nonNegativeInt(value.sourceRoughCount, 'songProgress.polishRound.sourceRoughCount'),
    roundNumber: positiveInt(value.roundNumber, 'songProgress.polishRound.roundNumber'),
    steps: items(value.steps, 'songProgress.polishRound.steps', parsePolishStep),
    currentStepIndex: nonNegativeInt(value.currentStepIndex, 'songProgress.polishRound.currentStepIndex'),
    completed: flag(value.completed, 'songProgress.polishRound.completed'),
    updatedAt: finiteNumber(value.updatedAt, 'songProgress.polishRound.updatedAt'),
  }
  if (value.previousRoughCount !== undefined) {
    round.previousRoughCount = nonNegativeInt(
      value.previousRoughCount,
      'songProgress.polishRound.previousRoughCount',
    )
  }
  return round
}

function parseBaselineTiers(value: unknown): Record<number, MasteryTier> {
  if (!isRecord(value)) invalid('songProgress.masteryPlan.baselineTiers')
  const out: Record<number, MasteryTier> = {}
  for (const [rawKey, rawTier] of Object.entries(value)) {
    const idx = Number(rawKey)
    if (!Number.isInteger(idx) || idx < 0 || String(idx) !== rawKey) {
      invalid('songProgress.masteryPlan.baselineTiers')
    }
    out[idx] = member<MasteryTier>(rawTier, MASTERY_TIERS, 'songProgress.masteryPlan.baselineTiers')
  }
  return out
}

function parseMasteryStep(value: unknown): MasteryStep {
  if (!isRecord(value)) invalid('songProgress.masteryPlan.step')
  const step: MasteryStep = {
    kind: member<MasteryStepKind>(value.kind, MASTERY_STEP_KINDS, 'songProgress.masteryPlan.step.kind'),
    stageIndex: nonNegativeInt(value.stageIndex, 'songProgress.masteryPlan.step.stageIndex'),
    sectionIndex: nonNegativeInt(value.sectionIndex, 'songProgress.masteryPlan.step.sectionIndex'),
    targetSectionIndices: items(
      value.targetSectionIndices,
      'songProgress.masteryPlan.step.targetSectionIndices',
      (m) => nonNegativeInt(m, 'songProgress.masteryPlan.step.targetSectionIndices'),
    ),
    diagnosis: member<SectionDiagnosis>(
      value.diagnosis,
      SECTION_DIAGNOSES,
      'songProgress.masteryPlan.step.diagnosis',
    ),
    repsRequired: positiveInt(value.repsRequired, 'songProgress.masteryPlan.step.repsRequired'),
    repsDone: nonNegativeInt(value.repsDone, 'songProgress.masteryPlan.step.repsDone'),
    completed: flag(value.completed, 'songProgress.masteryPlan.step.completed'),
    reason: text(value.reason, 'songProgress.masteryPlan.step.reason'),
  }
  if (value.groupId !== undefined) {
    step.groupId = nonNegativeInt(value.groupId, 'songProgress.masteryPlan.step.groupId')
  }
  if (value.suggestSlow !== undefined) {
    step.suggestSlow = flag(value.suggestSlow, 'songProgress.masteryPlan.step.suggestSlow')
  }
  if (value.tuningCue !== undefined) {
    step.tuningCue = text(value.tuningCue, 'songProgress.masteryPlan.step.tuningCue')
  }
  if (value.pinned !== undefined) {
    step.pinned = flag(value.pinned, 'songProgress.masteryPlan.step.pinned')
  }
  return step
}

function parseMasteryPlan(value: unknown): MasteryPlan {
  if (!isRecord(value)) invalid('songProgress.masteryPlan')
  return {
    generatedAt: finiteNumber(value.generatedAt, 'songProgress.masteryPlan.generatedAt'),
    basedOnLatestAttemptAt: finiteNumber(
      value.basedOnLatestAttemptAt,
      'songProgress.masteryPlan.basedOnLatestAttemptAt',
    ),
    sourceMode: member<'wait' | 'play-through'>(
      value.sourceMode,
      POLISH_SOURCE_MODES,
      'songProgress.masteryPlan.sourceMode',
    ),
    isMaintenance: flag(value.isMaintenance, 'songProgress.masteryPlan.isMaintenance'),
    baselineTiers: parseBaselineTiers(value.baselineTiers),
    steps: items(value.steps, 'songProgress.masteryPlan.steps', parseMasteryStep),
    currentStepIndex: nonNegativeInt(
      value.currentStepIndex,
      'songProgress.masteryPlan.currentStepIndex',
    ),
    completed: flag(value.completed, 'songProgress.masteryPlan.completed'),
    updatedAt: finiteNumber(value.updatedAt, 'songProgress.masteryPlan.updatedAt'),
  }
}

function parseParentSectionPin(value: unknown): ParentSectionPin {
  if (!isRecord(value)) invalid('songProgress.parentFocus.pinnedSections')
  return {
    sectionIndex: nonNegativeInt(
      value.sectionIndex,
      'songProgress.parentFocus.pinnedSections.sectionIndex',
    ),
    strategy: member<ParentStrategyOverride>(
      value.strategy,
      PARENT_STRATEGIES,
      'songProgress.parentFocus.pinnedSections.strategy',
    ),
  }
}

function parseParentFocus(value: unknown): ParentFocus {
  if (!isRecord(value)) invalid('songProgress.parentFocus')
  const focus: ParentFocus = {
    pinnedSections: items(
      value.pinnedSections,
      'songProgress.parentFocus.pinnedSections',
      parseParentSectionPin,
    ),
    updatedAt: finiteNumber(value.updatedAt, 'songProgress.parentFocus.updatedAt'),
  }
  if (value.coachNote !== undefined) {
    focus.coachNote = text(value.coachNote, 'songProgress.parentFocus.coachNote')
  }
  return focus
}

function parseSongProgress(value: unknown): SongProgress {
  if (!isRecord(value)) invalid('songProgress')
  const progress: SongProgress = {
    songId: parseSongId(value.songId, 'songProgress.songId'),
    structureKey: text(value.structureKey, 'songProgress.structureKey'),
    stageIndex: nonNegativeInt(value.stageIndex, 'songProgress.stageIndex'),
    sectionIndex: nonNegativeInt(value.sectionIndex, 'songProgress.sectionIndex'),
    repsDone: nonNegativeInt(value.repsDone, 'songProgress.repsDone'),
    completed: flag(value.completed, 'songProgress.completed'),
    updatedAt: finiteNumber(value.updatedAt, 'songProgress.updatedAt'),
  }
  if (value.polishRound !== undefined) {
    progress.polishRound = parsePolishRound(value.polishRound)
  }
  if (value.masteryPlan !== undefined) {
    progress.masteryPlan = parseMasteryPlan(value.masteryPlan)
  }
  if (value.parentFocus !== undefined) {
    progress.parentFocus = parseParentFocus(value.parentFocus)
  }
  return progress
}

function parseBackup(json: string): BackupFile {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    invalid('json')
  }
  if (!isRecord(raw) || raw.version !== BACKUP_VERSION) invalid('version')
  return {
    version: BACKUP_VERSION,
    profile: items(raw.profile, 'profile', parseProfile),
    noteCards: items(raw.noteCards, 'noteCards', parseNoteCard),
    sessions: items(raw.sessions, 'sessions', parseSession),
    songAttempts: items(raw.songAttempts, 'songAttempts', parseAttempt),
    userSongs: items(raw.userSongs, 'userSongs', parseSong),
    songProgress: raw.songProgress === undefined ? [] : items(raw.songProgress, 'songProgress', parseSongProgress),
  }
}

export async function exportBackup(database: ViolinDb = db): Promise<string> {
  const [profile, noteCards, sessions, songAttempts, userSongs, songProgress] = await Promise.all([
    database.profile.toArray(),
    database.noteCards.toArray(),
    database.sessions.toArray(),
    database.songAttempts.toArray(),
    database.userSongs.toArray(),
    database.songProgress.toArray(),
  ])
  const payload: BackupFile = {
    version: BACKUP_VERSION,
    profile: profile.map((row) => profileWithDefaults(row)),
    noteCards,
    sessions,
    songAttempts,
    userSongs,
    songProgress,
  }
  return JSON.stringify(payload)
}

export async function importBackup(json: string, database: ViolinDb = db): Promise<void> {
  const backup = parseBackup(json)
  await database.transaction(
    'rw',
    [database.profile, database.noteCards, database.sessions, database.songAttempts, database.userSongs, database.songProgress],
    async () => {
      await database.profile.clear()
      await database.noteCards.clear()
      await database.sessions.clear()
      await database.songAttempts.clear()
      await database.userSongs.clear()
      await database.songProgress.clear()
      await database.profile.bulkPut(backup.profile)
      await database.noteCards.bulkPut(backup.noteCards)
      await database.sessions.bulkPut(backup.sessions)
      await database.songAttempts.bulkPut(backup.songAttempts)
      await database.userSongs.bulkPut(backup.userSongs)
      if (backup.songProgress?.length) await database.songProgress.bulkPut(backup.songProgress)
    },
  )
}
