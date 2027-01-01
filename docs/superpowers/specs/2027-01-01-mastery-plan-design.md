# Design: Historical Mastery Practice & Adaptive Plans (Part 2 of 3)

**Date:** 2027-01-01  
**Status:** Draft awaiting user approval

## Intent & Why

Part 1 shipped Latest-Run Polish Mode (`src/music/songAnalysis.ts`, `PolishJourneyCard`), which reacts to a learner's single most recent full-song run. However, real Suzuki mastery develops across multiple sessions: a section may be chronically shaky across several runs, clean during isolated drills yet stumble in full-song flow ("transition trouble"), or suffer from a recurring finger intonation habit.

**Goal (Part 2):** Add a separate **🎯 Mastery plan** practice entry point backed by a reusable **Historical Song Analysis Engine** (`src/music/masteryAnalysis.ts`) that:
1. Computes a live **Section Health Map** from multi-run `db.songAttempts` history (directly reusable by Part 3's Parental Song Analysis).
2. Diagnoses *why* each non-mastered section is struggling and builds a tailored **Diagnostic Suzuki MasteryPlan** (`isolate` + `stitch`, `transition`, `tuning-focus`, `reinforce`, and `full-song` check-in).
3. Continuously updates its strategy as new practice data arrives — auto-refreshing untouched plans, offering one-tap refresh when mid-plan, and celebrating section mastery level-ups after full-song check-ins.

### 3-Part Roadmap
1. **Part 1 (merged):** Latest-Run Polish Mode (`src/music/songAnalysis.ts`).
2. **Part 2 (this document):** Historical Mastery Practice & Adaptive Plans (`src/music/masteryAnalysis.ts`, `MasteryJourneyCard`).
3. **Part 3 (next):** Parental Song Analysis in `/parent`, reusing `analyzeSongHistory()` directly for per-song health charts, diagnostics, and parent strategy controls.

## Goals, Non-Goals & Anti-Goals

### Goals
- Keep *Polish latest run* as the default post-full-song flow, with **🎯 Mastery plan** as a distinct, always-reachable mode tab once a song has ≥ 2 full-song runs.
- Surface a clickable per-section **Section Health Map** (Mastered / Growing / Shaky / Needs work) with an inline history & diagnosis inspector.
- Prescribe tailored Suzuki drills per diagnosis (chronic wrong notes, transition trouble, finger intonation habit, or general reinforcement), capped at top 3 priority sections per plan.
- Continuously adapt plans as new attempts arrive without yanking an in-progress plan out from under the learner.

### Non-Goals (deferred to Part 3 / future)
- Parent Dashboard `/parent` per-song analytics view and parent-overridden practice plans (Part 3).
- Cross-song global practice scheduler (Part 2 remains per-song).
- Rhythm or tempo judging (continues using the existing pitch and intonation `scoreFollower`).

### Anti-Goals
- Never break or overshadow Part 1's *Polish latest run* or *Learn step by step* flows.
- Never reshuffle or erase an in-progress Mastery Plan mid-session without the learner clicking Update.
- Never let Mastery drill steps (`isolate`, `stitch`, `transition`, `tuning-focus`, `reinforce`) pollute whole-song `songStats` (all drills must record `measures`; completed `full-song` check-ins must omit `measures`).
- Never break `src/music/*` layer isolation (`src/music/*` must not import from `src/store/*` or `src/features/*`).

## Constraints
- Local-first browser storage using Dexie/IndexedDB (`src/store/db.ts`); zero Dexie schema version bump (store `masteryPlan?: MasteryPlan` as an optional field on `SongProgress`).
- Backwards-compatible JSON backups (`src/store/backup.ts`): must continue importing v1 backups that omit `masteryPlan` (and/or `polishRound`).
- Safe under custom song edits: ignore stale attempts whose note indices/MIDI no longer match `playableNotes(song)`, and reset `masteryPlan` when `structureKey` changes.

## Approaches Considered

1. **Dedicated `masteryAnalysis.ts` + live Section Health Map + saved `MasteryPlan` on `SongProgress` *(chosen)***  
   Add a sibling pure module `src/music/masteryAnalysis.ts` reusing `noteIssueWeight` and `smoothnessScore` from `src/music/songAnalysis.ts`. Always compute the Section Health Map live from `db.songAttempts`; persist only the active `masteryPlan?: MasteryPlan` on `SongProgress`. Add `{ mode: 'mastery'; stepIndex: number }` to `Setup` and create `MasteryJourneyCard.tsx`.  
   *Why chosen:* Zero risk to Part 1, stable mid-session progress with safe auto-refresh, clean UI separation, and live `analyzeSongHistory()` ready for Part 3.

2. **Merge `PolishRound` and `MasteryPlan` into one polymorphic plan type *(rejected)***  
   *Why rejected:* Churns already-merged Part 1 storage/backups and mixes lightweight post-run polish with Part 2's health map and diagnostic inspector.

3. **Compute the Mastery Plan purely on the fly from `db.songAttempts` *(rejected)***  
   *Why rejected:* Each completed drill immediately shifts live historical scores, causing steps to disappear or reshuffle mid-session.

## Detailed Design

### 1. Historical Analysis Engine (`src/music/masteryAnalysis.ts`)

Pure, deterministic functions accepting a structural `AttemptRecord` (`{ startedAt: number; mode: PracticeMode; measures?: readonly [number, number]; results: readonly NoteResult[]; accuracy: number }`) so `SongAttempt` satisfies it without importing `src/store/db.ts`.

#### Constants
- `MASTERY_MIN_FULL_RUNS = 2` (minimum whole-song attempts with `!attempt.measures` to unlock Mastery mode)
- `MASTERY_FULL_RUN_WINDOW = 8` (most recent whole-song runs used for rolling health)
- `MASTERY_RECENCY_DECAY = 0.72` (weight `0.72^age`, `age = 0` is latest)
- `MASTERY_DRILL_WINDOW = 6` (most recent drill attempts per section with `startedAt >= oldestWindowFullRun.startedAt`)
- `MASTERY_TUNING_FULL_RUN_WINDOW = 4` (recent full-song runs pooled with subsequent drills for tuning habit detection)
- `MASTERY_TUNING_MIN_SAMPLES = 3`, `MASTERY_TUNING_CENTS = 10`, `MASTERY_TUNING_LATEST_CENTS = 8`
- `MASTERY_MAX_PRIORITY_SPOTS = 3`
- `MASTERY_TUNING_THRESHOLD = 0.90`
- Rep counts & gates:
  - `isolate`: `3` reps, `suggestSlow: true`, gate: zero wrong/missed/wrongTries AND `smoothnessScore >= 0.85`
  - `stitch`: `2` reps (Stage 1), gate: `smoothnessScore >= 0.85`
  - `transition`: `3` reps (Stage 1), gate: `smoothnessScore >= 0.85`
  - `tuning-focus`: `3` reps (Stage 0), `suggestSlow: true`, gate: zero wrong/missed/wrongTries AND `smoothnessScore >= 0.90`
  - `reinforce`: `2` reps (Stage 1, or Stage 0 for 2-stage songs), gate: `smoothnessScore >= 0.85`
  - `full-song`: `1` rep (Final stage)

#### Note Alignment & Custom Song Edit Safety
- For each attempt, build a `Map<number, NoteResult>` keyed by `r.index` (works identically for whole-song runs and partial section drills).
- A result matches `notes[r.index]` only if `notes[r.index]` exists AND `notes[r.index].midi === r.expected` (automatically ignoring stale attempts from before a custom song's notes were edited).
- An attempt counts toward Stage 0 section `sec` when matched judged notes cover at least `Math.ceil(sec.noteCount * 0.8)` (80% coverage, filtering out 3-note false starts).

#### Per-Section Mastery (`SectionMastery`) & Song Mastery (`SongMasteryAnalysis`)
For each Stage 0 section:
- `sectionIndex`, `label`, `measureRange`
- `fullSongRuns`: count of windowed whole-song attempts covering this section
- `fullSongHealth`: recency-weighted average of `smoothnessScore` across those full-song runs (`0..1`)
- `latestFullSongSmoothness: number | null`
- `latestHadWrongOrHesitation: boolean` (true if latest full-song run had any `wrong-note`, `missed`, or `wrongTries.length > 0` in this section)
- `recentWrongRuns`: count of the last ≤ 3 full-song runs where this section had any pitch mistake (`verdict === 'wrong-note' || verdict === 'missed' || wrongTries.length > 0`) *(designer call: includes `wrongTries` so `wait`-mode mistakes are visible)*
- `recentOutOfTuneRuns`: count of the last ≤ 3 full-song runs where this section had any `out-of-tune` note
- `drillRuns`: count of recent windowed drill attempts (`attempt.measures !== undefined` and `startedAt >= oldestWindowFullRun.startedAt`, capped at latest `MASTERY_DRILL_WINDOW`) covering this section
- `drillHealth: number | null` (recency-weighted `smoothnessScore` over those drills, `null` if none)
- `trend: 'improving' | 'slipping' | 'steady' | 'new'` (newer half vs older half of windowed full-song runs with `±0.05` threshold; `'new'` if `< 2` runs)
- `tuningHabit: SectionTuningHabit | null` (`{ string, spot, avgCents, count }`) *(designer call)*:
  - Computed over the last ≤ 4 full-song runs plus any drills with `startedAt >= oldestOfThose4FullRuns.startedAt`.
  - **Excludes open strings (`spot === 'open'`)** since open strings require tuning by a grown-up rather than finger placement drills.
  - Uses recency-weighted average `avgCents` (`0.72^age` by attempt recency across that pool) for each fingered `(string, spot)`.
  - Flags the strongest spot with total `count >= 3`, `Math.abs(weightedAvgCents) >= 10`, **and** the most recent attempt containing that spot also has `Math.abs(latestSpotAvgCents) >= 8` (so fixing a tuning habit clears it promptly rather than being trapped by older readings).
- `troubleMeasures`: distinct 0-based measure indices in this section with issues across windowed full-song runs, sorted by total weighted issues desc then measure asc.
- **Tier rules (in order):**
  1. `mastered`: `fullSongRuns >= 2 && fullSongHealth >= 0.90 && !latestHadWrongOrHesitation && trend !== 'slipping' && tuningHabit === null`
  2. `needs-work`: `fullSongHealth < 0.55 || (recentWrongRuns >= 2 && fullSongHealth < 0.85)` *(designer call: keeps mild 90%+ single-slip sections as `shaky` rather than `needs-work`)*
  3. `shaky`: `fullSongHealth < 0.75 || recentWrongRuns >= 2 || latestHadWrongOrHesitation || tuningHabit !== null || trend === 'slipping'`
  4. `growing`: otherwise
- **Diagnosis rules (for non-mastered sections, in order):**
  1. `transition`: `plan.stages.length >= 3 && drillRuns >= 2 && drillHealth !== null && drillHealth >= 0.85 && (recentWrongRuns >= 1 || fullSongHealth < 0.80)`
  2. `wrong-notes`: `recentWrongRuns >= 1 || fullSongHealth < 0.75`
  3. `intonation`: `tuningHabit !== null || recentOutOfTuneRuns >= 2`
  4. `reinforce`: otherwise
- **Priority score:** base urgency (`needs-work`: 100, `shaky`: 60, `growing`: 25) + `(1 - fullSongHealth) * 40` + `(trend === 'slipping' ? 15 : 0)` + `(recentWrongRuns * 10)` (`0` when `mastered`).
- `summary`: plain-English one-liner explaining the section's status and diagnosis (shared with Part 3).
- `SongMasteryAnalysis`: `{ fullSongRunCount, unlocked, masteredCount, totalSections, allMastered, overallHealth, sections, latestAttemptAt, attemptCount }`.

#### Diagnostic Suzuki Plan Builder (`buildMasteryPlan`)
- Returns `null` if `plan.stages.length <= 1` or `!analysis.unlocked`.
- If `analysis.allMastered`: returns a 1-step maintenance `MasteryPlan` (`isMaintenance: true`, single `full-song` step).
- Otherwise picks top `MASTERY_MAX_PRIORITY_SPOTS = 3` non-mastered sections (by `priorityScore` desc, `sectionIndex` asc):
  - When `plan.stages.length >= 3`:
    - Group `wrong-notes`, `transition`, and `reinforce` spots that share a Stage 1 parent phrase so the same Stage 1 phrase is never duplicated:
      - Phrase group containing `wrong-notes` spot(s): emit each `isolate` step in song order (`repsRequired: 3`, `suggestSlow: true`), then ONE shared Stage 1 step (`transition` 3× if any spot in the group was `transition`, else `stitch` 2×).
      - Phrase group with only `transition` spot(s): emit ONE `transition` step on Stage 1 (`repsRequired: 3`).
      - Phrase group with only `reinforce` spot(s): emit ONE `reinforce` step on Stage 1 (`repsRequired: 2`).
    - `intonation` spots emit a `tuning-focus` step on Stage 0 (`repsRequired: 3`, `suggestSlow: true`, with `tuningCue` naming the finger, string, direction, and fix).
    - Order emitted groups/steps by highest `priorityScore` desc, tie-break by earliest `sectionIndex` asc.
  - When `plan.stages.length === 2` (Stage 1 is already the full song): skip separate Stage 1 steps (`wrong-notes` → `isolate` 3×, `intonation` → `tuning-focus` 3×, `reinforce` → `reinforce` on Stage 0 2×).
  - Append ONE final `full-song` check-in step (`repsRequired: 1`).
- Data shapes:
  - `MasteryStepKind = 'isolate' | 'stitch' | 'transition' | 'tuning-focus' | 'reinforce' | 'full-song'`
  - `MasteryStep`: `{ kind, stageIndex, sectionIndex, groupId?, targetSectionIndices: number[], diagnosis: SectionDiagnosis, repsRequired, repsDone, completed, suggestSlow?, tuningCue?, reason }`
  - `MasteryPlan`: `{ generatedAt, basedOnLatestAttemptAt, sourceMode: 'wait' | 'play-through', isMaintenance, baselineTiers: Record<number, MasteryTier>, steps: MasteryStep[], currentStepIndex, completed, updatedAt }`
- Unlocking & progression helpers:
  - `isMasteryStepUnlocked(plan, stepIndex)`: `isolate`, standalone `transition`, `tuning-focus`, and `reinforce` start unlocked; `stitch` (or `transition` sharing `groupId` with `isolate` steps) unlocks once all `isolate` steps in its `groupId` are completed; `full-song` unlocks once all drill steps are completed (or immediately when `isMaintenance === true`).
  - `checkMasteryRep(kind, results)`: returns `{ passed, reason: 'ok' | 'wrong-note' | 'tuning' | 'smoothness' }`.
  - `advanceMasteryRep`, `saveMasteryPartialReps`, `masteryProgressFraction`, `computeMasteryLevelUps`, `masteryStepLabel`.
  - Replaying an already-completed step preserves `completed: true` and `currentStepIndex` (same contract as Part 1).

#### Plan Staleness & Auto-Refresh *(designer call)*
- Staleness is keyed on timestamp: `hasNewerData = analysis.latestAttemptAt > masteryPlan.basedOnLatestAttemptAt`.
- Whenever Mastery mode itself saves a drill attempt (passed, failed, or stopped partial), update `masteryPlan.basedOnLatestAttemptAt = Math.max(masteryPlan.basedOnLatestAttemptAt, attempt.startedAt)` so Mastery's own drills never mark the active Mastery Plan stale.
- Any attempt recorded in *another* mode (`guided`, `polish`, `play-through`) naturally has `startedAt > masteryPlan.basedOnLatestAttemptAt`:
  - If no reps or steps have started in `masteryPlan` yet (`!hasProgress`): auto-refresh silently when entering Mastery mode.
  - If progress has started (`hasProgress`): preserve the active checklist and show an inline `"New practice data ready — 🔄 Update plan"` banner inside `MasteryJourneyCard`.

### 2. Persistence, Live Attempts Hook & Backups (`src/store/db.ts`, `src/store/songProgress.ts`, `src/store/backup.ts`, `src/store/stats.ts`)

- `db.ts`: add optional `masteryPlan?: MasteryPlan` to `SongProgress` (no Dexie version bump).
- `stats.ts`: add `useSongAttempts(songId: SongId): SongAttempt[] | undefined` hook via `useLiveQuery`.
- `songProgress.ts`:
  - Validate and clamp `masteryPlan` in `normalizeSongProgress` (checking `plan.stages.length > 1`, non-empty `steps`, valid `sourceMode`, valid `kind`/`stageIndex`/`sectionIndex`/`repsRequired >= 1`, clamping `repsDone` and `currentStepIndex`; dropping malformed/out-of-bounds plans cleanly while keeping ladder progress and `polishRound` intact).
  - `resetSongProgress` clears `masteryPlan` alongside `polishRound` and ladder progress.
- `backup.ts`: extend `parseSongProgress` to parse optional `masteryPlan` while remaining backwards-compatible with v1 backups lacking it.

### 3. Practice Flow & UI (`practiceState.ts`, `MasteryJourneyCard.tsx`, `ResultsCard.tsx`, `PracticePage.tsx`, `SongListPage.tsx`, `practice.css`)

- **Setup & Practice (`practiceState.ts`):**
  - Extend `Setup` with `{ mode: 'mastery'; stepIndex: number }` and `Practice` with `masteryPlan?: MasteryPlan`.
  - Follower mode: all drill kinds (`isolate`, `stitch`, `transition`, `tuning-focus`, `reinforce`) use `'loop'` and record `measures = section.measureRange`; `full-song` uses `masteryPlan.sourceMode` and omits `measures` when finished.
  - Extend `ResultCard` with `'mastery-step-done'`, `'mastery-paused'`, and `'song'` extension `masteryResult?: MasteryCheckinResult` (`{ masteredCount, totalSections, allMastered, levelUps, nextStepCount, hasRoughPolishSpots }`).
- **`PracticePage.tsx`:**
  - Load `attempts = useSongAttempts(song.id)` and memoize `masteryAnalysis = analyzeSongHistory(song, plan, attempts)`.
  - Mode bar: render `🎯 Mastery plan` radio tab (next to `Polish latest run` and `Play full song`) whenever `masteryAnalysis.unlocked && plan.stages.length > 1`.
  - Initial mode on load remains unchanged (`polish` if active `polishRound`, else `guided`).
  - Clicking `🎯 Mastery plan`:
    - Generates & persists a fresh `MasteryPlan` if none exists, if completed, or if `hasNewerData && !hasProgress`.
    - Otherwise resumes at `masteryPlan.currentStepIndex`.
  - Completing the `full-song` check-in inside `mastery` mode:
    - Saves the attempt, runs `analyzeSongHistory(song, plan, [...attempts, done.attempt])`, computes `levelUps` against `baselineTiers`, builds & persists the next `MasteryPlan`.
    - Also refreshes `polishRound` (so *Polish latest run* always reflects the latest full-song run) and advances `progress.completed` if at the final ladder frontier and clean.
    - Shows `ResultsCard` with `masteryResult`: celebrates any section tier level-ups (or `🏆 Song Mastered!`), primary CTA `🎯 Continue Mastery plan` (switches to the newly generated plan at step 0), plus secondary `✨ Polish this run` when rough spots exist.
    - Exiting via `Play again` or `Listen first` uses the same safe full-song fallback pattern as Part 1 so `setup.stepIndex` never goes stale.
  - On a clean full-song `ResultsCard` from `guided` / `play-through` / `polish`: if `masteryAnalysis.unlocked && !masteryAnalysis.allMastered`, show a secondary `🎯 Open Mastery plan` button.
- **`MasteryJourneyCard.tsx`:**
  - Header showing `X of Y sections mastered` (or `🏆 Song Mastered!`) + `based on N full-song runs`, plus inline `"New practice data ready"` + `"🔄 Update plan"` button when `hasNewerData && hasProgress`.
  - Clickable **Section Health Map** (`✓` mastered, `↗` growing, `~` shaky, `!` needs work); clicking a section toggles a compact inline **Section Inspector** displaying tier, trend, full-song vs drill smoothness, diagnosis/tuning habit, and `"Practice Part X"` (jumps to its step in the Mastery Plan if included, else opens Stage 0 in `Learn step by step` without losing the Mastery Plan).
  - Below the map: progress bar and ordered Suzuki Mastery Plan step pills (`isolate`, `stitch`, `transition`, `tuning-focus`, `reinforce`, `full-song`) with strategy badges and partial rep counts.
  - In the practice controls section bar: displays active step `reason`, `tuningCue` callout (when present), and `"🐌 Tip: listen slowly first"` hint when `suggestSlow` is true.
- **`SongListPage.tsx`:**
  - On `SongCard`, when a song has ≥ 2 full-song runs (`masteryAnalysis.unlocked`), display a compact mastery badge (`🏆 Mastered` or `🎯 4/6 mastered`) alongside stars and any active polish badge.

## Left to the Builder
- Exact CSS class names, badge color palette, and responsive layout (matching existing `practice.css` design tokens).
- Exact encouraging phrasing for celebration, section summaries, and retry banners (matching `ResultsCard.tsx` and `coaching.ts` tone).
- Test file organization covering `masteryAnalysis`, `songProgress` + backup round-trip, `practiceState`, and `PracticePage` / `SongListPage` mastery flows.
