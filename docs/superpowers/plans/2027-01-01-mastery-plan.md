# Historical Mastery Practice & Adaptive Plans Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a separate **🎯 Mastery plan** practice entry point backed by a live multi-run historical song analysis engine that diagnoses why sections struggle, builds adaptive Suzuki practice plans, and continuously refreshes them as new practice data arrives.

**Architecture:** Introduce pure `src/music/masteryAnalysis.ts` (reusing `noteIssueWeight` and `smoothnessScore` from `src/music/songAnalysis.ts`) to compute live `SongMasteryAnalysis` (per-section rolling health, trends, finger-only tuning habits, tiers, and diagnoses) and generate/advance diagnostic `MasteryPlan` step sequences. Persist optional `masteryPlan?: MasteryPlan` on `SongProgress` (zero Dexie schema bump, backwards-compatible backups), add a live `useSongAttempts` hook in `src/store/stats.ts`, extend `practiceState.ts` with `{ mode: 'mastery'; stepIndex: number }`, and build `MasteryJourneyCard` plus `ResultsCard`, `PracticePage`, and `SongListPage` integration.

**Tech Stack:** TypeScript 6, React 19, Dexie 4 (IndexedDB), Vitest 5 + Testing Library, oxlint. Run checks with `npm run check` (`tsc -b && oxlint && vitest run`) and targeted tests with `npx vitest run <path>`.

**Spec:** `docs/superpowers/specs/2027-01-01-mastery-plan-design.md`

## Global Constraints

- Zero Dexie schema version bump: store `masteryPlan?: MasteryPlan` as an optional field on `SongProgress` in `src/store/db.ts`.
- Backwards-compatible backups: `src/store/backup.ts` must continue importing v1 JSON backups that omit `masteryPlan` (and/or `polishRound`).
- No circular layer imports: `src/music/*` must not import from `src/features/*` or `src/store/*`.
- Exact spec constants & thresholds: `MASTERY_MIN_FULL_RUNS = 2`, `MASTERY_FULL_RUN_WINDOW = 8`, `MASTERY_RECENCY_DECAY = 0.72`, `MASTERY_DRILL_WINDOW = 6`, `MASTERY_TUNING_FULL_RUN_WINDOW = 4`, `MASTERY_TUNING_MIN_SAMPLES = 3`, `MASTERY_TUNING_CENTS = 10`, `MASTERY_TUNING_LATEST_CENTS = 8`, `MASTERY_MAX_PRIORITY_SPOTS = 3`, `MASTERY_TUNING_THRESHOLD = 0.90`.
- Whole-song stats integrity: all Mastery drill steps (`isolate`, `stitch`, `transition`, `tuning-focus`, `reinforce`) MUST record `measures` so `songStats` ignores them; completed Mastery `full-song` check-ins MUST omit `measures` (`undefined`) so `songStats` counts them.
- Part 1 preservation: opening a song with an active `polishRound` still defaults to `polish` mode, and Part 1's post-full-song polish workflow remains intact.
- `npm run check && npm run build` must pass with 0 warnings and 0 errors.

## Review Focus

- **Mastery's own drills must never falsely mark the Mastery Plan stale:** Every drill attempt saved in `mastery` mode (passed, failed, or stopped partial) must bump `masteryPlan.basedOnLatestAttemptAt`, so only attempts from other modes (`guided`, `polish`, `play-through`) trigger auto-refresh or the `"New practice data ready"` banner. *(Pinned in Task 4)*
- **Stale attempts after custom song edits & 3-note false starts:** `analyzeSongHistory` must verify `notes[r.index]?.midi === r.expected` and require ≥ 80% section coverage (`Math.ceil(sec.noteCount * 0.8)`), so edited-song leftovers or aborted fragments never corrupt section health or unlock Mastery mode. *(Pinned in Task 1)*
- **Open-string tuning exclusion & clearing fixed finger tuning habits:** Open strings (`spot === 'open'`) must never trigger `tuningHabit`, block `mastered`, or emit `tuning-focus` steps; and once the most recent attempt containing a fingered spot lands within `±8¢`, `tuningHabit` must clear cleanly. *(Pinned in Task 1)*
- **Whole-song stats isolation & safe `Play again` / `Listen first` after Mastery check-in:** All 5 drill kinds use `'loop'` and record `measures`; completed `full-song` check-ins honor `sourceMode` and omit `measures`; clicking `Play again` or `Listen first` on the post-check-in Mastery `ResultsCard` must exit cleanly to the full-song fallback setup without stale `setup.stepIndex` cropping or `'loop'`-mode pollution. *(Pinned in Task 3 & Task 4)*
- **Malformed/out-of-bounds `masteryPlan` in IndexedDB & legacy v1 backup import:** `normalizeSongProgress` must clamp `repsDone`/`currentStepIndex` and drop invalid `masteryPlan` without harming valid ladder progress or `polishRound`; `importBackup` must round-trip `masteryPlan` and still import v1 backups omitting it. *(Pinned in Task 2)*

---

## File Map

| File | Responsibility |
|------|----------------|
| `src/music/masteryAnalysis.ts` *(create)* | Pure multi-run `analyzeSongHistory`, recency-weighted section health, trends, finger-only tuning habit detection, 4-tier classification, diagnostic Suzuki `buildMasteryPlan`, rep gating (`checkMasteryRep`), unlocking, progression, and level-up diffing. |
| `src/music/masteryAnalysis.test.ts` *(create)* | Unit tests covering windowing, recency decay, `wait`-mode `wrongTries`, transition vs wrong-notes vs intonation vs reinforce diagnosis, open-string exclusion, habit clearing, custom-song mismatch filtering, 2-stage/1-stage songs, maintenance plans, grouping, rep gating, unlocking, replay safety, and level-ups. |
| `src/store/db.ts` *(modify)* | Add optional `masteryPlan?: MasteryPlan` to `SongProgress`. |
| `src/store/stats.ts` *(modify)* | Export `useSongAttempts(songId: SongId): SongAttempt[] | undefined` hook via `useLiveQuery`. |
| `src/store/songProgress.ts` *(modify)* | Validate/clamp `masteryPlan` in `normalizeSongProgress`; ensure `resetSongProgress` clears it. |
| `src/store/backup.ts` *(modify)* | Parse optional `masteryPlan` in `parseSongProgress` while remaining backwards-compatible with v1 backups. |
| `src/store/songProgress.test.ts`, `src/store/backup.test.ts` *(modify)* | Tests for `masteryPlan` persistence, normalization/clamping, malformed dropping, `structureKey` invalidation, and backup round-trip / legacy v1 import. |
| `src/features/practice/practiceState.ts` *(modify)* | Add `{ mode: 'mastery'; stepIndex: number }` to `Setup`, `masteryPlan` to `Practice`, `activeMasteryStep`, `MasteryCheckinResult`, and `'mastery-step-done'` / `'mastery-paused'` / `masteryResult` on `ResultCard`. |
| `src/features/practice/ResultsCard.tsx` *(modify in Task 3 & 4)* | Task 3: temporary narrowing guard for `tsc -b`. Task 4: full `mastery-step-done`, `mastery-paused`, `masteryResult` level-up/celebration view, and clean-run `🎯 Open Mastery plan` button. |
| `src/features/practice/practiceState.test.ts` *(modify)* | Tests for all 6 Mastery step kinds' note slicing, follower modes, `attemptFrom` `measures` rules, and reducer `masteryPlan` updates. |
| `src/features/practice/MasteryJourneyCard.tsx` *(create)* | Section Health Map (4 tiers), clickable inline Section Inspector, stale-data `"Update plan"` banner, progress bar, and Diagnostic Suzuki Plan checklist pills. |
| `src/features/practice/PracticePage.tsx` *(modify)* | Wire `useSongAttempts`, `🎯 Mastery plan` tab, auto-refresh vs update banner, drill rep gating + `basedOnLatestAttemptAt` bumping, tuning cue & slow tip, full-song Mastery check-in (level-ups + next plan + `polishRound` sync + ladder frontier), and safe `Play again`/`Listen first` fallback. |
| `src/features/practice/SongListPage.tsx` *(modify)* | Display `🏆 Mastered` or `🎯 X/Y mastered` badge on `SongCard` when `masteryAnalysis.unlocked`. |
| `src/features/practice/practice.css` *(modify)* | Styles for Section Health Map tiles, inline Section Inspector, stale-data update banner, strategy badges, tuning cue callout, and `SongCard` mastery badge. |
| `src/features/practice/practice.test.tsx` *(modify)* | End-to-end integration tests for Mastery tab unlock, Section Health Map + Inspector, diagnostic drill execution + tuning-focus 90% gate, stale-data auto-refresh vs mid-plan update banner (and non-staleness of Mastery's own drills), full-song check-in level-ups + next plan + `Listen first`/`Play again` safety, maintenance mode when all mastered, and `SongListPage` mastery badge. |

---

### Task 1: Historical Song Mastery Analysis Engine & Diagnostic Plan Builder

**Files:**
- Create: `src/music/masteryAnalysis.ts`
- Create: `src/music/masteryAnalysis.test.ts`

**Interfaces:**
- Consumes: `NoteResult`, `PracticeMode` (`src/music/results.ts`), `SongPlan` (`src/music/sections.ts`), `playableNotes`, `Song` (`src/music/song.ts`), `noteIssueWeight`, `smoothnessScore`, `POLISH_CLEAN_THRESHOLD` (`src/music/songAnalysis.ts`), `FINGER_SPOTS`, `primaryPlacement`, `SpotId`, `ViolinString` (`src/music/violin.ts`).
- Produces (`src/music/masteryAnalysis.ts`):
  - Constants:
    - `MASTERY_MIN_FULL_RUNS = 2`
    - `MASTERY_FULL_RUN_WINDOW = 8`
    - `MASTERY_RECENCY_DECAY = 0.72`
    - `MASTERY_DRILL_WINDOW = 6`
    - `MASTERY_TUNING_FULL_RUN_WINDOW = 4`
    - `MASTERY_TUNING_MIN_SAMPLES = 3`
    - `MASTERY_TUNING_CENTS = 10`
    - `MASTERY_TUNING_LATEST_CENTS = 8`
    - `MASTERY_MAX_PRIORITY_SPOTS = 3`
    - `MASTERY_TUNING_THRESHOLD = 0.9`
    - `MASTERY_ISOLATE_REPS = 3`, `MASTERY_STITCH_REPS = 2`, `MASTERY_TRANSITION_REPS = 3`, `MASTERY_TUNING_REPS = 3`, `MASTERY_REINFORCE_REPS = 2`, `MASTERY_FULL_SONG_REPS = 1`
  - Types:
    - `AttemptRecord`: `{ startedAt: number; mode: PracticeMode; measures?: readonly [number, number]; results: readonly NoteResult[]; accuracy: number }`
    - `MasteryTier = 'mastered' | 'growing' | 'shaky' | 'needs-work'`
    - `SectionDiagnosis = 'mastered' | 'wrong-notes' | 'transition' | 'intonation' | 'reinforce'`
    - `MasteryTrend = 'improving' | 'slipping' | 'steady' | 'new'`
    - `SectionTuningHabit`: `{ string: ViolinString; spot: Exclude<SpotId, 'open'>; avgCents: number; count: number }`
    - `SectionMastery`: `{ sectionIndex: number; label: string; measureRange: readonly [number, number]; fullSongRuns: number; fullSongHealth: number; latestFullSongSmoothness: number | null; latestHadWrongOrHesitation: boolean; recentWrongRuns: number; recentOutOfTuneRuns: number; drillRuns: number; drillHealth: number | null; trend: MasteryTrend; tuningHabit: SectionTuningHabit | null; troubleMeasures: number[]; tier: MasteryTier; diagnosis: SectionDiagnosis; priorityScore: number; summary: string }`
    - `SongMasteryAnalysis`: `{ fullSongRunCount: number; unlocked: boolean; masteredCount: number; totalSections: number; allMastered: boolean; overallHealth: number; sections: SectionMastery[]; latestAttemptAt: number; attemptCount: number }`
    - `MasteryStepKind = 'isolate' | 'stitch' | 'transition' | 'tuning-focus' | 'reinforce' | 'full-song'`
    - `MasteryStep`: `{ kind: MasteryStepKind; stageIndex: number; sectionIndex: number; groupId?: number; targetSectionIndices: number[]; diagnosis: SectionDiagnosis; repsRequired: number; repsDone: number; completed: boolean; suggestSlow?: boolean; tuningCue?: string; reason: string }`
    - `MasteryPlan`: `{ generatedAt: number; basedOnLatestAttemptAt: number; sourceMode: 'wait' | 'play-through'; isMaintenance: boolean; baselineTiers: Record<number, MasteryTier>; steps: MasteryStep[]; currentStepIndex: number; completed: boolean; updatedAt: number }`
    - `BuildMasteryPlanOptions`: `{ now: number; sourceMode: 'wait' | 'play-through' }`
    - `MasteryRepCheck = { passed: boolean; reason: 'ok' | 'wrong-note' | 'tuning' | 'smoothness' }`
    - `MasteryAdvanceOutcome = { kind: 'rep'; plan: MasteryPlan; repsDone: number; repsRequired: number } | { kind: 'step-done'; plan: MasteryPlan; completedStepIndex: number; nextStepIndex: number } | { kind: 'plan-done'; plan: MasteryPlan }`
    - `MasteryLevelUp`: `{ sectionIndex: number; label: string; fromTier: MasteryTier; toTier: MasteryTier }`
  - Functions:
    - `analyzeSongHistory(song: Song, plan: SongPlan, attempts: readonly AttemptRecord[]): SongMasteryAnalysis`
    - `buildMasteryPlan(song: Song, plan: SongPlan, analysis: SongMasteryAnalysis, opts: BuildMasteryPlanOptions): MasteryPlan | null`
    - `checkMasteryRep(kind: Exclude<MasteryStepKind, 'full-song'>, results: readonly NoteResult[]): MasteryRepCheck`
    - `isMasteryStepUnlocked(masteryPlan: MasteryPlan, stepIndex: number): boolean`
    - `advanceMasteryRep(masteryPlan: MasteryPlan, stepIndex: number, now: number): MasteryAdvanceOutcome`
    - `saveMasteryPartialReps(masteryPlan: MasteryPlan, stepIndex: number, repsDone: number, now: number): MasteryPlan`
    - `masteryProgressFraction(masteryPlan: MasteryPlan): number`
    - `hasMasteryPlanProgress(masteryPlan: MasteryPlan): boolean`
    - `isMasteryPlanStale(masteryPlan: MasteryPlan, analysis: SongMasteryAnalysis): boolean`
    - `acknowledgeMasteryAttempt(masteryPlan: MasteryPlan, attemptStartedAt: number, now: number): MasteryPlan`
    - `computeMasteryLevelUps(baselineTiers: Readonly<Record<number, MasteryTier>>, sections: readonly SectionMastery[]): MasteryLevelUp[]`
    - `masteryStepLabel(step: MasteryStep, plan: SongPlan): string`
    - `findMasteryStepForSection(masteryPlan: MasteryPlan, sectionIndex: number): number | null`

- [ ] **Step 1: Write failing tests in `src/music/masteryAnalysis.test.ts`**

Cover all behaviors below using `BUILTIN_SONGS` (`twinkle`: 6 → 3 → 1; `lightly-row`: 8 → 4 → 2 → 1) and helper songs for 2-stage and 1-stage cases:
1. **Unlock & edit-safety (Review Focus):**
   - `< 2` full-song runs -> `unlocked: false`, `buildMasteryPlan` returns `null`.
   - Attempts whose `expected` MIDI mismatches `playableNotes(song)` (stale custom-song edit) or with `< 80%` coverage (3-note false start) are ignored and do not unlock Mastery or skew section health.
2. **Rolling health, `wait`-mode `wrongTries`, tiers & trends:**
   - 2 clean full-song runs -> all sections `mastered`, `allMastered: true`, `buildMasteryPlan` returns 1-step maintenance plan (`isMaintenance: true`, single `full-song` step unlocked immediately).
   - Recency weighting: improving section (rough earlier runs, clean recent runs) yields higher `fullSongHealth` than reverse order and `trend: 'improving'`; declining section yields `trend: 'slipping'`.
   - `wait`-mode hesitations (`verdict: 'correct', wrongTries: [midi(70)]`) increment `recentWrongRuns`: 2 runs with heavy hesitations (`fullSongHealth < 0.85`) -> `needs-work`; 2 runs with a single momentary slip on 7 notes (`fullSongHealth >= 0.85`) -> `shaky` (not `needs-work`), still diagnosed `'wrong-notes'`.
3. **Diagnostic classification & open-string exclusion (Review Focus):**
   - Section with `>= 2` clean recent drills (`drillHealth >= 0.85`) yet full-song mistakes -> diagnosed `'transition'` (on 3+ stage song) and emits Stage 1 `'transition'` step (`repsRequired: 3`), skipping Stage 0 isolation.
   - Section with chronic wrong notes and no clean drills -> diagnosed `'wrong-notes'`, emits `'isolate'` (`repsRequired: 3, suggestSlow: true`) + `'stitch'` (`repsRequired: 2`).
   - Section with recurring sharp fingered note (`>= 3` samples, weighted `avgCents >= 10`, latest `>= 8`) and right notes -> diagnosed `'intonation'`, emits `'tuning-focus'` (`repsRequired: 3, suggestSlow: true`, populated `tuningCue`).
   - **Review Focus:** Open string (`spot === 'open'`) played +25¢ sharp across 4 runs does NOT produce a `tuningHabit`, does NOT block `mastered` (if in tolerance or otherwise clean), and does NOT emit `tuning-focus` for an open string.
   - **Review Focus:** Previously sharp fingered note (`+20¢` in runs 1–2) played cleanly (`+2¢` in latest run) clears `tuningHabit` to `null`.
   - `growing` section with no dominant failure mode -> diagnosed `'reinforce'`, emits Stage 1 `'reinforce'` (`repsRequired: 2`).
4. **Suzuki grouping, deduplication, top-3 cap, and 2-stage/1-stage handling:**
   - Top-3 priority cap when 5 sections are non-mastered.
   - Phrase deduplication: `wrong-notes` spot + `transition` spot in the SAME Stage 1 phrase emits `isolate` (3×) followed by ONE shared Stage 1 `transition` (3×) sharing `groupId` (never emitting Stage 1 twice).
   - 2-stage song omits Stage 1 `stitch`/`transition` steps (`wrong-notes` -> `isolate` 3×, `reinforce` -> `reinforce` on Stage 0 2×); 1-stage song returns `null`.
5. **Rep gating, unlocking, replay safety & level-ups:**
   - `checkMasteryRep('tuning-focus', ...)` rejects any wrong try (`'wrong-note'`), rejects `smoothness < 0.90` (`'tuning'`), passes `>= 0.90` with 0 wrong tries (`'ok'`); `checkMasteryRep('isolate', ...)` enforces zero wrong tries + `>= 0.85`; `stitch`/`transition`/`reinforce` enforce `>= 0.85`.
   - Unlocking: `isolate`, standalone `transition`, `tuning-focus`, `reinforce` start unlocked; `stitch` (and `transition` sharing `groupId` with `isolate` steps) stays locked until its group's `isolate` steps finish; `full-song` stays locked until all drills finish.
   - Replaying a completed step via `advanceMasteryRep` preserves `completed: true` and `currentStepIndex`.
   - `computeMasteryLevelUps` returns only upward tier transitions (`needs-work` -> `shaky`/`growing`/`mastered`, `shaky` -> `growing`/`mastered`, `growing` -> `mastered`), ignoring flat or downward moves.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/music/masteryAnalysis.test.ts`
Expected: FAIL (module `src/music/masteryAnalysis` not found).

- [ ] **Step 3: Implement `src/music/masteryAnalysis.ts`**

Implement all exported constants, types, and pure functions per the spec:
- Use `Map<number, NoteResult>` per attempt, checking `notes[r.index]?.midi === r.expected` and `matched.length >= Math.ceil(sec.noteCount * 0.8)`.
- Use `song.measures[note.measureIndex]?.[note.noteIndex]?.fingering` falling back to `primaryPlacement(note.midi)` for placement lookup, skipping `spot === 'open'` for `tuningHabit`.
- Compute recency-weighted cents across the last `MASTERY_TUNING_FULL_RUN_WINDOW` full-song runs plus subsequent drills (`startedAt >= oldestOfThose4.startedAt`), weighted by `MASTERY_RECENCY_DECAY^age` in chronological order, and verify `Math.abs(latestSpotAvgCents) >= MASTERY_TUNING_LATEST_CENTS`.
- Format `tuningCue` cleanly from `FINGER_SPOTS` / string name and direction (sharp -> *"roll back toward the scroll"*, flat -> *"reach toward the bridge"*).
- `acknowledgeMasteryAttempt(plan, attemptStartedAt, now)` updates `basedOnLatestAttemptAt: Math.max(plan.basedOnLatestAttemptAt, attemptStartedAt)` and `updatedAt: now`.

- [ ] **Step 4: Run tests and check**

Run: `npx vitest run src/music/masteryAnalysis.test.ts`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```bash
git add src/music/masteryAnalysis.ts src/music/masteryAnalysis.test.ts
git commit -m "feat: add historical song mastery analysis engine and diagnostic plan builder"
```

---

### Task 2: Persist `masteryPlan`, Live `useSongAttempts` Hook, Normalization & Backups

**Files:**
- Modify: `src/store/db.ts:69-85`
- Modify: `src/store/stats.ts:250-280`
- Modify: `src/store/songProgress.ts:1-245`
- Modify: `src/store/backup.ts:35-45,250-330`
- Modify: `src/store/songProgress.test.ts`
- Modify: `src/store/backup.test.ts`

**Interfaces:**
- Consumes: `MasteryPlan`, `MasteryStep`, `MasteryStepKind`, `MasteryTier`, `SectionDiagnosis` (`src/music/masteryAnalysis.ts`), `SongPlan` (`src/music/sections.ts`).
- Produces:
  - `SongProgress.masteryPlan?: MasteryPlan` (`src/store/db.ts`)
  - `useSongAttempts(songId: SongId): SongAttempt[] | undefined` (`src/store/stats.ts`)
  - `normalizeSongProgress` validates & clamps `masteryPlan` (`src/store/songProgress.ts`)
  - `exportBackup` / `importBackup` round-trips `masteryPlan` and stays backwards-compatible with v1 backups omitting it (`src/store/backup.ts`)

- [ ] **Step 1: Write failing tests in `src/store/songProgress.test.ts` and `src/store/backup.test.ts`**

Add tests covering:
1. Persisting and loading `SongProgress` with both `polishRound` and `masteryPlan`; `resetSongProgress` clears both alongside ladder progress.
2. **Review Focus test:** `normalizeSongProgress` drops a malformed or out-of-bounds `masteryPlan` (bad `stageIndex`/`sectionIndex`, invalid `kind`, empty `steps`) without disturbing valid ladder progress or `polishRound`; clamps out-of-range `repsDone` and `currentStepIndex`; drops `masteryPlan` when `structureKey` changes.
3. **Review Focus test:** `exportBackup` / `importBackup` round-trips `masteryPlan` intact (including `baselineTiers`, `targetSectionIndices`, `suggestSlow`, `tuningCue`), AND importing a legacy v1 JSON backup whose `songProgress` lacks `masteryPlan` succeeds cleanly.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/store/songProgress.test.ts src/store/backup.test.ts`
Expected: FAIL (`masteryPlan` not on `SongProgress` / not normalized / not parsed in backup).

- [ ] **Step 3: Implement changes in `db.ts`, `stats.ts`, `songProgress.ts`, and `backup.ts`**

1. `src/store/db.ts`: import `type { MasteryPlan } from '../music/masteryAnalysis'` and add `masteryPlan?: MasteryPlan` to `SongProgress` (do NOT bump Dexie schema version).
2. `src/store/stats.ts`: export `useSongAttempts(songId: SongId): SongAttempt[] | undefined` using `useLiveQuery(() => db.songAttempts.where('songId').equals(songId).toArray(), [songId])`.
3. `src/store/songProgress.ts`:
   - Add `normalizeMasteryPlan(masteryPlan: MasteryPlan | undefined, plan: SongPlan): MasteryPlan | undefined`: validates `plan.stages.length > 1`, non-empty `steps`, valid `sourceMode`, valid step `kind` (`'isolate' | 'stitch' | 'transition' | 'tuning-focus' | 'reinforce' | 'full-song'`), valid `diagnosis`, in-bounds `stageIndex`/`sectionIndex`, `repsRequired >= 1`, finite `repsDone`/`currentStepIndex`; clamps `repsDone` to `[0, repsRequired]` and `currentStepIndex` to `[0, steps.length - 1]`.
   - Wire `normalizeMasteryPlan` into `normalizeSongProgress` (omitting `masteryPlan` key when `undefined`).
4. `src/store/backup.ts`:
   - Add `parseMasteryStep` and `parseMasteryPlan` (validating `baselineTiers` record entries, `targetSectionIndices`, optional `groupId`/`suggestSlow`/`tuningCue`, etc.).
   - In `parseSongProgress`, parse optional `masteryPlan`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/store/songProgress.test.ts src/store/backup.test.ts && npm run typecheck`
Expected: PASS and 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/store/db.ts src/store/stats.ts src/store/songProgress.ts src/store/backup.ts src/store/songProgress.test.ts src/store/backup.test.ts
git commit -m "feat: persist and normalize masteryPlan in songProgress, backups, and add useSongAttempts"
```

---

### Task 3: Extend Practice State Machine for Mastery Mode

**Files:**
- Modify: `src/features/practice/practiceState.ts`
- Modify: `src/features/practice/ResultsCard.tsx` *(temporary 1-line narrowing guard so `tsc -b` stays green until Task 4)*
- Modify: `src/features/practice/practiceState.test.ts`

**Interfaces:**
- Consumes: `MasteryPlan`, `MasteryStep`, `MasteryStepKind`, `MasteryLevelUp` (`src/music/masteryAnalysis.ts`), `SongPlan`, `SongSection`, `SongStage` (`src/music/sections.ts`).
- Produces (`src/features/practice/practiceState.ts`):
  - `Setup = { mode: 'guided'; stageIndex: number; sectionIndex: number } | { mode: 'polish'; stepIndex: number } | { mode: 'mastery'; stepIndex: number } | { mode: 'play-through' }`
  - `Practice`: adds `masteryPlan?: MasteryPlan`
  - `PracticeAction = FollowerEvent | { type: 'setup'; setup: Setup; polishRound?: PolishRound; masteryPlan?: MasteryPlan }`
  - `activeMasteryStep(masteryPlan: MasteryPlan | undefined, setup: Setup): MasteryStep | undefined`
  - Updated `activeStage`, `activeSection`, `practiceNotes`, `initPractice`, `practiceReducer`, `attemptFrom` accepting optional `masteryPlan?: MasteryPlan`
  - `MasteryCheckinResult = { masteredCount: number; totalSections: number; allMastered: boolean; levelUps: readonly MasteryLevelUp[]; nextStepCount: number; hasRoughPolishSpots: boolean }`
  - `ResultCard`:
    - adds `{ kind: 'mastery-step-done'; stepIndex: number; stepKind: Exclude<MasteryStepKind, 'full-song'>; stepLabel: string; nextStepIndex: number; nextStepLabel: string; nextStepKind: MasteryStepKind; repsRequired: number; stars: Stars }`
    - adds `{ kind: 'mastery-paused'; stepIndex: number; stepLabel: string; repsDone: number; repsRequired: number; replaying?: boolean }`
    - extends `'song'` with `masteryResult?: MasteryCheckinResult` and `canOpenMastery?: boolean`

- [ ] **Step 1: Write failing tests in `src/features/practice/practiceState.test.ts`**

Add tests covering:
1. **Review Focus test:** Mastery drill steps (`isolate`, `stitch`, `transition`, `tuning-focus`, `reinforce`) slice follower notes to their `stageIndex`/`sectionIndex`, use `follower.mode === 'loop'`, and `attemptFrom` records `measures` equal to `section.measureRange` (so `songStats` ignores them).
2. **Review Focus test:** Mastery `full-song` check-in step uses all song notes, honors `masteryPlan.sourceMode` (`'wait'` and `'play-through'`), records `measures: undefined` when completed (so `songStats` counts it), and records partial `[from, to]` `measures` when stopped early.
3. `practiceReducer` handles `{ type: 'setup', setup: { mode: 'mastery', stepIndex }, masteryPlan }` (preserving `state.masteryPlan` when omitted and clearing when explicitly passed `masteryPlan: undefined`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/practice/practiceState.test.ts`
Expected: FAIL (type errors / missing `'mastery'` support).

- [ ] **Step 3: Implement updates in `src/features/practice/practiceState.ts` and temporary guard in `ResultsCard.tsx`**

- Extend `Setup`, `Practice`, `PracticeAction`, `activeMasteryStep`, `activeStage`, `activeSection`, `practiceNotes`, `followerModeFor`, `initPractice`, `practiceReducer`, `attemptFrom`, and `ResultCard`.
  - `followerModeFor`: when `setup.mode === 'mastery'`, return `step?.kind === 'full-song' ? (masteryPlan?.sourceMode ?? 'wait') : 'loop'`.
  - `attemptFrom`: `isPartialSection` includes `(setup.mode === 'mastery' && masteryStep !== undefined && masteryStep.kind !== 'full-song')`.
- In `src/features/practice/ResultsCard.tsx`, add `if (card.kind !== 'song') return null` right before `const { summary, ... } = card` so `tsc -b` stays green until Task 4 renders `'mastery-step-done'` and `'mastery-paused'`.

- [ ] **Step 4: Run tests and full check**

Run: `npx vitest run src/features/practice/practiceState.test.ts && npm run check`
Expected: PASS and 0 warnings/errors.

- [ ] **Step 5: Commit**

```bash
git add src/features/practice/practiceState.ts src/features/practice/ResultsCard.tsx src/features/practice/practiceState.test.ts
git commit -m "feat: add mastery mode state, follower mode, and attempt recording to practiceState"
```

---

### Task 4: `MasteryJourneyCard`, `ResultsCard`, `PracticePage`, `SongListPage`, CSS & Integration Tests

**Files:**
- Create: `src/features/practice/MasteryJourneyCard.tsx`
- Modify: `src/features/practice/ResultsCard.tsx`
- Modify: `src/features/practice/PracticePage.tsx`
- Modify: `src/features/practice/SongListPage.tsx`
- Modify: `src/features/practice/practice.css`
- Modify: `src/features/practice/practice.test.tsx`

**Interfaces:**
- Consumes: All exports from `src/music/masteryAnalysis.ts`, `useSongAttempts` (`src/store/stats.ts`), updated `Setup`, `Practice`, `ResultCard`, `MasteryCheckinResult`, `activeMasteryStep` (`src/features/practice/practiceState.ts`).
- Produces:
  - `MasteryJourneyCard` (`src/features/practice/MasteryJourneyCard.tsx`):
    ```ts
    export interface MasteryJourneyCardProps {
      analysis: SongMasteryAnalysis
      masteryPlan: MasteryPlan
      plan: SongPlan
      selectedStepIndex: number
      hasNewerData: boolean
      onSelectStep(stepIndex: number): void
      onRefreshPlan(): void
      onPracticeSection(sectionIndex: number): void
    }
    ```
  - Updated `ResultsCardProps`: adds `onStartMastery(stepIndex?: number): void` and `onListenMasteryStep(stepIndex: number): void`.
  - Complete Part 2 Mastery Plan user flow in `PracticePage.tsx` and mastery badge in `SongListPage.tsx`.

- [ ] **Step 1: Write failing integration tests in `src/features/practice/practice.test.tsx`**

Add end-to-end integration tests:
1. **`unlocks Mastery plan tab after 2 full-song runs, shows Section Health Map + inline Inspector, and keeps Polish latest run as default`**:
   - Seed Twinkle with 2 full-song attempts (Part 1 with wrong notes, Part 5 clean, others clean) plus an active `polishRound`; open Twinkle -> still auto-opens in `Polish latest run`, while `🎯 Mastery plan` radio tab is visible.
   - Click `🎯 Mastery plan` -> renders Section Health Map (`5 of 6 sections mastered` or matching counts), click Part 1 tile -> inline inspector shows diagnosis & `"Practice Part 1"` button.
2. **`executes diagnostic Suzuki steps (tuning-focus 90% gate & transition phrase), keeps Mastery drills from triggering stale banner, and celebrates level-ups on full-song check-in`**:
   - Seed Twinkle with history producing a `tuning-focus` step (with `tuningCue` displayed in the controls bar and `🐌` slow tip) AND a `transition` step (Stage 1 phrase, 3×).
   - Verify a failed rep on `tuning-focus` (wrong note or heavy out-of-tune) does NOT trigger `"New practice data ready"` banner *(Review Focus test!)*, while 3 clean reps pass and unlock `full-song`.
   - Complete the `full-song` check-in cleanly -> `ResultsCard` displays `🏆 Song Mastered!` / level-up list, persists updated maintenance `masteryPlan`, and clears `polishRound`.
   - **Review Focus test:** Click `👂 Listen first` (and test `🎻 Play again`) on the Mastery check-in `ResultsCard` -> exits cleanly to full-song fallback without cropping staff or entering `'loop'` mode.
3. **`auto-refreshes untouched Mastery plan on external practice and shows Update plan banner when mid-plan`**:
   - Open Mastery plan (untouched), switch to `Play full song` and record a new attempt, switch back to `🎯 Mastery plan` -> automatically refreshes `basedOnLatestAttemptAt`.
   - Complete 1 rep inside Mastery plan (`hasProgress === true`), record an external attempt in `Play full song`, switch back to `🎯 Mastery plan` -> preserves the `1/3` step progress and displays `"New practice data ready"` + `"🔄 Update plan"` button; clicking `"🔄 Update plan"` regenerates the plan from the newest history.
4. **`SongListPage displays mastery badge for songs with 2+ full-song runs`**:
   - Seed Twinkle with 2 clean full-song runs (`🏆 Mastered`) and Lightly Row with 2 mixed runs (`🎯 X/8 mastered`); render `/songs` and assert both badges appear alongside stars.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/practice/practice.test.tsx`
Expected: FAIL (missing Mastery UI and wiring).

- [ ] **Step 3: Implement `MasteryJourneyCard.tsx`, `ResultsCard.tsx`, `PracticePage.tsx`, `SongListPage.tsx`, and `practice.css`**

1. **`MasteryJourneyCard.tsx`:**
   - Outer `<section className="card practice-journey" aria-label="Mastery plan">`.
   - Header: `🏆 Song Mastered!` when `analysis.allMastered`, else `Mastery plan` + `${analysis.masteredCount} of ${analysis.totalSections} sections mastered · ${analysis.fullSongRunCount} full-song runs`.
   - When `hasNewerData && hasMasteryPlanProgress(masteryPlan)`: inline banner `"New practice data ready"` + `<button className="secondary" onClick={onRefreshPlan}>🔄 Update plan</button>`.
   - **Section Health Map:** `<ol className="mastery-map" aria-label="Section health map">` with clickable buttons per `SectionMastery` colored by `is-${sec.tier}` (`✓` mastered, `↗` growing, `~` shaky, `!` needs work). Clicking toggles local `inspectedSection: number | null`.
   - **Inline Section Inspector:** When a section is selected, shows its label, measure range, tier + trend, full-song smoothness % (and drill smoothness % if `drillRuns > 0`), `sec.summary`, and `<button className="secondary" onClick={() => onPracticeSection(sec.sectionIndex)}>Practice {sec.label}</button>`.
   - `<progress className="journey-progress" value={Math.round(masteryProgressFraction(masteryPlan) * 100)} max={100} aria-label="Overall mastery plan progress" />`.
   - **Plan steps list:** `<ol className="journey-sections" aria-label="Mastery steps">` rendering each `MasteryStep` with `✓` / `▶` / `🔒`, `masteryStepLabel(step, plan)`, concise strategy tag (`slow` / `stitch` / `transition` / `tuning` / `refresh`), and partial rep badge when `!step.completed && step.repsDone > 0`.
2. **`ResultsCard.tsx`:**
   - Replace Task 3's temporary guard with full `'mastery-step-done'` and `'mastery-paused'` cards (mirroring `'polish-step-done'` and `'polish-paused'`, including `replaying` copy).
   - In `'song'` card:
     - When `card.masteryResult`: show mastery check-in heading (`🏆 Song Mastered!` when `allMastered`, or `🎯 Mastery updated!`), list any `levelUps` (`Part 2: Needs work → Growing!`), show `masteredCount of totalSections sections mastered`, primary CTA `🎯 Continue Mastery plan` (calling `onStartMastery(0)`), and secondary `✨ Polish this run` button when `polishOffer` is present.
     - When `!card.masteryResult && card.canOpenMastery` (clean full-song run outside Mastery mode while Mastery has non-mastered sections): show secondary `🎯 Open Mastery plan` button calling `onStartMastery()`.
3. **`PracticePage.tsx`:**
   - Load `const songAttempts = useSongAttempts(song.id) ?? []` and memoize `masteryAnalysis = analyzeSongHistory(song, plan, songAttempts)`.
   - Mode bar: render `🎯 Mastery plan` radio button when `masteryAnalysis.unlocked && plan.stages.length > 1`.
   - `openMasteryMode(stepIndex?: number)`:
     - Check `existing = progress.masteryPlan`.
     - If `!existing || existing.completed || (isMasteryPlanStale(existing, masteryAnalysis) && !hasMasteryPlanProgress(existing))`: build fresh `nextPlan = buildMasteryPlan(song, plan, masteryAnalysis, { now, sourceMode })`, persist on `progress`, and `choose({ mode: 'mastery', stepIndex: stepIndex ?? 0 }, undefined, nextPlan)`.
     - Else select `target = stepIndex ?? existing.currentStepIndex` (if unlocked), persist `currentStepIndex` if changed, and `choose({ mode: 'mastery', stepIndex: target }, undefined, existing)`.
   - Inside `endAttempt` for `setup.mode === 'mastery'`:
     - For drill steps (`kind !== 'full-song'`):
       - Whenever `done` is saved (passed, failed, or stopped partial), bump `basedOnLatestAttemptAt` via `acknowledgeMasteryAttempt(round, done.attempt.startedAt, now)` and persist so Mastery's own drills never mark the plan stale!
       - Gate completed reps with `checkMasteryRep(step.kind, currentFollower.results)` (showing distinct retry messages for `'wrong-note'`, `'tuning'`, and `'smoothness'`).
       - Advance via `advanceMasteryRep` (respecting the completed-step replay rule in transient `phase.repsDone`).
     - For Mastery `full-song` check-in (`finishedSong === true`):
       - Run `updatedAnalysis = analyzeSongHistory(song, plan, [...songAttempts, done.attempt])`.
       - Compute `levelUps = computeMasteryLevelUps(activeMasteryPlan.baselineTiers, updatedAnalysis.sections)`.
       - Build and persist `nextMasteryPlan = buildMasteryPlan(song, plan, updatedAnalysis, { now, sourceMode })`.
       - Also refresh `polishRound` from this full-song run (keeping *Polish latest run* synced) and advance ladder `completed` if at final frontier & clean.
       - Show `ResultsCard` with `masteryResult` (and `polishOffer` if rough spots exist).
     - Apply the same `fullSongFallback()` helper to BOTH `polish` AND `mastery` when `showingSongResults` so `Play again` and `Listen first` always exit cleanly without stale `setup.stepIndex`!
   - In the practice controls section bar for `setup.mode === 'mastery'`: render `step.reason`, `step.tuningCue` (if set), and `🐌 Tip: try listening slowly first` when `step.suggestSlow` is true.
   - Disable `canTapToShortSection` when `setup.mode === 'mastery'`.
4. **`SongListPage.tsx`:**
   - Use `useSongAttempts(song.id)` + `analyzeSongHistory(song, plan, attempts ?? [])` inside `SongCard`; when `analysis.unlocked && plan.stages.length > 1`, render `<span className="song-card-mastery">{analysis.allMastered ? '🏆 Mastered' : `🎯 ${analysis.masteredCount}/${analysis.totalSections} mastered`}</span>`.
5. **`practice.css`:**
   - Add clean, kid-friendly styles for `.mastery-map`, `.mastery-tile` (`is-mastered`, `is-growing`, `is-shaky`, `is-needs-work`), `.mastery-inspector`, `.mastery-stale-banner`, `.practice-tuning-cue`, `.practice-slow-tip`, `.practice-levelups`, and `.song-card-mastery`.

- [ ] **Step 4: Run full verification suite**

Run: `npm run check && npm run build`
Expected: `tsc -b` 0 errors, `oxlint` 0 warnings / 0 errors, all Vitest test files PASS, `vite build` succeeds cleanly.

- [ ] **Step 5: Commit**

```bash
git add src/features/practice/MasteryJourneyCard.tsx src/features/practice/ResultsCard.tsx src/features/practice/PracticePage.tsx src/features/practice/SongListPage.tsx src/features/practice/practice.css src/features/practice/practice.test.tsx
git commit -m "feat: add Mastery Plan UI, section health map, adaptive refresh, and song list badge"
```
