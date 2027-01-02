# Design: Parental Song Analysis & Strategy Controls (Part 3 of 3)

**Date:** 2027-01-01  
**Status:** Draft awaiting user approval

## Intent & Why

Parts 1 and 2 delivered *Latest-Run Polish Mode* (`src/music/songAnalysis.ts`) and *Historical Mastery Practice* (`src/music/masteryAnalysis.ts`), both powered by note-by-note data stored in `db.songAttempts`. In the Parent Dashboard (`/parent`), however, `OverviewPage.tsx` still only displays a high-level summary table and a basic measure count, and `SongsPage.tsx` only toggles teacher assignments — there is no per-song deep dive for a parent to inspect performance or steer practice strategies (for instance, weaving in weekly Suzuki teacher feedback alongside the app's automatic analysis).

**Goal (Part 3):** Add a dedicated **Parental Song Analysis** view (`/parent/songs/:id/analysis`) with lightweight **Parent Strategy Controls** that plug directly into the existing adaptive Mastery Plan engine:
1. Show a complete per-song diagnostic report: run-by-run accuracy/smoothness history, an annotated `<Staff>` with per-note verdicts (zoomable per section), a section-by-section mastery breakdown table, song-specific trouble notes (with `<Fingerboard>`), and song-specific intonation breakdown (both fingered spots and open strings).
2. Preview the app's live auto-generated Suzuki Mastery Plan with plain-English "why" explanations for every step.
3. Let the parent optionally **pin up to 3 sections** (with `Auto` or a manual strategy override), add an optional **1-line Coach note**, and **Apply to Mastery plan** (or **Reset to automatic**), while automatically releasing pins once a section reaches *Mastered*.

## Goals, Non-Goals & Anti-Goals

### Goals
- Provide a clean per-song deep dive inside `/parent`, reachable from both `OverviewPage`'s `By song` table and `SongsPage`.
- Keep one unified Suzuki plan generator (`buildMasteryPlan` in `src/music/masteryAnalysis.ts`) shared between Kid Practice and Parent Dashboard.
- Allow parent pins to unlock a focused Mastery Plan even on songs with `< 2` full-song runs, while keeping automatic multi-run mastery unlocked at 2+ full-song runs.
- Automatically unpin sections once they reach *Mastered* so continuous adaptation keeps moving forward.

### Non-Goals
- Multi-child profiles, server sync, printable PDF reports, or editing song notes from the analysis page (handled by `SongEditorPage`).

### Anti-Goals
- Never duplicate Suzuki phrase-grouping or step-generation logic outside `src/music/masteryAnalysis.ts`.
- Never bump the Dexie schema version or break backwards-compatible v1 JSON backups (`src/store/backup.ts`).
- Never break Part 1 (*Polish latest run*) or Part 2 (*Mastery plan*) automatic behavior when `parentFocus` is absent.
- Never show fake red `Needs work` / `0%` metrics or bogus `"Needs work → Growing"` level-ups for sections with `0` full-song runs.
- Never break `src/music/*` layer isolation (`src/music/*` must not import from `src/store/*` or `src/features/*`).

## Constraints
- Local-first Dexie/IndexedDB (`src/store/db.ts`); store `parentFocus?: ParentFocus` as an optional field on `SongProgress` (zero Dexie schema bump, automatically invalidated on `structureKey` changes).
- Backwards-compatible v1 JSON backups (`src/store/backup.ts`) for optional `parentFocus` and optional `MasteryStep.pinned`.

## Approaches Considered

1. **Extend `masteryAnalysis.ts` with `parentFocus` steering + dedicated `/parent/songs/:id/analysis` page *(chosen)***  
   Add optional `parentFocus?: ParentFocus` on `SongProgress`, pass it into `buildMasteryPlan()`, add `pruneMasteredParentFocus()`, and create `SongAnalysisPage.tsx` under `/parent/songs/:id/analysis`.  
   *Why chosen:* Single source of truth for Suzuki plan generation, zero Dexie migration, automatic `structureKey` safety on edited custom songs, and plenty of layout room for the annotated staff and section table.

2. **Separate Dexie v3 `parentStrategies` table + separate parent plan builder *(rejected)***  
   *Why rejected:* Adds DB migration + backup table complexity, loses `structureKey` safety on edited songs, and duplicates Suzuki phrase-grouping logic.

3. **Inline Song Analysis widget inside `OverviewPage.tsx` *(rejected)***  
   *Why rejected:* Crowds an already 7-widget page, squeezes `<Staff>` and the section table, and doesn't deep-link cleanly from `SongsPage.tsx`.

## Detailed Design

### 1. Parent Steering Engine & Part 2 Follow-ups (`src/music/masteryAnalysis.ts`)

#### New Constants & Types
```ts
export const MASTERY_COACH_NOTE_MAX_LEN = 140
export const MASTERY_TIER_LABEL: Record<MasteryTier, string> = {
  mastered: 'Mastered',
  growing: 'Growing',
  shaky: 'Shaky',
  'needs-work': 'Needs work',
}

export type ParentStrategyOverride = 'auto' | 'wrong-notes' | 'transition' | 'intonation' | 'reinforce'

export interface ParentSectionPin {
  sectionIndex: number
  strategy: ParentStrategyOverride
}

export interface ParentFocus {
  /** Up to MASTERY_MAX_PRIORITY_SPOTS (3) distinct Stage 0 section pins in parent priority order. */
  pinnedSections: ParentSectionPin[]
  /** Optional 1-line weekly teacher/coach reminder shown on MasteryJourneyCard (max 140 chars). */
  coachNote?: string
  updatedAt: number
}
```
- Add optional `pinned?: boolean` on `MasteryStep`.
- Add optional `parentFocus?: ParentFocus` on `BuildMasteryPlanOptions`.
- Export `hasActiveParentPins(parentFocus: ParentFocus | undefined): boolean` (`Boolean(parentFocus && parentFocus.pinnedSections.length > 0)`).
- Export `isAlignedAttempt(song: Song, attempt: AttemptRecord): boolean` (or `alignSongAttempts`) so `songAnalysisView.ts` uses the exact same custom-song MIDI alignment check as `analyzeSongHistory`.

#### `buildMasteryPlan` with `parentFocus`
- Returns `null` if `plan.stages.length <= 1` or (`!analysis.unlocked && !hasActiveParentPins(opts.parentFocus)`).
- When `hasActiveParentPins(opts.parentFocus)`:
  1. Deduplicate and validate `pinnedSections` against `analysis.sections`, capping at `MASTERY_MAX_PRIORITY_SPOTS` (3), preserving parent order (`pinRank = 0, 1, 2`).
  2. For each pinned section:
     - Resolve effective diagnosis:
       - `pin.strategy !== 'auto'` → use `pin.strategy` (on 2-stage songs, `'transition'` falls back to `'wrong-notes'`).
       - `pin.strategy === 'auto'` → use live `sec.diagnosis`, except if `sec.fullSongRuns === 0` use `'wrong-notes'` and if `sec.diagnosis === 'mastered'` use `'reinforce'` so a pinned section always produces a real drill.
     - When effective diagnosis is `'intonation'` and the section has no live `tuningHabit`, emit `'tuning-focus'` with a clear generic pitch cue (`"Listen carefully to pitch and ring every note cleanly"`).
     - Mark emitted steps derived from a pinned section with `pinned: true`.
  3. Fill remaining slots (`MASTERY_MAX_PRIORITY_SPOTS - pinned.length`) from unpinned non-mastered sections in `analysis.sections` ONLY when `analysis.unlocked` is `true`.
  4. **Unit ordering & shared Stage 1 steps *(designer call)*:** In `buildMultiStageUnits`, units containing any pinned spot sort **ahead** of auto-filled units, ordered by each unit's earliest `pinRank` ascending (consistent with `buildTwoStageSteps`); auto-filled units sort after them by `maxPriority` desc then `minSection` asc. When a pinned spot and an auto-filled spot share a Stage 1 phrase group, the group carries that pinned spot's `pinRank` and its shared Stage 1 `stitch`/`transition`/`reinforce` step is marked `pinned: true`.
  5. Append the final `full-song` check-in step, with `isMaintenance: false`.
- **Pre-unlock `baselineTiers` safety *(designer call)*:** When populating `baselineTiers` in `buildMasteryPlan`, only record sections with `sec.fullSongRuns > 0`. `computeMasteryLevelUps` naturally skips any section absent from `baselineTiers`, preventing bogus `"Needs work → Growing!"` celebrations after a song's very first full-song run from a parent-pinned plan.

#### Auto-Unpinning Once Mastered
- `pruneMasteredParentFocus(parentFocus: ParentFocus | undefined, analysis: SongMasteryAnalysis, now: number): { parentFocus: ParentFocus | undefined; unpinnedSections: number[] }`:
  - If `!parentFocus` or `!analysis.unlocked`: return `{ parentFocus, unpinnedSections: [] }`.
  - Remove any pin whose `analysis.sections[pin.sectionIndex]?.tier === 'mastered'`.
  - If none were removed, return `{ parentFocus, unpinnedSections: [] }` unchanged.
  - Otherwise, if `remainingPins.length === 0 && !parentFocus.coachNote?.trim()`, return `{ parentFocus: undefined, unpinnedSections }`; else return `{ parentFocus: { ...parentFocus, pinnedSections: remainingPins, updatedAt: now }, unpinnedSections }`.

#### Part 2 Final-Review Cleanups Folded In
- In `detectTuningHabit` (`src/music/masteryAnalysis.ts`): add `if (Math.sign(stat.latestAvg) !== Math.sign(avgCents)) continue` so an opposite-sign overcorrection clears the previous habit instead of giving inverted advice.
- Share `MASTERY_TIER_LABEL` across `MasteryJourneyCard.tsx`, `ResultsCard.tsx`, and `SongAnalysisPage.tsx`.
- In `SongListPage.tsx`: replace separate `useSongStats(song.id)` + `useSongAttempts(song.id)` with a single `useSongAttempts(song.id)` + `useMemo(() => (attempts ? songStats(attempts) : undefined), [attempts])`, and show `🎯 Focus plan` when `!analysis.unlocked && hasActiveParentPins(progress?.parentFocus)`.

### 2. Persistence, Normalization & Backups (`src/store/db.ts`, `src/store/songProgress.ts`, `src/store/backup.ts`)

- `db.ts`: add optional `parentFocus?: ParentFocus` to `SongProgress` (zero Dexie schema bump).
- `songProgress.ts`:
  - Add `normalizeParentFocus(focus: ParentFocus | undefined, plan: SongPlan): ParentFocus | undefined`: returns `undefined` if `plan.stages.length <= 1` or malformed; deduplicates/filters `pinnedSections` to valid Stage 0 indices with valid `ParentStrategyOverride`, caps at 3, trims `coachNote` (max 140 chars, omits if empty), returns `undefined` if both `pinnedSections` and `coachNote` are empty.
  - Wire into `normalizeSongProgress` (omits `parentFocus` key when `undefined`, resets on `structureKey` mismatch).
  - Export pure helpers `applyParentFocus(progress, parentFocus, masteryPlan, now): SongProgress` and `clearParentFocus(progress, masteryPlan, now): SongProgress` (keeping `stageIndex`, `sectionIndex`, `repsDone`, `completed`, and `polishRound` untouched while omitting cleared optional keys via destructuring).
  - `resetSongProgress` ("Start over"): clears `parentFocus` alongside `polishRound`, `masteryPlan`, and ladder progress.
- `backup.ts`:
  - Parse optional `parentFocus` in `parseSongProgress` (backwards-compatible with v1 backups omitting it) and optional `pinned?: boolean` in `parseMasteryStep`.

### 3. Per-Song Parent Diagnostics View Model (`src/features/dashboard/songAnalysisView.ts`)

Pure helper `buildSongDiagnostics(song: Song, plan: SongPlan, attempts: readonly SongAttempt[])`:
- Reuses `analyzeSongHistory(song, plan, attempts)` → `analysis`.
- Filters `attempts` through the same MIDI-alignment check (`isAlignedAttempt`) so stale edited-song attempts never pollute charts or tables.
- `fullSongRuns`: chronological array (oldest → newest, last ≤ 12) of valid whole-song runs (`!attempt.measures`): `{ startedAt, mode, accuracy, smoothness, roughSectionCount, durationMs }`.
- `latestFullVerdicts`: `Partial<Record<number, NoteVerdict>>` from the newest valid full-song run (for `<Staff>`).
- `troubleNotes`: top 5 trouble notes in *this song* across valid attempts counting `wrong-note`, `missed`, **and** `wrongTries.length > 0` hesitations (so `wait`-mode mistakes surface too), sorted by `total` desc then `midi` asc: `{ midi, wrong, missed, hesitations, total }`.
- `intonationSpots`: song-specific intonation across valid attempts of *this song* via `intonationByPlacement(validAttempts, [song])`, filtered to `count >= 3 && Math.abs(avgCents) >= 8`, tagged with `isOpen: spot === 'open'` so both finger habits and open-string tuning issues appear.

### 4. Parent Dashboard UI & PracticePage Integration

- **Routing (`src/features/dashboard/DashboardPage.tsx`):**
  - Add `<Route path="songs/:id/analysis" element={<SongAnalysisPage />} />`.
- **Entry links (`OverviewPage.tsx`, `SongsPage.tsx`):**
  - `OverviewPage.tsx` (`SongStatRow`): wrap song title in `<Link to={`/parent/songs/${encodeURIComponent(song.id)}/analysis`}>{song.title}</Link>`.
  - `SongsPage.tsx`: add `<Link to={`/parent/songs/${encodeURIComponent(song.id)}/analysis`}>Analyze</Link>` on every song row.
- **`SongAnalysisPage.tsx` (`src/features/dashboard/SongAnalysisPage.tsx`):**
  - Header with back links (`← Overview`, `Songs`), song title, `Open in practice →` (`/songs/${song.id}`), and summary metrics strip (Ladder progress, Full-song runs, Best / Latest / Trend, Mastered X/Y).
  - **Run history card:** SVG accuracy/smoothness sparkline (when ≥ 2 full-song runs) + compact recent full-song runs table (`Date`, `Mode`, `Accuracy`, `Smoothness`, `Rough spots`), or clear empty state when 0 full-song runs.
  - **Annotated Staff card:** `<Staff song={song} verdicts={latestFullVerdicts} measureRange={selectedSection?.measureRange} noteRange={selectedSection ? [selectedSection.startIndex, selectedSection.endIndex] : undefined} showFingerings showNoteNames />` with `"Show full song"` reset when zoomed.
  - **Section Breakdown table:** One row per Stage 0 section (clicking a row zooms the Staff to that section). When `sec.fullSongRuns === 0` *(designer call)*, renders a neutral `"Not played yet"` badge, `—` for Full-song %, and `"No full-song runs yet"` instead of red `Needs work` / `0%`. Each row provides a **Pin toggle** (disabled once 3 sections are pinned unless already pinned) + **Strategy `<select>`** (`Auto`, `Slow isolate + stitch`, `Transition phrase`, `Tuning focus`, `Quick refresh`; omitting `Transition phrase` on 2-stage songs). On 1-stage tiny songs (`plan.stages.length <= 1`), hides pinning controls with a short note.
  - **Practice Strategy card:**
    - Live preview of `buildMasteryPlan(song, plan, analysis, { now, sourceMode, parentFocus: draftFocus })` showing every generated step, reps, `Pinned` vs `Auto` badge, and plain-English `reason` / `tuningCue`.
    - Optional 1-line **Coach note** `<input maxLength={140} />`.
    - **`Apply to Mastery plan`** button (saves `draftFocus` + freshly generated `masteryPlan` to `db.songProgress` via `applyParentFocus`, preserving ladder progress & `polishRound`, showing `"Mastery plan updated!"`) and **`Reset to automatic`** button (clears `parentFocus` via `clearParentFocus`, rebuilding automatic `masteryPlan` if unlocked or clearing it if `< 2` runs).
  - **Song Trouble Notes card** (with `<Fingerboard>` highlighting the #1 trouble note) & **Song Intonation card** (fingered spots + open-string tuning alerts for this song).
- **Kid Practice Integration (`PracticePage.tsx`, `MasteryJourneyCard.tsx`, `SongListPage.tsx`):**
  - `PracticePage.tsx`:
    - Show `🎯 Mastery plan` radio tab when `(masteryAnalysis.unlocked || hasActiveParentPins(progress.parentFocus)) && plan.stages.length > 1`.
    - Pass `parentFocus` into every `buildMasteryPlan(...)` call (tab open, `"🔄 Update plan"`, and Mastery `full-song` check-in).
    - On every completed full-song run (`finishedSong === true`), run `pruneMasteredParentFocus(progress.parentFocus, updatedAnalysis, now)` so mastered pinned sections auto-unpin cleanly.
  - `MasteryJourneyCard.tsx`:
    - Accept optional `coachNote?: string`; display a warm `📝 Coach note: ...` banner at the top of the card when non-empty.
    - *(Designer call)* When `analysis.fullSongRunCount === 0`, show `"Focus plan · set by parent"` in the header and hide the Section Health Map until she has ≥ 1 full-song run; for any section tile with `sec.fullSongRuns === 0` when `fullSongRunCount > 0`, show a neutral `"Not played yet"` state.
    - Show a subtle `pinned` tag on steps where `step.pinned === true`.

## Left to the Builder
- Exact CSS class names, SVG sparkline geometry/colors, and responsive layout (matching `dashboard.css` and `practice.css` tokens).
- Exact wording of empty states, confirmation banners, and dropdown labels.
- Test file organization covering `masteryAnalysis` parentFocus/pruning/sign-check, `songProgress`/backup round-trip, `songAnalysisView`, `SongAnalysisPage`, and `PracticePage`/`SongListPage` parent-focus integration.
