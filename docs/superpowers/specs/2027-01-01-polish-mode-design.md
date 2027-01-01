# Design: Post-Full-Song Polish Mode (Part 1 of 3)

**Date:** 2027-01-01  
**Status:** Draft awaiting user approval

## Intent & Why

Today, Violin_Trainer teaches songs through a progressive learning ladder (`Learn step by step`: short sections → longer sections → full song) plus a `Play full song` mode. When a learner finishes a full song (such as Allegretto), the summary card highlights trouble measures, but clicking a measure button drops her into Stage 1 for that measure and discards all memory of the full-song performance. Finishing that short section then pushes her sequentially to the next Stage 1 section instead of her next trouble spot.

**Goal (Part 1):** Add a Suzuki-style **Latest-Run Polish Mode** backed by a reusable **Song Analysis Engine** so that after any full-song run with rough spots:
1. The app remembers the full-song performance across spot clicks, page reloads, and future sessions.
2. It guides her through fixing her roughest spots using familiar Suzuki spot + stitch-in practice: **isolate the short section (3×) → stitch it into the surrounding phrase (2×) → play the full song again**.
3. Returning to the latest full-song run's problem areas stays one tap away via a dedicated **✨ Polish latest run** mode tab.

### 3-Part Roadmap
This design is Part 1 of a three-part sequence built on one shared `songAnalysis` core:
1. **Part 1 (this document):** Latest-Run Polish Mode + reusable section-scoring engine (`src/music/songAnalysis.ts`).
2. **Part 2 (next):** Historical Mastery Practice — a separate practice entry point analyzing multi-run `songAttempts` history to surface chronically weak spots and continuously adapt practice plans.
3. **Part 3 (next):** Parental Song Analysis — a per-song deep-dive view in `/parent` showing section health over time, note/intonation patterns, and auto-generated practice strategies.

## Goals, Non-Goals & Anti-Goals

### Goals
- Preserve memory of full-song rough spots when jumping to any trouble spot or leaving and returning later.
- Guide spot practice with Suzuki isolate → stitch → full-song verification.
- Show clear before/after improvement when re-running the full song at the end of a round.
- Design the analysis and step-plan types cleanly so Parts 2 and 3 reuse them without rework.

### Non-Goals (deferred to Parts 2 & 3)
- Multi-run historical mastery scoring and auto-updating cross-session plans (Part 2).
- Parent Dashboard per-song analysis UI and parent strategy overrides (Part 3).
- Rhythm or tempo judging (continues using the existing pitch and intonation `scoreFollower`).

### Anti-Goals
- Never discard the full-song problem list when tapping a specific trouble measure/spot.
- Never overwhelm a young player with a 10-spot marathon after a rough first full-song play-through (cap at top 3 spots per round).
- Never break or replace the existing `Learn step by step` ladder for learning new songs.
- Never let isolated or stitch-in polish drills pollute whole-song `songStats` (drills must record `measures`, while completed full-song polish check-ins must omit `measures`).

## Constraints
- Local-first browser storage using Dexie/IndexedDB (`src/store/db.ts`); changes must remain backwards-compatible with existing stored data and JSON backups (`src/store/backup.ts`).
- Must stay compatible with `SongPlan` (`src/music/sections.ts`), `scoreFollower` (`src/music/scoreFollower.ts`), and custom user songs (whose notes can be edited, changing `structureKey`).

## Approaches Considered

1. **Shared song-analysis engine + saved step-plan runner *(chosen)***  
   Create pure `src/music/songAnalysis.ts` to score every Stage 0 section of a `SongPlan` from `NoteResult[]` and build a typed `PolishRound` step list (`isolate` / `stitch` / `full-song`). Persist `polishRound?: PolishRound` on `SongProgress` in IndexedDB (tied to `structureKey`). Add `{ mode: 'polish'; stepIndex: number }` to `Setup` in `src/features/practice/practiceState.ts`.  
   *Why chosen:* Resilient across spot-jumping and reloads, zero Dexie schema migration, and directly reusable by Part 2 (feeding multi-run history into the same engine and step runner) and Part 3 (displaying section health and plan rationale in `/parent`).

2. **Derive Polish state dynamically from `db.songAttempts` *(rejected)***  
   Recompute trouble spots from the latest full-song attempt and infer completed drills from subsequent `songAttempts`.  
   *Why rejected:* Fragile when jumping out of order to a specific spot, mixing normal reviews with polish drills, or later adding parent-adjusted plans.

3. **Append Polish as a virtual extra stage inside `SongPlan` *(rejected)***  
   Tack a dynamic "Polish" stage onto `buildSongPlan` once `progress.completed` is true.  
   *Why rejected:* Mixes static song structure with live performance state, breaks triggering from `Play full song` mid-ladder, and leaves no clean separation for Part 2.

## Detailed Design

### 1. Song Analysis Engine (`src/music/songAnalysis.ts`)

Pure, deterministic functions designed for single-run results in Part 1 and multi-run aggregation in Part 2:

#### Note Issue Weighting
`noteIssueWeight(r: NoteResult): number`
- `verdict === 'missed'` or `verdict === 'wrong-note'` → `3`
- `wrongTries.length > 0` (stumbled before matching in `wait` mode) → `2` (+ `1` if final `verdict === 'out-of-tune'`, total `3`)
- First-try `verdict === 'out-of-tune'` (`wrongTries.length === 0`) → `1`
- First-try `verdict === 'correct'` → `0`

Wrong/missed notes and hesitations always outrank mild intonation drift, while repeated out-of-tune notes in a phrase still surface when the rest of the song is clean.

#### Section Analysis
`analyzeRunBySection(song, plan, results): SectionAnalysis[]`
- Indexes `results` by `result.index` onto Stage 0 (`plan.stages[0].sections`).
- For each Stage 0 section with at least 1 judged note, computes:
  - `sectionIndex`: 0-based Stage 0 index
  - `measureRange`: `[from, to]`
  - `judgedNotes`: count of judged notes in this section
  - `issueScore`: sum of `noteIssueWeight(r)` across judged notes
  - `wrongOrMissedCount`: notes with `verdict === 'wrong-note' | 'missed'`
  - `hesitationCount`: notes with `wrongTries.length > 0` that eventually matched
  - `outOfTuneCount`: notes with `verdict === 'out-of-tune'`
  - `accuracy`: section accuracy (same formula as `scoreFollower.accuracy`)
  - `troubleMeasures`: distinct 0-based measure indices inside this section with `noteIssueWeight > 0`, sorted by issue count desc then measure asc
  - `primaryReason`: `'wrong-notes' | 'hesitations' | 'intonation' | 'clean'`
- A section is rough iff `issueScore > 0` (matching `feedback.ts`'s `hadTrouble`).

#### Suzuki Polish Round Builder
`buildPolishRound(song, plan, results, opts): PolishRound | null`
- Returns `null` if `plan.stages.length <= 1` (single-stage tiny song) or if zero rough sections exist.
- Ranks rough Stage 0 sections by `issueScore` desc, then `wrongOrMissedCount + hesitationCount` desc, then `sectionIndex` asc.
- Records `sourceRoughCount` = total rough Stage 0 sections in the run *before* capping (for accurate before/after comparison).
- Takes up to `MAX_POLISH_SPOTS = 3` roughest sections.
- **Suzuki spot + stitch-in grouping:**
  - When `plan.stages.length >= 3`, Stage 1 (`plan.stages[1]`) is the surrounding longer-phrase stage; every Stage 0 section belongs to exactly one Stage 1 section (`parentIndex`).
  - Group the selected spots by `parentIndex`, ordering groups by their highest-scoring spot descending (hardest phrase first, tie-break by `parentIndex` asc).
  - Inside each phrase group, order its Stage 0 spots in song order (`sectionIndex` asc), emit an `isolate` step for each (`repsRequired = 3`), and then emit **one** shared `stitch` step for that `parentIndex` in Stage 1 (`repsRequired = 2`).
  - When `plan.stages.length === 2` (Stage 1 is already the full song), skip separate `stitch` steps and emit the `isolate` steps in worst-first order (`repsRequired = 3`).
- Append one final `full-song` step (`stageIndex = plan.stages.length - 1`, `sectionIndex = 0`, `repsRequired = 1`).
- Data shape:
  - `PolishStep`: `{ kind: 'isolate' | 'stitch' | 'full-song', stageIndex, sectionIndex, groupId?: number, repsRequired, repsDone, completed, troubleMeasures, reason }`
  - `PolishRound`: `{ sourceAttemptAt, sourceMode: 'wait' | 'play-through', sourceRoughCount, previousRoughCount?, roundNumber, steps, currentStepIndex, completed, updatedAt }`

#### Rep Quality Gate (decided by user: Option A)
`isPolishCleanRep(kind: 'isolate' | 'stitch', results: readonly NoteResult[]): boolean`
- `POLISH_CLEAN_THRESHOLD = 0.85`
- **`isolate`:** Every note must be the right pitch on the first try (`wrongTries.length === 0` and `verdict !== 'wrong-note'` and `verdict !== 'missed'`) **and** `cleanRepScore(results) >= 0.85` (forgiving mild mic tuning wobble while guaranteeing the wrong note is genuinely fixed).
- **`stitch`:** `cleanRepScore(results) >= 0.85` (allows mild tuning wobble or a single quick recovery across the longer phrase).
- Retry feedback distinguishes wrong-note retries from smoothness/tuning retries so the learner knows why a rep didn't count.

#### Step Unlocking & Progression Helpers
- `isPolishStepUnlocked(round, stepIndex)`:
  - Every `isolate` step is always unlocked (she or her parent can start with any flagged spot without losing the rest of the round).
  - A `stitch` step unlocks once all `isolate` steps in its `groupId` are `completed`.
  - The `full-song` step unlocks once all `isolate` and `stitch` steps are `completed`.
- `advancePolishRep(round, stepIndex, now)`:
  - Increments `repsDone` on `steps[stepIndex]`.
  - If `repsDone < repsRequired`, returns `{ kind: 'rep', round, repsDone, repsRequired }`.
  - If `repsDone >= repsRequired`, marks `steps[stepIndex].completed = true`, selects `nextStepIndex` (preferring the newly unlocked `stitch` step for that group if ready, otherwise the first incomplete unlocked step), updates `currentStepIndex`, and returns `{ kind: 'step-done', round, completedStepIndex, nextStepIndex }` (or `{ kind: 'round-done', round }` for `full-song`).
- `savePolishPartialReps(round, stepIndex, repsDone, now)`: persists partial reps when stopping mid-step.
- `findPolishStepForMeasure(round, plan, measureIndex)`: returns the matching `isolate` step index for a 0-based measure, if present.

### 2. Persistence & Backups (`src/store/db.ts`, `src/store/songProgress.ts`, `src/store/backup.ts`)

- Add optional `polishRound?: PolishRound` to `SongProgress` in `src/store/db.ts` (no Dexie version bump needed).
- `normalizeSongProgress`:
  - Resets to fresh `initialSongProgress` (no `polishRound`) if `structureKey` mismatches.
  - Validates any stored `polishRound` against `plan.stages` bounds and clamps `repsDone`/`currentStepIndex`; drops malformed/out-of-bounds `polishRound` safely.
- `dismissPolishRound(progress, now)` *(designer call)*: clears `polishRound` (`undefined`) while keeping all `Learn step by step` ladder progress intact, so a learner is never trapped in Polish mode after an exploratory run or minor tuning drift.
- `resetSongProgress` ("Start over"): clears `polishRound` alongside resetting ladder progress.
- `backup.ts`: extend `parseSongProgress` to parse optional `polishRound` while remaining backwards-compatible with existing backups that omit it.

### 3. Practice Flow & UI (`src/features/practice/practiceState.ts`, `PracticePage.tsx`, `ResultsCard.tsx`, `SongListPage.tsx`)

- **Setup mode:**
  ```ts
  export type Setup =
    | { mode: 'guided'; stageIndex: number; sectionIndex: number }
    | { mode: 'polish'; stepIndex: number }
    | { mode: 'play-through' }
  ```
- **Follower & attempt recording:**
  - `isolate` and `stitch` steps run in `'loop'` mode and record `measures = section.measureRange` (excluded from whole-song `songStats`).
  - The `full-song` step runs in `round.sourceMode` (`'wait'` or `'play-through'`) and leaves `measures = undefined` when completed (counted by `songStats`).
- **Initial mode when opening a song:**
  - If `initialProgress.polishRound && !initialProgress.polishRound.completed`, open directly into `{ mode: 'polish', stepIndex: initialProgress.polishRound.currentStepIndex }`.
  - Otherwise keep existing `guided` frontier default.
- **Mode tabs:**
  - When an active unfinished `polishRound` exists, show `✨ Polish latest run` between `🪜 Learn step by step` and `🎵 Play full song`, with a count of remaining drill steps (or "Full song ready").
- **Full-song completion (`finishedSong === true` in `guided` full-song, `play-through`, or `polish` full-song):**
  - Run `analyzeRunBySection`.
  - **Ladder completion coupling *(designer call)*:** If the learner is at the ladder's full-song frontier (`!progress.completed && progress.stageIndex === plan.stages.length - 1`) and plays a clean full song (`isCleanRep(results)`) — including via a `polish` `full-song` check-in — also mark `progress.completed = true` so she doesn't have to repeat the full song in the `guided` tab to finish the ladder. (Never skips unlearned earlier stages if she ran `Play full song` while still on Stage 0/1.)
  - If rough sections > 0: build and persist a new `PolishRound` immediately (carrying `previousRoughCount` and incrementing `roundNumber` when continuing/replacing an active round). Show full-song `ResultsCard` with:
    - Before/after comparison when `previousRoughCount` is present (e.g., *"Tricky spots: 3 → 1!"*).
    - Primary CTA: `✨ Polish tricky spots (N spots)` (enters Polish mode at step 0, idle so she can toggle Slow / Listen first or press Start).
    - Individual spot buttons mapped 1-to-1 to the new round's `isolate` steps — clicking one enters Polish mode at *that* step without losing the rest of the round.
  - If rough sections === 0: clear `progress.polishRound` and show a celebratory `ResultsCard` (celebrating fixing all `previousRoughCount` spots when coming from a polish round).
- **Partial full-song stop (`partial === true`) *(designer call)*:**
  - Never auto-overwrite an existing active `progress.polishRound`.
  - Clicking a trouble measure button on a partial `ResultsCard`:
    - If an active `polishRound` already exists and contains that measure's `isolate` step → jump to that step inside the active round.
    - If an active `polishRound` already exists and does *not* contain it → practice that short section in `guided` Stage 0 without destroying the saved round.
    - If no active `polishRound` exists (and `plan.stages.length > 1`) → build and save a `PolishRound` from those judged notes and enter Polish mode at that measure's `isolate` step.
- **Polish Journey Card (shown in `polish` mode):**
  - Header with round title (`Polish round` / `Polish round N`), progress count, and subtle **Dismiss round** button *(designer call)*.
  - Progress bar across total reps/steps in the round.
  - Ordered checklist pills grouped visually by spot + stitch-in, ending with `🎵 Play full song`, showing `✓` (done), `▶` (current/unlocked), `🔒` (locked stitch / full-song), and partial reps (`1/3`).
  - Section bar displays the active step's goal and reason copy.
- **Mid-round `ResultCard` variants:**
  - `polish-step-done`: celebrates finishing an isolate or stitch step, offering `▶ Next: <next step>`, `👂 Hear <next step>`, and `🔁 Play <this step> again`.
  - `polish-paused`: mirrors `section-paused` when stopping mid-step with ≥ 1 rep done.
- **SongListPage:**
  - On `SongCard`, when `progress?.polishRound && !progress.polishRound.completed`, display a subtle polish status line (e.g., `"✨ 2 spots to polish"` or `"✨ Full song ready"`) alongside stars.

## Left to the Builder
- Exact CSS class names, visual styling details, and responsive layout (matching existing `practice.css` design tokens).
- Exact encouraging phrasing for celebration, reason, and retry banners (matching `ResultsCard.tsx` and `coaching.ts` tone).
- Test file organization covering `songAnalysis`, `songProgress` + backup round-trip, `practiceState`, and `PracticePage` / `SongListPage` polish flows.
