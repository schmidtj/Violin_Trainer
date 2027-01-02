# Parental Song Analysis & Strategy Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a dedicated **Parental Song Analysis** view (`/parent/songs/:id/analysis`) with per-song diagnostics (run history, zoomable annotated staff, section breakdown, trouble notes, and finger+open-string intonation) plus **Parent Strategy Controls** (pin up to 3 sections with optional strategy overrides and a 1-line coach note) that steer and auto-adapt with the shared Suzuki Mastery Plan engine.

**Architecture:** Extend `src/music/masteryAnalysis.ts` with `ParentFocus` steering in `buildMasteryPlan()`, `pruneMasteredParentFocus()` auto-unpinning, shared `MASTERY_TIER_LABEL`, `isAlignedAttempt()`, and the opposite-sign tuning check. Persist optional `parentFocus?: ParentFocus` on `SongProgress` (zero Dexie schema bump, backwards-compatible backups). Add pure `src/features/dashboard/songAnalysisView.ts` for song-specific diagnostics, wire `parentFocus` + coach note into `PracticePage` / `MasteryJourneyCard` / `SongListPage`, and build `SongAnalysisPage.tsx` under `/parent/songs/:id/analysis`.

**Tech Stack:** TypeScript 6, React 19, React Router 7, Dexie 4 (IndexedDB), VexFlow 5 (`<Staff>`), Vitest 5 + Testing Library, oxlint. Run checks with `npm run check` (`tsc -b && oxlint && vitest run`) and targeted tests with `npx vitest run <path>`.

**Spec:** `docs/superpowers/specs/2027-01-01-parental-song-analysis-design.md`

## Global Constraints

- Zero Dexie schema version bump: store `parentFocus?: ParentFocus` as an optional field on `SongProgress` in `src/store/db.ts`.
- Backwards-compatible backups: `src/store/backup.ts` must continue importing v1 JSON backups that omit `parentFocus` and/or `MasteryStep.pinned` (and/or `masteryPlan`, `polishRound`).
- No circular layer imports: `src/music/*` must not import from `src/features/*` or `src/store/*`.
- Exact spec constants: `MASTERY_COACH_NOTE_MAX_LEN = 140`, max `MASTERY_MAX_PRIORITY_SPOTS = 3` pinned sections, shared `MASTERY_TIER_LABEL`.
- Single Suzuki plan engine: never duplicate Suzuki phrase-grouping or step-building outside `src/music/masteryAnalysis.ts`.
- Part 1 & Part 2 preservation: automatic behavior when `parentFocus` is absent must remain unchanged; `applyParentFocus` / `clearParentFocus` must never overwrite ladder progress or `polishRound`.
- `npm run check && npm run build` must pass with 0 warnings and 0 errors.

## Review Focus

- **Pinned section priority order & shared Stage 1 `pinned` flag:** Parent-pinned sections must always sort ahead of auto-filled sections in parent pin order (even if an auto-filled section has higher live `priorityScore`), and a shared Stage 1 stitch/transition step serving a pinned spot must be marked `pinned: true`. *(Pinned in Task 1)*
- **Zero-full-run (`fullSongRuns === 0`) neutral UI & no false level-ups:** `buildMasteryPlan` must omit 0-run sections from `baselineTiers` so the first full-song run never celebrates bogus `"Needs work → Growing!"` level-ups; `MasteryJourneyCard` must hide the Section Health Map when `fullSongRunCount === 0`; `SongAnalysisPage` must display neutral `"Not played yet"` / `—` instead of red `Needs work` / `0%`. *(Pinned in Task 1, Task 3, Task 4)*
- **Auto-unpinning on mastery while preserving coach note:** Completing a full-song run (in any mode) that brings a pinned section to `mastered` must automatically release its pin via `pruneMasteredParentFocus`, while keeping a non-empty `coachNote` intact until explicitly reset. *(Pinned in Task 1 & Task 3)*
- **Custom-song edit alignment & legacy v1 backup import:** `buildSongDiagnostics` must filter stale MIDI-mismatched attempts via `isAlignedAttempt`; `normalizeSongProgress` must drop/clamp malformed `parentFocus` and reset on `structureKey` mismatch; `importBackup` must round-trip `parentFocus` + `MasteryStep.pinned` and still accept v1 backups lacking them. *(Pinned in Task 2 & Task 3)*
- **Non-destructive `Apply to Mastery plan` & `Reset to automatic`:** Applying or resetting parent focus on `SongAnalysisPage` must never overwrite `Learn step by step` ladder fields or `polishRound`, and resetting on a `< 2` full-run song must clear `masteryPlan` cleanly. *(Pinned in Task 2 & Task 4)*

---

## File Map

| File | Responsibility |
|------|----------------|
| `src/music/masteryAnalysis.ts` *(modify)* | Add `MASTERY_COACH_NOTE_MAX_LEN`, `MASTERY_TIER_LABEL`, `ParentStrategyOverride`, `ParentSectionPin`, `ParentFocus`, `hasActiveParentPins`, `isAlignedAttempt`, `pruneMasteredParentFocus`, `MasteryStep.pinned`, `parentFocus` support in `buildMasteryPlan` (pin-priority sorting, pre-unlock support, 0-run `baselineTiers` omission), and opposite-sign check in `detectTuningHabit`. |
| `src/music/masteryAnalysis.test.ts` *(modify)* | Unit tests for `parentFocus` steering (3+ stage & 2-stage), pin order ahead of auto-filled, shared Stage 1 `pinned`, pre-unlock plans & 0-run `baselineTiers` omission, `pruneMasteredParentFocus`, and opposite-sign tuning habit clearing. |
| `src/store/db.ts` *(modify)* | Add optional `parentFocus?: ParentFocus` to `SongProgress`. |
| `src/store/songProgress.ts` *(modify)* | Add `normalizeParentFocus` (wired into `normalizeSongProgress`), `applyParentFocus`, and `clearParentFocus`. |
| `src/store/backup.ts` *(modify)* | Parse optional `parentFocus` in `parseSongProgress` and optional `pinned?: boolean` in `parseMasteryStep` (v1 backwards-compatible). |
| `src/store/songProgress.test.ts`, `src/store/backup.test.ts` *(modify)* | Tests for `parentFocus` normalization/clamping/deduping, `applyParentFocus`/`clearParentFocus` preserving ladder & `polishRound`, `structureKey` reset, and backup round-trip / legacy v1 import. |
| `src/features/dashboard/songAnalysisView.ts` *(create)* | Pure `buildSongDiagnostics(song, plan, attempts)` producing `analysis`, chronological `fullSongRuns`, `latestFullVerdicts`, song-specific `troubleNotes` (including `wait`-mode `wrongTries`), and song-specific `intonationSpots` (fingered + open strings). |
| `src/features/dashboard/songAnalysisView.test.ts` *(create)* | Unit tests for `buildSongDiagnostics`, stale MIDI-mismatched attempt filtering, `wait`-mode hesitation counting, and fingered + open-string intonation tagging. |
| `src/features/practice/MasteryJourneyCard.tsx`, `ResultsCard.tsx`, `PracticePage.tsx`, `SongListPage.tsx`, `practice.css`, `practice.test.tsx` *(modify)* | Use shared `MASTERY_TIER_LABEL`, render `coachNote` & `pinned` badges, hide 0-run health map (`"Focus plan · set by parent"`), unlock Mastery tab on `hasActiveParentPins`, pass `parentFocus` into all `buildMasteryPlan` calls, auto-prune mastered pins on completed full-song runs, deduplicate `SongCard` live query + show `🎯 Focus plan` badge. |
| `src/features/dashboard/SongAnalysisPage.tsx` *(create)* | Dedicated `/parent/songs/:id/analysis` view with metrics header, Run History SVG sparkline + table, zoomable annotated `<Staff>`, Section Breakdown table with neutral 0-run state + Pin/Strategy controls, live Strategy Preview + Coach note + `Apply to Mastery plan` / `Reset to automatic`, Trouble Notes (`<Fingerboard>`), and Song Intonation card. |
| `src/features/dashboard/DashboardPage.tsx`, `OverviewPage.tsx`, `SongsPage.tsx`, `dashboard.css` *(modify)* | Register `/parent/songs/:id/analysis` route, link song titles in `OverviewPage`, add `Analyze` link in `SongsPage`, and add responsive dashboard analysis styles. |
| `src/features/dashboard/SongAnalysisPage.test.tsx` *(create)* | Integration tests for `SongAnalysisPage` (0-run neutral state, full diagnostics rendering, Staff zoom on section click, pinning up to 3 sections + strategy override + coach note + `Apply to Mastery plan` non-destructive persistence, `Reset to automatic`, 1-stage tiny song, and navigation links from Overview & Songs). |

---

### Task 1: Parent Steering (`parentFocus`), Auto-Unpinning & Part 2 Cleanups in `masteryAnalysis.ts`

**Files:**
- Modify: `src/music/masteryAnalysis.ts`
- Modify: `src/music/masteryAnalysis.test.ts`

**Interfaces:**
- Consumes: Existing types and helpers in `src/music/masteryAnalysis.ts`.
- Produces (`src/music/masteryAnalysis.ts`):
  - `MASTERY_COACH_NOTE_MAX_LEN = 140`
  - `MASTERY_TIER_LABEL: Record<MasteryTier, string>`
  - `ParentStrategyOverride = 'auto' | 'wrong-notes' | 'transition' | 'intonation' | 'reinforce'`
  - `ParentSectionPin = { sectionIndex: number; strategy: ParentStrategyOverride }`
  - `ParentFocus = { pinnedSections: ParentSectionPin[]; coachNote?: string; updatedAt: number }`
  - `MasteryStep.pinned?: boolean`
  - `BuildMasteryPlanOptions.parentFocus?: ParentFocus`
  - `hasActiveParentPins(parentFocus: ParentFocus | undefined): boolean`
  - `isAlignedAttempt(song: Song, attempt: AttemptRecord): boolean`
  - `pruneMasteredParentFocus(parentFocus: ParentFocus | undefined, analysis: SongMasteryAnalysis, now: number): { parentFocus: ParentFocus | undefined; unpinnedSections: number[] }`

- [ ] **Step 1: Write failing tests in `src/music/masteryAnalysis.test.ts`**

Add tests covering:
1. **Opposite-sign tuning habit clearing:** Fingered note averaging `+20¢` in runs 1–2 and overcorrecting to `-9¢` in run 3 clears `tuningHabit` to `null` (does not tell learner `"tends sharp"` after playing flat).
2. **Pre-unlock parent-pinned plan & 0-run `baselineTiers` omission (Review Focus):**
   - With 0 full-song runs (`analysis.unlocked === false`) and `parentFocus: { pinnedSections: [{ sectionIndex: 1, strategy: 'auto' }], updatedAt: 100 }`:
     - `buildMasteryPlan` returns a non-null plan (`isMaintenance: false`) containing ONLY Part 2's steps (no unplayed auto-filled sections), marked `pinned: true`, with `strategy: 'auto'` resolving to `'wrong-notes'` (`isolate` 3× + `stitch` 2×) + `full-song` 1×.
     - `baselineTiers` is `{}` (omits all 0-run sections), so `computeMasteryLevelUps(plan.baselineTiers, afterFirstRun.sections)` returns `[]` (no bogus `"Needs work → Growing"` level-ups).
3. **Pinned priority ordering, overrides & shared Stage 1 `pinned` flag (Review Focus):**
   - On `twinkle` (2+ runs, Part 1 is `needs-work`, Part 4 is `mastered`, Part 5 is `growing`): pinning `[Part 4 (auto), Part 5 (intonation)]` produces:
     - Part 4 (`reinforce`, `pinned: true`) first, Part 5 (`tuning-focus` with generic pitch cue, `pinned: true`) second, and auto-filled Part 1 (`wrong-notes`, unpinned) third!
   - When pinned Part 0 (`wrong-notes`) and auto-filled Part 1 (`wrong-notes`) share Stage 1 `Part 1`, that phrase group sorts at Part 0's `pinRank` and its shared Stage 1 `stitch` step is marked `pinned: true`.
   - On a 2-stage song, `strategy: 'transition'` on a pin falls back cleanly to `'wrong-notes'` (`isolate` 3×, no Stage 1 step).
   - Capping & deduplication: passing 4 pins (including a duplicate and an out-of-range index) keeps at most 3 valid distinct pins in order.
4. **`pruneMasteredParentFocus` (Review Focus):**
   - When `!analysis.unlocked`, returns `parentFocus` unchanged (`unpinnedSections: []`).
   - When a pinned section reaches `tier === 'mastered'`, removes it from `pinnedSections` and lists it in `unpinnedSections`.
   - When all pins auto-unpin and `coachNote` is set, preserves `{ pinnedSections: [], coachNote, updatedAt: now }`; when `coachNote` is absent/empty, returns `{ parentFocus: undefined, unpinnedSections }`.
5. **`isAlignedAttempt`:** returns `true` for valid attempts matching `playableNotes(song)` and `false` when any result has a mismatched `expected` MIDI or out-of-bounds `index`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/music/masteryAnalysis.test.ts`
Expected: FAIL (new exports / behaviors not defined yet).

- [ ] **Step 3: Implement updates in `src/music/masteryAnalysis.ts`**

- Export `MASTERY_COACH_NOTE_MAX_LEN`, `MASTERY_TIER_LABEL`, `ParentStrategyOverride`, `ParentSectionPin`, `ParentFocus`, `hasActiveParentPins`, `isAlignedAttempt`, and `pruneMasteredParentFocus`.
- Add `if (Math.sign(stat.latestAvg) !== Math.sign(avgCents)) continue` in `detectTuningHabit`.
- Update `buildMasteryPlan` + internal `PlannedSpot` / `buildMultiStageUnits` / `buildTwoStageSteps`:
  - Carry `{ section: SectionMastery; diagnosis: SectionDiagnosis; pinned: boolean; pinRank?: number }` on each selected spot.
  - For `'intonation'` without a live `tuningHabit`, use generic cue `'Listen carefully to pitch and ring every note cleanly'`.
  - In `buildMultiStageUnits`, compute `minPinRank` per unit (`Infinity` if no pinned spot) and sort by `a.minPinRank - b.minPinRank || b.maxPriority - a.maxPriority || a.minSection - b.minSection`; mark shared Stage 1 steps `pinned: true` whenever any spot in that group has `pinned: true`.
  - In `baselineTiers`, only insert entries where `sec.fullSongRuns > 0`.

- [ ] **Step 4: Run tests and check**

Run: `npx vitest run src/music/masteryAnalysis.test.ts && npm run check`
Expected: PASS and 0 warnings/errors.

- [ ] **Step 5: Commit**

```bash
git add src/music/masteryAnalysis.ts src/music/masteryAnalysis.test.ts
git commit -m "feat: add parentFocus steering, auto-unpinning, and opposite-sign tuning check to masteryAnalysis"
```

---

### Task 2: Persist `parentFocus` on `SongProgress`, Normalization, Apply/Clear Helpers & Backups

**Files:**
- Modify: `src/store/db.ts`
- Modify: `src/store/songProgress.ts`
- Modify: `src/store/backup.ts`
- Modify: `src/store/songProgress.test.ts`
- Modify: `src/store/backup.test.ts`

**Interfaces:**
- Consumes: `MASTERY_COACH_NOTE_MAX_LEN`, `MASTERY_MAX_PRIORITY_SPOTS`, `ParentFocus`, `ParentSectionPin`, `ParentStrategyOverride`, `MasteryPlan` (`src/music/masteryAnalysis.ts`), `SongPlan` (`src/music/sections.ts`).
- Produces:
  - `SongProgress.parentFocus?: ParentFocus` (`src/store/db.ts`)
  - `normalizeSongProgress` validates/normalizes `parentFocus` (`src/store/songProgress.ts`)
  - `applyParentFocus(progress: SongProgress, parentFocus: ParentFocus | undefined, masteryPlan: MasteryPlan | undefined, now: number): SongProgress` (`src/store/songProgress.ts`)
  - `clearParentFocus(progress: SongProgress, masteryPlan: MasteryPlan | undefined, now: number): SongProgress` (`src/store/songProgress.ts`)
  - `exportBackup` / `importBackup` round-trips `parentFocus` and `MasteryStep.pinned`, staying backwards-compatible with v1 backups omitting them (`src/store/backup.ts`)

- [ ] **Step 1: Write failing tests in `src/store/songProgress.test.ts` and `src/store/backup.test.ts`**

Add tests covering:
1. `applyParentFocus` and `clearParentFocus` preserve `stageIndex`, `sectionIndex`, `repsDone`, `completed`, and `polishRound` intact, omit `parentFocus`/`masteryPlan` keys when cleared (`'parentFocus' in cleared === false`), and `resetSongProgress` clears `parentFocus`.
2. **Review Focus test:** `normalizeSongProgress` drops malformed `parentFocus`, filters out-of-range/duplicate `sectionIndex` pins, caps pins at 3, trims `coachNote` to 140 chars (dropping whitespace-only notes), omits `parentFocus` when empty or on 1-stage songs, and resets `parentFocus` on `structureKey` mismatch.
3. **Review Focus test:** `exportBackup` / `importBackup` round-trips `parentFocus` (pins + `coachNote`) and `MasteryStep.pinned: true`, AND importing a legacy v1 JSON backup omitting `parentFocus` and `pinned` still succeeds cleanly.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/store/songProgress.test.ts src/store/backup.test.ts`
Expected: FAIL (`applyParentFocus`, `clearParentFocus`, `parentFocus` missing).

- [ ] **Step 3: Implement updates in `db.ts`, `songProgress.ts`, and `backup.ts`**

1. `src/store/db.ts`: import `type { MasteryPlan, ParentFocus }` from `../music/masteryAnalysis` and add `parentFocus?: ParentFocus` to `SongProgress` (do NOT bump Dexie version).
2. `src/store/songProgress.ts`:
   - Implement `normalizeParentFocus(focus: ParentFocus | undefined, plan: SongPlan): ParentFocus | undefined` (validates `plan.stages.length > 1`, `Array.isArray(focus.pinnedSections)`, valid `ParentStrategyOverride`, valid Stage 0 `sectionIndex`, deduplicates, caps at `MASTERY_MAX_PRIORITY_SPOTS`, trims `coachNote` and slices to `MASTERY_COACH_NOTE_MAX_LEN`, omits empty `coachNote`, returns `undefined` if `pinnedSections.length === 0 && !coachNote`).
   - Wire into `normalizeSongProgress` (omitting `parentFocus` key when `undefined`).
   - Export `applyParentFocus` and `clearParentFocus` using destructuring to omit cleared optional properties cleanly.
3. `src/store/backup.ts`:
   - Parse optional `pinned?: boolean` in `parseMasteryStep`.
   - Add `parseParentSectionPin` and `parseParentFocus`, wire optional `parentFocus` into `parseSongProgress`.

- [ ] **Step 4: Run tests and check**

Run: `npx vitest run src/store/songProgress.test.ts src/store/backup.test.ts && npm run check`
Expected: PASS and 0 warnings/errors.

- [ ] **Step 5: Commit**

```bash
git add src/store/db.ts src/store/songProgress.ts src/store/backup.ts src/store/songProgress.test.ts src/store/backup.test.ts
git commit -m "feat: persist and normalize parentFocus on SongProgress and backups"
```

---

### Task 3: Per-Song Diagnostics View Model & Kid Practice Integration

**Files:**
- Create: `src/features/dashboard/songAnalysisView.ts`
- Create: `src/features/dashboard/songAnalysisView.test.ts`
- Modify: `src/features/practice/MasteryJourneyCard.tsx`
- Modify: `src/features/practice/ResultsCard.tsx`
- Modify: `src/features/practice/PracticePage.tsx`
- Modify: `src/features/practice/SongListPage.tsx`
- Modify: `src/features/practice/practice.css`
- Modify: `src/features/practice/practice.test.tsx`

**Interfaces:**
- Consumes: `MASTERY_TIER_LABEL`, `hasActiveParentPins`, `isAlignedAttempt`, `pruneMasteredParentFocus`, `buildMasteryPlan`, `analyzeSongHistory` (`src/music/masteryAnalysis.ts`), `analyzeRunBySection`, `smoothnessScore` (`src/music/songAnalysis.ts`), `intonationByPlacement`, `songStats`, `IntonationSpot`, `SongStat` (`src/store/stats.ts`).
- Produces:
  - `src/features/dashboard/songAnalysisView.ts`:
    - `FullSongRunPoint`: `{ startedAt: number; mode: PracticeMode; accuracy: number; smoothness: number; roughSectionCount: number; durationMs: number }`
    - `SongTroubleNote`: `{ midi: Midi; wrong: number; missed: number; hesitations: number; total: number }`
    - `SongIntonationItem`: `IntonationSpot & { isOpen: boolean }`
    - `SongDiagnostics`: `{ analysis: SongMasteryAnalysis; stats: SongStat; fullSongRuns: FullSongRunPoint[]; latestFullVerdicts: Partial<Record<number, NoteVerdict>>; troubleNotes: SongTroubleNote[]; intonationSpots: SongIntonationItem[] }`
    - `buildSongDiagnostics(song: Song, plan: SongPlan, attempts: readonly SongAttempt[]): SongDiagnostics`
  - `MasteryJourneyCardProps` adds optional `coachNote?: string`.
  - Updated `PracticePage.tsx` and `SongListPage.tsx` wired to `progress.parentFocus`.

- [ ] **Step 1: Write failing tests in `src/features/dashboard/songAnalysisView.test.ts` and `src/features/practice/practice.test.tsx`**

1. In `src/features/dashboard/songAnalysisView.test.ts`:
   - `buildSongDiagnostics` returns empty `fullSongRuns`, empty `latestFullVerdicts`, empty `troubleNotes`/`intonationSpots` when 0 attempts.
   - Filters out stale MIDI-mismatched attempts (`isAlignedAttempt` Review Focus test).
   - Produces chronological `fullSongRuns` (capped at last 12) with accurate `accuracy`, `smoothness`, and `roughSectionCount`, plus `latestFullVerdicts` from the newest valid full-song run.
   - `troubleNotes` includes `wait`-mode hesitations (`wrongTries.length > 0`) alongside `wrong-note` and `missed`, ranked by `total` desc.
   - `intonationSpots` includes BOTH fingered spots (`isOpen: false`) and open strings (`isOpen: true`) with `count >= 3 && Math.abs(avgCents) >= 8`.
2. In `src/features/practice/practice.test.tsx`:
   - **`unlocks Mastery plan before 2 full-song runs when parentFocus has pins, shows coach note & pinned badge, hides 0-run health map, and suppresses false level-ups on first full-song run`** (Review Focus test).
   - **`auto-unpins a pinned section when it reaches Mastered on a full-song run while keeping coachNote intact`** (Review Focus test).
   - **`SongListPage shows Focus plan badge when parent pins exist on a pre-unlock song`**.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/dashboard/songAnalysisView.test.ts src/features/practice/practice.test.tsx`
Expected: FAIL (`songAnalysisView` missing; `PracticePage` / `MasteryJourneyCard` / `SongListPage` not wired to `parentFocus`).

- [ ] **Step 3: Implement `songAnalysisView.ts` and update `MasteryJourneyCard.tsx`, `ResultsCard.tsx`, `PracticePage.tsx`, `SongListPage.tsx`, and `practice.css`**

1. **`src/features/dashboard/songAnalysisView.ts`:**
   - Filter attempts with `isAlignedAttempt(song, a)` (and matching `a.songId === song.id`), sort chronologically.
   - Compute `analysis = analyzeSongHistory(song, plan, validAttempts)` and `stats = songStats(validAttempts)`.
   - Build `fullSongRuns` (last 12 whole-song attempts with `!a.measures`) computing `smoothness = smoothnessScore(a.results)` and `roughSectionCount = analyzeRunBySection(song, plan, a.results).filter(s => s.issueScore > 0).length`.
   - Extract `latestFullVerdicts` from the newest whole-song run's `results`.
   - Compute `troubleNotes` (top 5 across `validAttempts`, counting `wrong-note`, `missed`, and `verdict !== 'wrong-note' && verdict !== 'missed' && r.wrongTries.length > 0` as `hesitations`).
   - Compute `intonationSpots = intonationByPlacement(validAttempts, [song]).filter(s => s.count >= 3 && Math.abs(s.avgCents) >= 8).map(s => ({ ...s, isOpen: s.spot === 'open' }))`.
2. **`MasteryJourneyCard.tsx` & `ResultsCard.tsx`:**
   - Import and use `MASTERY_TIER_LABEL` from `../../music/masteryAnalysis` (removing the duplicate 4-entry maps).
   - In `MasteryJourneyCard`: accept `coachNote?: string`; render `<p className="mastery-coach-note" role="note">📝 Coach note: {coachNote}</p>` when non-empty; when `analysis.fullSongRunCount === 0`, show `"Focus plan · set by parent"` and hide `<ol className="mastery-map">` (and for any tile with `sec.fullSongRuns === 0` when `fullSongRunCount > 0`, render neutral `is-unplayed` / `"Not played yet"`); render `<span className="polish-step-tag is-pinned">pinned</span>` when `step.pinned`.
3. **`PracticePage.tsx`:**
   - Compute `hasParentPins = hasActiveParentPins(progress.parentFocus)` and `masteryAvailable = (masteryAnalysis.unlocked || hasParentPins) && plan.stages.length > 1`.
   - Pass `parentFocus` into every `buildMasteryPlan` call.
   - On every completed full-song run (`finishedSong === true`), run `pruneMasteredParentFocus(progress.parentFocus, updatedAnalysis, now)` and persist the pruned `parentFocus` on `nextProgress` (omitting key if `undefined`), passing that pruned `parentFocus` into `buildMasteryPlan` for the next Mastery plan!
   - Pass `coachNote={progress.parentFocus?.coachNote}` into `<MasteryJourneyCard />`.
4. **`SongListPage.tsx`:**
   - Deduplicate `SongCard` to call only `useSongAttempts(song.id)` and derive `stats = useMemo(() => (attempts ? songStats(attempts) : undefined), [attempts])`.
   - When `!masteryAnalysis.unlocked && hasActiveParentPins(progress?.parentFocus) && plan.stages.length > 1`, render `<span className="song-card-mastery">🎯 Focus plan</span>`.
5. **`practice.css`:**
   - Add `.mastery-coach-note`, `.mastery-tile.is-unplayed`, and `.polish-step-tag.is-pinned` styles.

- [ ] **Step 4: Run tests and full check**

Run: `npx vitest run src/features/dashboard/songAnalysisView.test.ts src/features/practice/practice.test.tsx && npm run check`
Expected: PASS and 0 warnings/errors.

- [ ] **Step 5: Commit**

```bash
git add src/features/dashboard/songAnalysisView.ts src/features/dashboard/songAnalysisView.test.ts src/features/practice/MasteryJourneyCard.tsx src/features/practice/ResultsCard.tsx src/features/practice/PracticePage.tsx src/features/practice/SongListPage.tsx src/features/practice/practice.css src/features/practice/practice.test.tsx
git commit -m "feat: add song diagnostics view model and wire parentFocus into kid practice"
```

---

### Task 4: Parental Song Analysis Page, Dashboard Routing, Links & Integration Tests

**Files:**
- Create: `src/features/dashboard/SongAnalysisPage.tsx`
- Create: `src/features/dashboard/SongAnalysisPage.test.tsx`
- Modify: `src/features/dashboard/DashboardPage.tsx`
- Modify: `src/features/dashboard/OverviewPage.tsx`
- Modify: `src/features/dashboard/SongsPage.tsx`
- Modify: `src/features/dashboard/dashboard.css`

**Interfaces:**
- Consumes: `buildSongDiagnostics` (`src/features/dashboard/songAnalysisView.ts`), `buildMasteryPlan`, `MASTERY_COACH_NOTE_MAX_LEN`, `MASTERY_MAX_PRIORITY_SPOTS`, `MASTERY_TIER_LABEL`, `masteryStepLabel`, `hasActiveParentPins`, `ParentFocus`, `ParentSectionPin`, `ParentStrategyOverride` (`src/music/masteryAnalysis.ts`), `applyParentFocus`, `clearParentFocus`, `saveSongProgress`, `useSongProgress` (`src/store/songProgress.ts`), `useSongAttempts` (`src/store/stats.ts`), `Staff` (`src/components/Staff.tsx`), `Fingerboard` (`src/components/Fingerboard.tsx`), `intonationSentence`, `missedNoteLabel` (`src/features/dashboard/advice.ts`).
- Produces:
  - `/parent/songs/:id/analysis` route (`DashboardPage.tsx`) rendering `SongAnalysisPage.tsx`.
  - Analysis links in `OverviewPage.tsx` (`By song` table) and `SongsPage.tsx` (`Analyze` link per song).

- [ ] **Step 1: Write failing integration tests in `src/features/dashboard/SongAnalysisPage.test.tsx`**

Cover all behaviors below (with VexFlow `getBBox` / canvas mocks matching `practice.test.tsx`):
1. **0-run neutral state (Review Focus):** Opening `/parent/songs/twinkle/analysis` with 0 attempts shows `"No full-song runs yet"`, neutral `"Not played yet"` and `—` in the Section Breakdown table (never `"Needs work"` or `"0%"`), and still allows pinning a section + entering a coach note + clicking `Apply to Mastery plan`.
2. **Full diagnostics rendering & Staff zoom:** Seed Twinkle with 3 full-song runs (Part 1 with wrong notes, Part 5 sharp on C#5, open A slightly sharp) + 2 clean drills on Part 1 -> renders Run History sparkline & table, Trouble Notes with `<Fingerboard>`, Song Intonation listing both fingered and open-string drift, and clicking Part 2 in the Section Breakdown zooms `<Staff>` to Part 2's 7 notes (with `"Show full song"` restoring all 42 notes).
3. **Pinning up to 3 sections, strategy override, live preview, non-destructive `Apply to Mastery plan` & `Reset to automatic` (Review Focus):**
   - Seed `SongProgress` with ladder `stageIndex: 1, sectionIndex: 2` and an active `polishRound`.
   - Pin 3 sections (4th pin checkbox/button becomes disabled), set a manual strategy override (e.g., `Tuning focus`) on one pin, type a coach note, verify live preview updates immediately, and click `Apply to Mastery plan` -> displays confirmation `"Mastery plan updated!"`, persists `parentFocus` + `masteryPlan` to `db.songProgress` while keeping `stageIndex: 1, sectionIndex: 2` and `polishRound` intact!
   - Click `Reset to automatic` -> clears `parentFocus` from `db.songProgress` while preserving ladder & `polishRound` (and on a `< 2` full-run song, also clears `masteryPlan` to `undefined`).
4. **1-stage tiny song:** Custom 4-note song hides pin/strategy controls and explains the song is too short for section plans.
5. **Navigation entry points:** `OverviewPage` `By song` table links each song title to `/parent/songs/<id>/analysis`, and `SongsPage` renders an `Analyze` link for each song.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/dashboard/SongAnalysisPage.test.tsx`
Expected: FAIL (`SongAnalysisPage` does not exist yet).

- [ ] **Step 3: Implement `SongAnalysisPage.tsx`, update `DashboardPage.tsx`, `OverviewPage.tsx`, `SongsPage.tsx`, and `dashboard.css`**

1. **`DashboardPage.tsx`:** import `SongAnalysisPage` and add `<Route path="songs/:id/analysis" element={<SongAnalysisPage />} />`.
2. **`OverviewPage.tsx`:** in `SongStatRow`, link `{song.title}` to `/parent/songs/${encodeURIComponent(song.id)}/analysis` using `<Link>`.
3. **`SongsPage.tsx`:** add `<Link to={`/parent/songs/${encodeURIComponent(song.id)}/analysis`}>Analyze</Link>` on every song row.
4. **`SongAnalysisPage.tsx`:**
   - Resolve `song` from `useParams()` + `useAllSongs()` (handling missing song cleanly with back link).
   - Load `plan = useMemo(() => buildSongPlan(song), [song])`, `attempts = useSongAttempts(song.id)`, `progress = useSongProgress(song.id, plan)`.
   - Compute `diagnostics = useMemo(() => buildSongDiagnostics(song, plan, attempts), [song, plan, attempts])`.
   - Manage draft parent-focus state (`draftPins`, `draftCoachNote`, `savedBanner`) initialized from `progress.parentFocus` (using a keyed inner component keyed by `${song.id}:${plan.structureKey}:${progress.parentFocus?.updatedAt ?? 0}` so external updates stay synced cleanly without `useEffect` state-sync anti-patterns!).
   - Build live `previewPlan = useMemo(() => buildMasteryPlan(song, plan, diagnostics.analysis, { now: 0, sourceMode, parentFocus: draftFocus }), [...])` so toggling pins or strategy dropdowns updates the Practice Strategy preview live!
   - Wire `handleApply`: builds fresh `nextPlan = buildMasteryPlan(song, plan, diagnostics.analysis, { now, sourceMode, parentFocus: normalizedDraft })`, calls `applyParentFocus(progress, normalizedDraft, nextPlan ?? undefined, now)`, saves via `saveSongProgress`, shows `"Mastery plan updated!"`.
   - Wire `handleReset`: builds automatic `autoPlan = buildMasteryPlan(song, plan, diagnostics.analysis, { now, sourceMode })`, calls `clearParentFocus(progress, autoPlan ?? undefined, now)`, saves via `saveSongProgress`, shows `"Reset to automatic practice plan."`.
   - Render all sections cleanly:
     - Header + metrics strip + `Open in practice →` link.
     - Run History card (accessible SVG `<svg role="img" aria-label="Full-song accuracy over time">` polyline/bars when `>= 2` runs + compact table).
     - Annotated Staff card (`<Staff>` + `"Show full song"` reset when zoomed).
     - Section Breakdown table (row click zooms Staff; neutral `"Not played yet"` when `sec.fullSongRuns === 0`; Pin button + Strategy `<select>` when `plan.stages.length > 1`).
     - Practice Strategy card (live step list with `Pinned`/`Auto` badge, reps, reason & tuning cue; Coach note input `maxLength={MASTERY_COACH_NOTE_MAX_LEN}`; `Apply to Mastery plan` & `Reset to automatic` buttons).
     - Song Trouble Notes card (top 5 + `<Fingerboard>`) & Song Intonation card (fingered + open-string tag).
5. **`dashboard.css`:**
   - Add cohesive styles for `.analysis-head`, `.analysis-metrics`, `.analysis-sparkline`, `.analysis-section-table`, `.analysis-tier` (`is-mastered`, `is-growing`, `is-shaky`, `is-needs-work`, `is-unplayed`), `.analysis-strategy-list`, `.analysis-badge`, `.analysis-pin-controls`, `.analysis-status`, and responsive grid rules.

- [ ] **Step 4: Run full verification suite**

Run: `npm run check && npm run build`
Expected: `tsc -b` 0 errors, `oxlint` 0 warnings / 0 errors, all Vitest test files PASS, `vite build` succeeds cleanly.

- [ ] **Step 5: Commit**

```bash
git add src/features/dashboard/SongAnalysisPage.tsx src/features/dashboard/SongAnalysisPage.test.tsx src/features/dashboard/DashboardPage.tsx src/features/dashboard/OverviewPage.tsx src/features/dashboard/SongsPage.tsx src/features/dashboard/dashboard.css
git commit -m "feat: add Parental Song Analysis page with strategy steering controls"
```
