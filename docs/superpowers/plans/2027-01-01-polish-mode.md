# Post-Full-Song Polish Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a persistent, Suzuki-style Post-Full-Song Polish Mode (`isolate` 3× → `stitch` 2× → `full-song` 1×) backed by a reusable song section-analysis engine so finishing a full song with rough spots never loses memory of those spots.

**Architecture:** Introduce a pure domain module `src/music/songAnalysis.ts` that scores Stage 0 sections from `NoteResult[]` and generates/advances a typed `PolishRound` step sequence. Persist `polishRound?: PolishRound` on `SongProgress` in IndexedDB (tied to `structureKey`, backwards-compatible with existing backups), extend `practiceState.ts` with `{ mode: 'polish'; stepIndex: number }`, and wire a dedicated `PolishJourneyCard` plus updated `ResultsCard`, `PracticePage`, and `SongListPage`.

**Tech Stack:** TypeScript 6, React 19, Dexie 4 (IndexedDB), Vitest 5 + Testing Library, oxlint. Run checks with `npm run check` (`tsc -b && oxlint && vitest run`) and targeted tests with `npx vitest run <path>`.

**Spec:** `docs/superpowers/specs/2027-01-01-polish-mode-design.md`

## Global Constraints

- Zero Dexie schema version bump: store `polishRound?: PolishRound` as an optional field on `SongProgress` in `src/store/db.ts`.
- Backwards-compatible backups: `src/store/backup.ts` must continue importing v1 JSON backups that omit `polishRound`.
- No circular layer imports: `src/music/*` must not import from `src/features/*` or `src/store/*`.
- Exact spec thresholds and rep counts: `MAX_POLISH_SPOTS = 3`, `POLISH_ISOLATE_REPS = 3`, `POLISH_STITCH_REPS = 2`, `POLISH_FULL_SONG_REPS = 1`, `POLISH_CLEAN_THRESHOLD = 0.85`.
- Whole-song stats integrity: `isolate` and `stitch` attempts MUST record `measures` so `songStats` ignores them; completed `full-song` polish check-ins MUST omit `measures` (`undefined`) so `songStats` counts them.
- `npm run check` (`tsc -b && oxlint && vitest run`) must pass with 0 warnings and 0 errors.

## Review Focus

- **Replaying an already-completed polish step** (e.g. clicking a `✓` pill or "Play again" on `polish-step-done`) must not regress `currentStepIndex`, uncomplete finished steps, or re-lock unlocked `stitch`/`full-song` steps. *(Pinned in Task 1)*
- **Stale or malformed `polishRound` in IndexedDB or backups** (e.g. after a custom song's notes are edited, or an out-of-bounds `stageIndex`/`sectionIndex`, or a v1 backup missing `polishRound`) must safely drop/clamp `polishRound` without crashing `PracticePage` or `importBackup`. *(Pinned in Task 2)*
- **2-stage short songs and 1-stage tiny songs** must omit redundant `stitch` steps when Stage 1 is already the full song, and return `null` (never create a Polish round) when `plan.stages.length <= 1`. *(Pinned in Task 1)*
- **Whole-song stats isolation** — polish `isolate` and `stitch` attempts must always record `measures`, while completed polish `full-song` check-ins must record `measures: undefined` and honor `round.sourceMode`. *(Pinned in Task 3)*
- **Mid-step partial rep persistence & partial full-song stop protection** — stopping mid-step after ≥ 1 good rep must persist `repsDone` across reload, and stopping a full-song run early (`partial === true`) must never overwrite an existing saved `polishRound`. *(Pinned in Task 4)*

---

## File Map

| File | Responsibility |
|------|----------------|
| `src/music/songAnalysis.ts` *(create)* | Pure note weighting, `smoothnessScore`, section analysis, Suzuki `buildPolishRound`, Option A rep gating (`checkPolishRep`), step unlocking, and round progression helpers. |
| `src/music/songAnalysis.test.ts` *(create)* | Unit tests covering weighting, section scoring, Suzuki grouping/capping, 2-stage/1-stage songs, Option A rep checks, unlocking, out-of-order completion, and replaying completed steps. |
| `src/store/db.ts` *(modify)* | Add optional `polishRound?: PolishRound` to `SongProgress`. |
| `src/store/songProgress.ts` *(modify)* | Validate/clamp `polishRound` in `normalizeSongProgress`; add `dismissPolishRound`. |
| `src/store/backup.ts` *(modify)* | Parse optional `polishRound` in `parseSongProgress` while staying backwards-compatible with v1 backups. |
| `src/store/songProgress.test.ts`, `src/store/backup.test.ts` *(modify)* | Tests for `polishRound` normalization, dismissal, structure-change invalidation, and backup round-trip / legacy import. |
| `src/features/practice/practiceState.ts` *(modify)* | Add `{ mode: 'polish'; stepIndex: number }` to `Setup`, `polishRound` to `Practice`, `polish-step-done`/`polish-paused` and `polishOffer`/`polishedClean` to `ResultCard`, and update `attemptFrom`/selectors. |
| `src/features/practice/practiceState.test.ts` *(modify)* | Tests for polish step note slicing, follower mode selection (`loop` vs `sourceMode`), and `attemptFrom` `measures` recording. |
| `src/features/practice/PolishJourneyCard.tsx` *(create)* | Dedicated Polish Round progress card (header, Dismiss round button, progress bar, grouped spot + stitch + full-song checklist pills). |
| `src/features/practice/ResultsCard.tsx` *(modify)* | Render `polish-step-done`, `polish-paused`, before/after polish improvement banner, primary `✨ Polish tricky spots` CTA, and 1-to-1 spot jump pills. |
| `src/features/practice/PracticePage.tsx` *(modify)* | Wire Polish mode tab, auto-open active round, rep gating, Suzuki progression, full-song completion + ladder frontier coupling, partial-run preservation, and dismiss action. |
| `src/features/practice/SongListPage.tsx` *(modify)* | Display `✨ N spots to polish` / `✨ Full song ready` badge on `SongCard` when an active `polishRound` exists. |
| `src/features/practice/practice.css` *(modify)* | Styles for Polish Journey Card groups, dismiss button, polish comparison banner, mode tab badge, and `SongCard` polish indicator. |
| `src/features/practice/practice.test.tsx` *(modify)* | End-to-end integration tests for full-song → polish creation, spot jump memory, reload persistence, Suzuki isolate → stitch → full-song completion, Round 2 progress banner, dismiss, partial stop protection, and SongListPage badge. |

---

### Task 1: Song Analysis Engine & Suzuki Polish Round Builder

**Files:**
- Create: `src/music/songAnalysis.ts`
- Create: `src/music/songAnalysis.test.ts`

**Interfaces:**
- Consumes: `NoteResult` (`src/music/results.ts`), `accuracy` (`src/music/scoreFollower.ts`), `SongPlan`, `SongSection` (`src/music/sections.ts`), `playableNotes`, `Song` (`src/music/song.ts`).
- Produces (`src/music/songAnalysis.ts`):
  - Constants:
    - `MAX_POLISH_SPOTS = 3`
    - `POLISH_ISOLATE_REPS = 3`
    - `POLISH_STITCH_REPS = 2`
    - `POLISH_FULL_SONG_REPS = 1`
    - `POLISH_CLEAN_THRESHOLD = 0.85`
  - Types:
    - `SectionIssueReason = 'wrong-notes' | 'hesitations' | 'intonation' | 'clean'`
    - `SectionAnalysis`: `{ sectionIndex: number; measureRange: readonly [number, number]; judgedNotes: number; issueScore: number; wrongOrMissedCount: number; hesitationCount: number; outOfTuneCount: number; accuracy: number; troubleMeasures: number[]; primaryReason: SectionIssueReason }`
    - `PolishStepKind = 'isolate' | 'stitch' | 'full-song'`
    - `PolishStep`: `{ kind: PolishStepKind; stageIndex: number; sectionIndex: number; groupId?: number; repsRequired: number; repsDone: number; completed: boolean; troubleMeasures: number[]; reason: string }`
    - `PolishRound`: `{ sourceAttemptAt: number; sourceMode: 'wait' | 'play-through'; sourceRoughCount: number; previousRoughCount?: number; roundNumber: number; steps: PolishStep[]; currentStepIndex: number; completed: boolean; updatedAt: number }`
    - `BuildPolishRoundOptions`: `{ now: number; sourceMode: 'wait' | 'play-through'; previousRoughCount?: number; previousRoundNumber?: number }`
    - `PolishRepCheck = { passed: boolean; reason: 'ok' | 'wrong-note' | 'smoothness' }`
    - `PolishAdvanceOutcome = { kind: 'rep'; round: PolishRound; repsDone: number; repsRequired: number } | { kind: 'step-done'; round: PolishRound; completedStepIndex: number; nextStepIndex: number } | { kind: 'round-done'; round: PolishRound }`
  - Functions:
    - `noteIssueWeight(r: NoteResult): number`
    - `smoothnessScore(results: readonly NoteResult[]): number`
    - `analyzeRunBySection(song: Song, plan: SongPlan, results: readonly NoteResult[]): SectionAnalysis[]`
    - `buildPolishRound(song: Song, plan: SongPlan, results: readonly NoteResult[], opts: BuildPolishRoundOptions): PolishRound | null`
    - `checkPolishRep(kind: 'isolate' | 'stitch', results: readonly NoteResult[]): PolishRepCheck`
    - `isPolishStepUnlocked(round: PolishRound, stepIndex: number): boolean`
    - `advancePolishRep(round: PolishRound, stepIndex: number, now: number): PolishAdvanceOutcome`
    - `savePolishPartialReps(round: PolishRound, stepIndex: number, repsDone: number, now: number): PolishRound`
    - `polishProgressFraction(round: PolishRound): number`
    - `remainingPolishDrillSteps(round: PolishRound): number`
    - `findPolishStepForMeasure(round: PolishRound, plan: SongPlan, measureIndex: number): number | null`
    - `polishStepLabel(step: PolishStep, plan: SongPlan): string`

- [ ] **Step 1: Write failing tests in `src/music/songAnalysis.test.ts`**

Cover all behaviors below using `BUILTIN_SONGS` (`twinkle` has 3 stages: 6 → 3 → 1; `lightly-row` has 4 stages: 8 → 4 → 2 → 1) and helper songs for 2-stage and 1-stage cases:
1. `noteIssueWeight` returns `0` for first-try `'correct'`, `1` for first-try `'out-of-tune'`, `2` for `'correct'` with `wrongTries: [midi(70)]`, `3` for `'out-of-tune'` with `wrongTries: [midi(70)]`, `3` for `'wrong-note'`, `3` for `'missed'`.
2. `analyzeRunBySection` on `twinkle` (42 notes, 6 Stage 0 sections of 7 notes each) with errors in Section 1 (note index 8 wrong-note, index 9 wrong-note -> measure 2) and Section 4 (note index 30 out-of-tune -> measure 8) returns 6 `SectionAnalysis` entries with `issueScore` `6` (`primaryReason: 'wrong-notes'`, `troubleMeasures: [2]`) for Section 1 and `1` (`primaryReason: 'intonation'`) for Section 4; partial prefix results only return sections with `judgedNotes > 0`.
3. `buildPolishRound` on `twinkle`:
   - Clean run returns `null`.
   - 1-stage tiny song (`A4:q B4:q C#5:q D5:q`) with errors returns `null`.
   - 2-stage short song (e.g. 2 short sections -> 1 full song) skips `stitch` steps and emits only `isolate` (3×) → `full-song` (1×).
   - Two rough Stage 0 sections inside the SAME Stage 1 phrase (Sections 0 and 1 in Stage 1 Section 0, with Section 1 worse than Section 0) plus one rough section in another phrase (Section 4 in Stage 1 Section 2, lower max score): orders Stage 1 Section 0 group first, lists its `isolate` steps in song order (`0`, then `1`, each `repsRequired: 3`), emits ONE shared `stitch` step (`stageIndex: 1, sectionIndex: 0, repsRequired: 2`), then Section 4 `isolate` (`3`) → Stage 1 Section 2 `stitch` (`2`), then `full-song` (`stageIndex: 2, sectionIndex: 0, repsRequired: 1`).
   - Caps at `MAX_POLISH_SPOTS = 3` when 5 Stage 0 sections have issues, selecting the top 3 by `issueScore` while recording `sourceRoughCount: 5`.
4. `checkPolishRep`:
   - `isolate`: rejects `{ wrongTries: [midi(70)], verdict: 'correct' }` with `{ passed: false, reason: 'wrong-note' }` even on a 7-note phrase where `smoothnessScore === 6.5/7 >= 0.85`; passes 1 first-try `out-of-tune` out of 7 notes (`6.5/7 >= 0.85`); rejects 3 first-try `out-of-tune` out of 7 notes (`5.5/7 < 0.85`) with `{ passed: false, reason: 'smoothness' }`.
   - `stitch`: passes 1 recovered `wrongTries` on a 14-note phrase (`13.5/14 >= 0.85`); rejects 5 stumbles out of 14 notes (`11.5/14 < 0.85`).
5. `isPolishStepUnlocked`, `advancePolishRep`, `savePolishPartialReps`, `findPolishStepForMeasure`:
   - All `isolate` steps start unlocked; `stitch` stays locked until every `isolate` step sharing its `groupId` is completed; `full-song` stays locked until all `isolate` and `stitch` steps are completed.
   - Completing an out-of-order `isolate` step marks it completed and sets `currentStepIndex` to its newly unlocked `stitch` step (if all isolates in that group are done) or the first incomplete unlocked step.
   - **Review Focus test:** Replaying an already-completed `isolate` or `stitch` step via `advancePolishRep` keeps `completed: true`, does not regress `currentStepIndex` backward, and leaves unlocked steps unlocked.
   - `savePolishPartialReps` saves `repsDone` clamped to `0..repsRequired - 1` on an incomplete step and never uncompletes a finished step.
   - `findPolishStepForMeasure` maps a 0-based measure index to its matching `isolate` step index or `null`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/music/songAnalysis.test.ts`
Expected: FAIL (module `src/music/songAnalysis` not found).

- [ ] **Step 3: Implement `src/music/songAnalysis.ts`**

Implement all exported constants, types, and pure functions in `src/music/songAnalysis.ts`:
- `smoothnessScore`: same scoring rule as `cleanRepScore` (`correct` + no `wrongTries` = 1, `correct` with `wrongTries` or `out-of-tune` = 0.5, else 0; returns 0 for empty).
- `buildPolishRound`:
  - Map each selected Stage 0 section to its parent Stage 1 section via `plan.stages[1].sections.findIndex(s => sec.startIndex >= s.startIndex && sec.endIndex <= s.endIndex)` when `plan.stages.length >= 3`.
  - Group selected spots by `parentIndex`, sort groups by `Math.max(...group.map(g => g.issueScore))` desc then `parentIndex` asc, sort spots inside each group by `sectionIndex` asc, assign `groupId = parentIndex` to those `isolate` steps and their trailing `stitch` step.
  - Format human-friendly `reason` copy: e.g. for `isolate` `"Measure 2 · 2 tricky notes"` (or `"Measures 2–3 · tuning"`), for `stitch` `"Put Part 2 back in context"` (or `"Put Parts 1 & 2 together"`), for `full-song` `"Play the full song to check your progress"`.
- `advancePolishRep`:
  - If `step.completed` is already `true` (replay of a completed drill): treat reps as a clean replay loop (return `'rep'` until `repsRequired` or `'step-done'` without mutating `completed` to `false` or moving `currentStepIndex` backward to an already-done step). Specifically: for a replay on a completed non-full-song step, return `{ kind: 'step-done', round: { ...round, updatedAt: now }, completedStepIndex: stepIndex, nextStepIndex: round.currentStepIndex }` (preserving all progress).
  - For an incomplete step: increment `repsDone`; if `< repsRequired`, update `repsDone` and return `'rep'`; if `>= repsRequired`, set `completed: true`, `repsDone: step.repsRequired`, compute `nextStepIndex` (if `step.kind === 'isolate'` and its group's `stitch` step is now unlocked and incomplete, prefer that `stitch` index; else first index where `!s.completed && isPolishStepUnlocked(nextRound, i)`), set `currentStepIndex = nextStepIndex`, and return `'step-done'` (or `'round-done'` with `completed: true` if `step.kind === 'full-song'`).

- [ ] **Step 4: Run tests and check**

Run: `npx vitest run src/music/songAnalysis.test.ts`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```bash
git add src/music/songAnalysis.ts src/music/songAnalysis.test.ts
git commit -m "feat: add song section analysis engine and Suzuki polish round builder"
```

---

### Task 2: Persist `polishRound` in `SongProgress`, Normalization, Dismiss & Backup

**Files:**
- Modify: `src/store/db.ts:69-83`
- Modify: `src/store/songProgress.ts:1-187`
- Modify: `src/store/backup.ts:238-256`
- Modify: `src/store/songProgress.test.ts`
- Modify: `src/store/backup.test.ts`

**Interfaces:**
- Consumes: `PolishRound`, `PolishStep`, `PolishStepKind` (`src/music/songAnalysis.ts`), `SongPlan` (`src/music/sections.ts`).
- Produces:
  - `SongProgress.polishRound?: PolishRound` (`src/store/db.ts`)
  - `normalizeSongProgress(stored: SongProgress | undefined, songId: SongId, plan: SongPlan): SongProgress` (`src/store/songProgress.ts` — validates & normalizes `polishRound`)
  - `dismissPolishRound(progress: SongProgress, now: number): SongProgress` (`src/store/songProgress.ts`)
  - `exportBackup` / `importBackup` (`src/store/backup.ts` — round-trips `polishRound`, accepts legacy v1 backups without it)

- [ ] **Step 1: Write failing tests in `src/store/songProgress.test.ts` and `src/store/backup.test.ts`**

Add tests to `src/store/songProgress.test.ts`:
1. `persists, normalizes, and dismisses polishRound without affecting ladder progress`:
   - Save `SongProgress` at `stageIndex: 1, sectionIndex: 2, completed: false` with a valid `polishRound` from `buildPolishRound`; `loadSongProgress` returns it intact.
   - `dismissPolishRound(loaded, 99)` returns `polishRound: undefined` while preserving `stageIndex: 1, sectionIndex: 2, completed: false` and setting `updatedAt: 99`.
   - `resetSongProgress` clears both ladder progress and `polishRound`.
2. **Review Focus test:** `drops malformed or out-of-bounds polishRound and clamps repsDone/currentStepIndex on normalize`:
   - Out-of-bounds `stageIndex` or `sectionIndex` in a step -> `normalizeSongProgress` drops `polishRound` to `undefined` while preserving valid ladder fields.
   - `repsDone > repsRequired` or `currentStepIndex >= steps.length` -> clamped safely inside bounds.
   - Changed `structureKey` -> resets both ladder progress and `polishRound`.
3. `backup export/import round-trips polishRound` (in `songProgress.test.ts` or `backup.test.ts`) AND **Review Focus test:** `importBackup` still succeeds on a v1 JSON backup whose `songProgress` entries omit `polishRound`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/store/songProgress.test.ts src/store/backup.test.ts`
Expected: FAIL (`dismissPolishRound` missing, `polishRound` not preserved/validated).

- [ ] **Step 3: Implement `db.ts`, `songProgress.ts`, and `backup.ts` changes**

1. `src/store/db.ts`: import `type { PolishRound } from '../music/songAnalysis'` and add `polishRound?: PolishRound` to `SongProgress`.
2. `src/store/songProgress.ts`:
   - Add helper `normalizePolishRound(round: PolishRound | undefined, plan: SongPlan): PolishRound | undefined`:
     - Returns `undefined` if `!round`, `plan.stages.length <= 1`, `!Array.isArray(round.steps)`, `round.steps.length === 0`, or `(round.sourceMode !== 'wait' && round.sourceMode !== 'play-through')`.
     - Validates every step: `kind` in `['isolate', 'stitch', 'full-song']`, `stageIndex` and `sectionIndex` exist in `plan.stages`, `repsRequired >= 1`. If any step is invalid, return `undefined`.
     - Clamps each step's `repsDone` to `[0, step.repsRequired]` and `currentStepIndex` to `[0, round.steps.length - 1]`.
   - Call `normalizePolishRound` in `normalizeSongProgress` and include `polishRound` only when defined.
   - Export `dismissPolishRound(progress: SongProgress, now: number): SongProgress` returning `{ ...progress, polishRound: undefined, updatedAt: now }`.
3. `src/store/backup.ts`:
   - Add `parsePolishStep` and `parsePolishRound` using the existing validator helpers (`isRecord`, `finiteNumber`, `text`, `flag`, `items`, `member`).
   - In `parseSongProgress`, parse `polishRound: value.polishRound === undefined ? undefined : parsePolishRound(value.polishRound)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/store/songProgress.test.ts src/store/backup.test.ts && npm run typecheck`
Expected: PASS and 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/store/db.ts src/store/songProgress.ts src/store/backup.ts src/store/songProgress.test.ts src/store/backup.test.ts
git commit -m "feat: persist and normalize polishRound in songProgress and backups"
```

---

### Task 3: Extend Practice State Machine for Polish Mode

**Files:**
- Modify: `src/features/practice/practiceState.ts:1-234`
- Modify: `src/features/practice/practiceState.test.ts`

**Interfaces:**
- Consumes: `PolishRound`, `PolishStep`, `PolishStepKind`, `smoothnessScore` (`src/music/songAnalysis.ts`), `SongPlan`, `SongSection`, `SongStage` (`src/music/sections.ts`).
- Produces (`src/features/practice/practiceState.ts`):
  - `Setup = { mode: 'guided'; stageIndex: number; sectionIndex: number } | { mode: 'polish'; stepIndex: number } | { mode: 'play-through' }`
  - `Practice`: adds `polishRound?: PolishRound`
  - `PracticeAction = FollowerEvent | { type: 'setup'; setup: Setup; polishRound?: PolishRound }`
  - `activePolishStep(polishRound: PolishRound | undefined, setup: Setup): PolishStep | undefined`
  - `activeStage(plan: SongPlan, setup: Setup, polishRound?: PolishRound): SongStage | undefined`
  - `activeSection(plan: SongPlan, setup: Setup, polishRound?: PolishRound): SongSection | undefined`
  - `practiceNotes(allNotes: readonly PlayableNote[], plan: SongPlan, setup: Setup, polishRound?: PolishRound): PlayableNote[]`
  - `initPractice(allNotes: readonly PlayableNote[], plan: SongPlan, setup: Setup, centsTolerance: number, polishRound?: PolishRound): Practice`
  - `cleanRepScore(results: readonly NoteResult[]): number` (delegates to `smoothnessScore`)
  - `PolishOfferSpot = { stepIndex: number; label: string; measure: number }`
  - `PolishOffer = { roundNumber: number; spotCount: number; totalRoughCount: number; previousRoughCount?: number; spots: readonly PolishOfferSpot[] }`
  - `ResultCard`:
    - adds `{ kind: 'polish-step-done'; stepIndex: number; stepKind: 'isolate' | 'stitch'; stepLabel: string; nextStepIndex: number; nextStepLabel: string; nextStepKind: PolishStepKind; repsRequired: number; stars: Stars }`
    - adds `{ kind: 'polish-paused'; stepIndex: number; stepLabel: string; repsDone: number; repsRequired: number }`
    - extends `'song'` with `polishOffer?: PolishOffer` and `polishedClean?: { previousRoughCount: number }`

- [ ] **Step 1: Write failing tests in `src/features/practice/practiceState.test.ts`**

Add tests covering:
1. **Review Focus test:** Polish `isolate` step slices notes to the Stage 0 short section, sets `follower.mode === 'loop'`, and `attemptFrom` records `measures` equal to the short section's `measureRange` (so `songStats` ignores it).
2. **Review Focus test:** Polish `stitch` step slices notes to the Stage 1 phrase section, sets `follower.mode === 'loop'`, and `attemptFrom` records `measures` equal to the Stage 1 phrase's `measureRange`.
3. **Review Focus test:** Polish `full-song` step uses all song notes, sets `follower.mode === polishRound.sourceMode` (test both `'wait'` and `'play-through'`), records `measures: undefined` when completed (so `songStats` counts it), and records partial `[from, to]` `measures` when stopped early.
4. `practiceReducer` handles `{ type: 'setup', setup: { mode: 'polish', stepIndex }, polishRound }` and updates `state.polishRound` cleanly.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/practice/practiceState.test.ts`
Expected: FAIL (type errors / missing `'polish'` setup support).

- [ ] **Step 3: Implement updates in `src/features/practice/practiceState.ts`**

- Replace `cleanRepScore` body with `return smoothnessScore(results)` from `../../music/songAnalysis`.
- Extend `Setup`, `Practice`, `PracticeAction`, `ResultCard`, `activePolishStep`, `activeStage`, `activeSection`, `practiceNotes`, `followerModeFor`, `initPractice`, `practiceReducer`, and `attemptFrom`:
  - In `followerModeFor(plan, setup, polishRound)`:
    - If `setup.mode === 'polish'`: return `step?.kind === 'full-song' ? (polishRound?.sourceMode ?? 'wait') : 'loop'`.
  - In `attemptFrom`:
    - `isPartialSection` is true when `(setup.mode === 'guided' && stage && stage.sections.length > 1)` OR `(setup.mode === 'polish' && polishStep && polishStep.kind !== 'full-song')`.
    - When `isPartialSection && section`, `measures = section.measureRange`; else if `finished`, `measures = undefined`; else `[notes[0].measureIndex, notes[notes.length - 1].measureIndex]`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/features/practice/practiceState.test.ts && npm run typecheck`
Expected: PASS and 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/features/practice/practiceState.ts src/features/practice/practiceState.test.ts
git commit -m "feat: add polish mode state, follower mode, and attempt recording to practiceState"
```

---

### Task 4: Polish Journey Card, ResultsCard, PracticePage, SongListPage & End-to-End Tests

**Files:**
- Create: `src/features/practice/PolishJourneyCard.tsx`
- Modify: `src/features/practice/ResultsCard.tsx`
- Modify: `src/features/practice/PracticePage.tsx`
- Modify: `src/features/practice/SongListPage.tsx`
- Modify: `src/features/practice/practice.css`
- Modify: `src/features/practice/practice.test.tsx`

**Interfaces:**
- Consumes: All exports from `src/music/songAnalysis.ts`, `dismissPolishRound` (`src/store/songProgress.ts`), updated `Setup`, `Practice`, `ResultCard`, `PolishOffer`, `activePolishStep` (`src/features/practice/practiceState.ts`).
- Produces:
  - `PolishJourneyCard` component (`src/features/practice/PolishJourneyCard.tsx`):
    ```ts
    export interface PolishJourneyCardProps {
      round: PolishRound
      plan: SongPlan
      selectedStepIndex: number
      onSelectStep(stepIndex: number): void
      onDismiss(): void
    }
    ```
  - Updated `ResultsCardProps` (`src/features/practice/ResultsCard.tsx`): adds `onStartPolish(stepIndex: number): void` and `onListenPolishStep(stepIndex: number): void`.
  - Complete Polish Mode user flow in `PracticePage.tsx` and polish badge in `SongListPage.tsx`.

- [ ] **Step 1: Write failing integration tests in `src/features/practice/practice.test.tsx`**

1. Update the existing partial play-through test (`saves a full-song play-through with each verdict and jumps to the tricky short section`) to verify that clicking `🔁 Measure 2` on a partial run (when no polish round exists) creates and enters Polish mode at Measure 2's spot (`aria-checked="true"` on the `Polish latest run` radio tab, with the Polish checklist rendered).
2. Add end-to-end integration tests:
   - **`builds a saved polish round after a full-song run with rough spots and remembers it across spot jumps and reloads`**:
     - Complete Twinkle full song with errors in Measure 2 (Part 1) and Measure 9 (Part 5).
     - Assert `ResultsCard` shows `✨ Polish tricky spots (2 spots)` and spot buttons for Measure 2 and Measure 9.
     - Click the Measure 9 spot button -> enters `Polish latest run` at Part 5 while Part 1's spot and both stitch steps remain visible in the Polish checklist.
     - Complete 1 clean rep of Part 5, click Stop -> `polish-paused` card appears; unmount & re-render `/songs/twinkle?sim` -> automatically re-opens in `Polish latest run` with Part 5's `1/3` progress preserved!
   - **`enforces Option A rep strictness, unlocks stitch-in after isolate, and marks ladder complete on clean polish full-song check-in`**:
     - Seed Twinkle at Stage 2 (Full song frontier, `completed: false`) with an active 1-spot `polishRound` (`Part 1` isolate 3× → `Stage 1 Part 1` stitch 2× → `Full song` 1×).
     - Open Twinkle (auto-opens in Polish mode). Assert stitch and full-song pills are disabled (`🔒`).
     - Play `TWINKLE_P1` with 1 wrong note before fixing -> rejected with first-try retry banner (`0 of 3 stars`).
     - Play 3 clean reps of `TWINKLE_P1` -> `polish-step-done` card appears with `▶ Next: Stitch into Part 1`.
     - Advance to stitch step (14 notes), play 2 clean reps of `TWINKLE_P1 + TWINKLE_P2` -> `polish-step-done` card offers `🎵 Play full song`.
     - Advance to full-song step, play `TWINKLE_FULL` cleanly -> celebratory card (`Clean full song`), `db.songProgress` has `polishRound: undefined` AND `completed: true`!
   - **`creates Round 2 with before/after improvement when polish full-song check-in still has rough spots`**:
     - Finish a polish full-song step (where `sourceRoughCount` was `2`) with errors only in Measure 2 -> `ResultsCard` shows `2 → 1` improvement copy and `✨ Start Round 2 (1 spot)` button, and `db.songProgress.polishRound.roundNumber === 2`.
   - **`dismissing a polish round clears it without touching Learn step by step progress`**:
     - Open a song with `stageIndex: 1, sectionIndex: 1` and an active `polishRound`; click `Dismiss round` -> returns to `Learn step by step` at Stage 2, `Polish latest run` tab disappears, and `db.songProgress` retains `stageIndex: 1, sectionIndex: 1` with `polishRound: undefined`.
   - **Review Focus test (`does not overwrite an existing saved polish round when stopping a full-song run early`)**:
     - Seed an active `polishRound` for Measure 9; switch to `Play full song`, play 14 notes with an error in Measure 2, click Stop (`partial === true`).
     - Assert `db.songProgress.polishRound` is still the original Measure 9 round.
     - Click `🔁 Measure 2` on the partial `ResultsCard` -> reviews Stage 0 in `Learn step by step` without deleting the saved Measure 9 `polishRound`.
   - **`SongListPage shows polish badge on songs with an active polish round`**:
     - Seed Twinkle with a whole-song attempt and an active 2-spot `polishRound`; render `/songs` and assert `✨ 2 spots to polish` appears on the Twinkle card alongside its stars.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/practice/practice.test.tsx`
Expected: FAIL (missing Polish UI and wiring).

- [ ] **Step 3: Create `src/features/practice/PolishJourneyCard.tsx` and update `ResultsCard.tsx`, `PracticePage.tsx`, `SongListPage.tsx`, and `practice.css`**

1. **`PolishJourneyCard.tsx`:**
   - Displays `Polish round` (or `Polish round ${round.roundNumber}` when `roundNumber > 1`), `${doneCount} of ${round.steps.length} steps done`, and a `.secondary.journey-reset` button `"Dismiss round"`.
   - Native `<progress className="journey-progress" value={Math.round(polishProgressFraction(round) * 100)} max={100} />`.
   - Renders step buttons in `<ol className="journey-sections" aria-label="Polish steps">`, visually grouping each `groupId`'s `isolate` + `stitch` steps (or clean sequence pills) with `✓` (done), `▶` (unlocked/current), `🔒` (locked when `!isPolishStepUnlocked(round, idx)`), step label (`polishStepLabel`), and partial reps pill (`${step.repsDone}/${step.repsRequired}`) when `!step.completed && step.repsDone > 0`.
2. **`ResultsCard.tsx`:**
   - Add `polish-step-done` card: `StarRow`, celebratory heading, primary `▶ Next: ${nextStepLabel}` (or `🎵 Play full song` when `nextStepKind === 'full-song'`), `👂 Hear ${nextStepLabel}`, `🔁 Play ${stepLabel} again`.
   - Add `polish-paused` card: mirrors `section-paused` with saved rep count and `🎻 Keep going` / `👂 Listen first`.
   - In `song` card:
     - When `card.polishedClean`: heading celebrates fixing all `previousRoughCount` tricky spots.
     - When `card.polishOffer`: show before/after line if `previousRoughCount !== undefined` (e.g., `Tricky spots: ${prev} → ${totalRoughCount}`), primary CTA button (`✨ Polish tricky spots (${spotCount} ${spotCount === 1 ? 'spot' : 'spots'})` for Round 1 or `✨ Start Round ${roundNumber} (${spotCount} ${spotCount === 1 ? 'spot' : 'spots'})` for Round 2+) calling `onStartPolish(0)`, and spot buttons for each entry in `card.polishOffer.spots` calling `onStartPolish(spot.stepIndex)`.
     - Keep `summary.troubleMeasures` buttons as fallback when `!card.polishOffer`.
3. **`PracticePage.tsx`:**
   - Track `lastPartialResultsRef = useRef<readonly NoteResult[] | null>(null)` so clicking a trouble measure on a partial run (when no active `polishRound` exists) can build a `PolishRound` from those exact judged results.
   - Initial `Setup`: if `initialProgress.polishRound && !initialProgress.polishRound.completed`, start in `{ mode: 'polish', stepIndex: initialProgress.polishRound.currentStepIndex }`; else existing `guided` / `play-through`.
   - Mode bar: when `activePolishRound` exists (`progress.polishRound && !progress.polishRound.completed`), render the `✨ Polish latest run` radio tab between `Learn step by step` and `Play full song`, showing remaining drill count (`remainingPolishDrillSteps`) or `"Full song ready"`.
   - In `endAttempt`:
     - Handle polish `isolate`/`stitch` steps using `checkPolishRep(polishStep.kind, currentFollower.results)`:
       - Failed rep: show retry banner (`reason === 'wrong-note' ? 'Almost! Play every note right on the first try.' : 'Almost! Play that section once more smoothly.'`), restart follower.
       - Passed rep: call `advancePolishRep`, persist `outcome.round` on `progress`, handle `'rep'` vs `'step-done'`.
       - Stopped early with `phase.repsDone > 0`: save attempt if `done`, persist `savePolishPartialReps`, show `polish-paused`.
     - Handle full-song runs (`guided` full-song, `play-through`, or `polish` `full-song`):
       - Save attempt.
       - If `finishedSong`:
         - Check ladder frontier completion: if `!progress.completed && progress.stageIndex === plan.stages.length - 1 && isCleanRep(currentFollower.results)` and `(setup.mode === 'guided' || setup.mode === 'polish')`, advance ladder to `completed: true` (`finishedLadder = true`).
         - Determine `prevRound = progress.polishRound && !progress.polishRound.completed ? progress.polishRound : undefined`.
         - Build `nextPolish = buildPolishRound(song, plan, currentFollower.results, { now, sourceMode: setup.mode === 'play-through' ? 'play-through' : setup.mode === 'polish' ? (prevRound?.sourceMode ?? 'wait') : 'wait', previousRoughCount: prevRound?.sourceRoughCount, previousRoundNumber: prevRound?.roundNumber })`.
         - If `nextPolish`: persist `polishRound: nextPolish` onto `nextProgress`, build `polishOffer` from `nextPolish`'s `isolate` steps, show `song` `ResultsCard`.
         - If `!nextPolish`: persist `polishRound: undefined` onto `nextProgress`; if `prevRound` existed, set `polishedClean: { previousRoughCount: prevRound.sourceRoughCount }`, show `song` `ResultsCard`.
       - If `!finishedSong` (partial): store `currentFollower.results.slice(0, currentFollower.position)` in `lastPartialResultsRef.current`; do NOT touch `progress.polishRound`; show partial `song` `ResultsCard`.
   - Wire `onPracticeMeasure(measure)` per the partial-run rules in the spec:
     - Active `polishRound` exists & `findPolishStepForMeasure` matches -> `choose({ mode: 'polish', stepIndex }, activePolishRound)`.
     - Active `polishRound` exists & no match -> `choose({ mode: 'guided', stageIndex: 0, sectionIndex: shortIdx })` (without altering `polishRound`).
     - No active `polishRound` & `plan.stages.length > 1` & `lastPartialResultsRef.current` -> build & persist a `PolishRound` from those judged notes, then `choose({ mode: 'polish', stepIndex: findPolishStepForMeasure(round, plan, measure) ?? 0 }, round)`.
   - Wire `handleDismissPolish`, `onStartPolish(stepIndex)`, `listenPolishStep(stepIndex)`, and `startingRepsFor` (reads `polishRound.steps[stepIndex].repsDone` for incomplete steps, `0` for completed replays).
   - Disable `canTapToShortSection` when `setup.mode === 'polish'` so tapping a note doesn't eject the learner from Polish mode.
4. **`SongListPage.tsx`:**
   - Compute `activePolish = progress?.polishRound && !progress.polishRound.completed ? progress.polishRound : undefined`; render `<span className="song-card-polish">✨ {drillsLeft > 0 ? `${drillsLeft} ${drillsLeft === 1 ? 'spot' : 'spots'} to polish` : 'Full song ready'}</span>` when `activePolish` is defined.
5. **`practice.css`:**
   - Add cohesive styles for `.practice-mode-badge`, `.practice-polish-compare`, `.polish-step-tag`, and `.song-card-polish` matching existing CSS variables (`--brand`, `--brand-soft`, `--good`, `--good-soft`, `--warn-soft`, `--muted`).

- [ ] **Step 4: Run full verification suite**

Run: `npm run check && npm run build`
Expected: `tsc -b` 0 errors, `oxlint` 0 warnings / 0 errors, all Vitest test files PASS, `vite build` succeeds cleanly.

- [ ] **Step 5: Commit**

```bash
git add src/features/practice/PolishJourneyCard.tsx src/features/practice/ResultsCard.tsx src/features/practice/PracticePage.tsx src/features/practice/SongListPage.tsx src/features/practice/practice.css src/features/practice/practice.test.tsx
git commit -m "feat: add post-full-song Polish Mode UI, persistence, and song list indicator"
```
