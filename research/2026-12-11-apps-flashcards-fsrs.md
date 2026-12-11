# Flashcards: FSRS scheduling, Again / Shaky / Good

Task: task-1796984396-eo0ymw. Design source: prototype `proto-1796941087-qzib19`
(answer buttons already mocked: Again / Shaky / Good, no dots).

## Context

The scheduler (`memory/core/internal/scheduler.ts`) moves every card up one
fixed ladder (1 d, 3 d, 1 w, 3 w, 2 mo, 6 mo). The user wants it personal: a card
that was hard to memorise should come back more often, and a "right but not
sure" answer should bring a card back sooner without re-asking it in the same
round. Research (spacing effect, Cepeda 2008; expanding vs equal spacing,
Kang 2014; FSRS benchmark vs SM-2 and Leitner) points to a per-card memory
model scheduling each card when its predicted recall falls to a target —
FSRS. Decisions taken with the user:

- FSRS, through `ts-fsrs` (MIT, 6.0.1), default parameters, target retention 90%.
- Three buttons: **Again / Shaky / Good** = FSRS Again / Hard / Good. No Easy.
- A miss is still re-asked 2–4 cards later in the round (unchanged).
- Shaky does **not** re-ask in the round (replaces the uncommitted
  "once more at the end of the round" change in this worktree).
- Existing progress is **reset**: every card starts new under FSRS.
- "Known" (deck bars, Rehearse count) = last rating Shaky or Good.

## Rules (`memory/core`, pure, tested)

- **One rating per card per round: its first answer.** Again / Shaky / Good
  map to Rating.Again / Hard / Good and go through `ts-fsrs` 6 — as built: the FSRS-7 model
  (`defineScheduler`, default weights, `fractionalDays: true`, desired
  retention 0.9), no fuzz, so a replay is exact. The round's re-ask is the
  learning step. Later answers of the same card in the
  same round (after a miss) only drive the queue; they don't touch memory.
  This is Anki's relearning: the lapse is counted once, the interval comes
  from FSRS's post-lapse stability.
- **Queue** (`queue.ts`): back to the committed behaviour — wrong re-asks at
  `reaskGap`, anything else clears the card. Shaky clears. Drop the
  uncommitted `shaky` set / end-of-round requeue. `CardOutcome` gains
  `"shaky"`.
- **Ready** = `due ≤ now`. **Rehearse**: last round's misses first (as
  today), then ready cards by lowest predicted recall now
  (`retrievability`) first. **Mix**: the same, then new cards. **New**:
  unchanged. A card not due is never asked (the user's "front of the line,
  only if its rest has passed" model).
- **Known** = memory exists and its last first-answer rating is Hard or Good.
- **What a button says**: `previewRest(memory, missedThisRound)` → per
  answer the rest it leads to, in words (`restLabel(ms)`: "until tomorrow",
  "4 days", "3 weeks", "2 months"). Again: "in a few cards" / "next". After
  a miss this round, Shaky and Good both say the rest the miss already set.
- `ANSWERS` stays `wrong | shaky | right | far` (logged answers hold `far`;
  the UI no longer offers it; a `far` replay rates Good).
- Delete: `REST_LADDER_DAYS`, `MAX_STEP`, `FAR_STEPS`, `restMs`,
  `nextStep`, the step-based `nextMemory`.

## Storage (`memory/server/internal/tables.ts`)

`flashcards_memory`, per (card, direction):
`stability real`, `difficulty real`, `due timestamptz`, `reps int`,
`lapses int`, `lastRating` (`parsedText`, `again | hard | good`),
`lastAnsweredAt`, `lastMissedRoundId` (kept). Drop `step`, `rest_until`,
`last_answer`.

Reset: a custom DML migration
(`./equin build --custom-migration --migration-name flashcards_memory_fsrs_reset`)
`DELETE FROM flashcards_memory`, created **before** the schema change so it
runs first (the new NOT NULL columns can then be added to an empty table).
Rounds and answers are kept (history; the finish screen's misses still read
`lastMissedRoundId` only from new rows, so the first round after the reset
has no "misses first").

`answerCard` (`rounds.ts`): rate only when `state.outcomes.get(cardId)` was
`"unasked"` before this answer; otherwise insert the answer and leave memory.

## Reads

- `RoundViewSchema.steps` → `memory`: per round card `{ cardId, stability,
  difficulty, due, reps, lapses, lastRating, lastAnsweredAt }` (absent = new).
  The study screen and the ask handler read it.
- `flashcards.progress`: `isKnown` on `lastRating`.
- `ask` `lastAnswerOf`: `missed-now` / `new` / `wrong-before` (last rating
  Again) / `shaky-before` (Hard) / `right` (Good) with `rested` from
  `due − lastAnsweredAt`; drop the uncommitted `shaky-now`.

## UI (`round`)

Already done in this worktree and kept: three buttons in red / yellow
(`--warning`, the mock's `--meh`) / green, keys 1 / ←, 2 / ↓, 3 / → / Space,
the yellow segment for a card first answered Shaky. Changes:

- Shaky subtitle: its FSRS rest ("rests 2 days"), no "Still shaky" state.
- `clearedInOrder`: a card's state is its first answer (`ok` / `shaky`) or
  `again` once missed.
- Finish screen: unchanged (counts misses).

Mockup: update `proto-1796941087-qzib19` first — Shaky says "rests 2 days",
Good "rests 4 days" (sample FSRS values), drop the `card-shaky` scene and the
end-of-round requeue.

## Files

- `plugins/apps/plugins/flashcards/plugins/memory/package.json` — add `ts-fsrs`.
- `memory/core/internal/scheduler.ts` (rewrite on ts-fsrs), `queue.ts`,
  `build-round.ts`, `live.ts`, `index.ts`, their tests.
- `memory/server/internal/tables.ts`, `rounds.ts`, `resources.ts`; the
  reset migration.
- `round/web/components/study-screen.tsx`, `round.css`;
  `ask/core/internal/last-answer.ts`, `ask/server/internal/handlers.ts`,
  `ask/web/components/ask-thread.tsx`.
- `round/e2e/compare-seed.ts` (seeds memory), `round/e2e/round-verify.ts`.
- Docs: `memory/CLAUDE.md`, `round/CLAUDE.md`, the scheduler section of
  `research/2026-12-11-apps-flashcards.md`, the plugins' descriptions.

## Verification

- Unit tests: rating mapping; first answer only rates; Again → due ≈ 1 day
  for a new card, Good > Hard > Again intervals; difficulty rises after
  Again / Hard so the next Good interval is shorter than an easy card's;
  `buildRound` orders ready cards by lowest retrievability, skips not-due;
  `queue` shaky clears.
- `./equin test plugins/apps/plugins/flashcards`, `./equin build`.
- `round/e2e/round-verify.ts` passes; play a round on the build: miss one,
  Shaky one, Good the rest; check `flashcards_memory` (one row per card,
  the missed card's due ~1 day, Shaky's shorter than Good's).
- Before/after of the round screen (`register_before_after`).
