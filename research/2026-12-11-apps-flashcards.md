# Flashcards app: implementation plan

Design source of truth: prototype `proto-1796941087-qzib19` (scenes `home`,
`home-toki`, `card`, `card-revealed`, `card-settings`, `done`). This plan covers
the app and the Toki Pona deck. The ML deck (Q/A cards with figures) is a
separate later task; the scenes `home-ml`, `card-ml*` are not implemented here.

## Context

The user wants a flashcard app they open when they like, for as long as they
like: no due counts, no streak, no timer, no typing. A round is a queue of
cards; a missed card comes back a few cards later until it is answered right;
a known card rests for a growing time before it can be asked again. The first
deck is Toki Pona (words and sentences, in English, sitelen pona, sitelen
sitelen and the latin word, in any show → recall combination).

Decisions already taken with the user:

- Calm design only, dark by default.
- Queue + rest hybrid (rules below). Memory is tracked **per direction**.
- The finish screen offers New cards / Mix / Rehearse and a free-form count.
- Deck content is **not in the repo**.
- Each implementation step pushes itself once build, checks and tests pass.

## Where decks live

**In the database, edited by agents through MCP tools.** Not files, not repo.

- Decks, their topic tree and their cards are rows on the instance the user
  runs (main). Progress is next to them, so a card and its memory share one id
  space and one transaction.
- The "agents cannot edit main" problem has a designed answer: an MCP tool is
  the agents' own channel into main (`agentWrite: "agent-channel"`, the route
  `edit_page` and `generate_image` already use). Two tools, contributed with
  `Mcp.tool` (`plugins/infra/plugins/mcp`):
  - `flashcards_read_deck({ deck?, node? })`: list decks, or one deck's tree
    and cards.
  - `flashcards_write_deck({ deck, ops })`: create a deck; add, edit, move,
    delete nodes and cards. Every op is validated by the card kind (below)
    before anything is written; the whole call is one transaction.
- Every tool write records a version through `history/engine`
  (`defineHistorySource`, `coalesce: false`), so an agent's edit can be seen
  and restored from the deck's history dialog (`history/dialog`).
- Deleting a card through the tool keeps its memory rows only while the card
  exists (FK cascade); an edit keeps the card id, so progress survives edits.

Why not files in `~/.equin/apps/flashcards/`: progress would point at ids in
files the database cannot constrain, and it needs its own watcher, parser and
history. Why not `tasks/proposals`: it is the right tool for a single record
the user reviews field by field; a deck is hundreds of cards and the user said
agents should be able to edit. The history source gives the undo instead.

A fork of equin starts with no deck; "+ New deck" (later task) and any agent
can create one through the same tool.

## Plugin layout

`plugins/apps/plugins/flashcards/` (empty namespace), children:

| Plugin | Holds |
|---|---|
| `shell` | `core/app.ts` (`defineApp`, id `flashcards`, `colorMode: "dark"`), layout, theme measured off the mock, `config/ui/theme-engine/@app/flashcards/theme.jsonc` |
| `decks` | tables, live reads, `Flashcards.CardKind` slot, the two MCP tools, history source |
| `memory` | the scheduler (pure, in `core/`), memory / rounds / answers tables and endpoints |
| `home` | the home pane: deck cards, selector, count, Play |
| `round` | the study pane, settings side pane, finish screen |
| `toki-pona` | the Toki Pona card kind: faces, sitelen pona font, sitelen sitelen renderer, sentence generation |
| `isle-building` | the app's building on Isle |

Skeleton precedent: `plugins/apps/plugins/chord/` (`shell`, `trainer`,
`progress`). Copy its code, not the `create-app` skill's icon text, which is
stale.

## Data model (`decks`, `memory`)

Plain drizzle `pgTable` as in `chord/plugins/progress/server/internal/tables.ts`,
JSON columns through `parsedJson`.

- `flashcards_decks`: id, name, kind (card-kind id), picked node ids,
  show faces, recall faces, round size, last mode.
- `flashcards_nodes`: id, deck, parent, title, rank, example, notes (for a
  lesson: the grammar it teaches, read by the sentence generator).
- `flashcards_cards`: id, deck, node, payload (kind-specific JSON), origin
  (`authored` | `generated`), rank.
- `flashcards_memory`: (card, direction) → step, rest-until, last answer,
  missed-last-round. Direction is the sorted show set + `>` + the sorted recall
  set.
- `flashcards_rounds`: id, deck, mode, seed, items (card + direction), started,
  finished.
- `flashcards_answers`: round, seq, card, direction, answer
  (`wrong` | `right` | `far`), at. Append-only.

Reads are live (`liveCollection` / `liveValue` + `serveCollection` /
`serveValue`, `useLive`); endpoints are writes only (`defineEndpoint`,
`implement`, `useEndpointMutation`): start round, answer, finish round, update
deck settings.

**Card kinds are code, decks are data.** `Flashcards.CardKind({ id, payload
schema, faces, directions, renderFace, validate, onWrite })` in `decks`.
`toki-pona` contributes the only kind for now; the ML task adds a Q/A kind
with figures. `home` and `round` use the slot's generic API only.

## Scheduler (`memory/core`, pure and unit-tested)

- **Replaced 2026-12-11 by FSRS** at the user's request
  (`research/2026-12-11-apps-flashcards-fsrs.md`): the rest ladder below is
  gone. The buttons are Again (red) / Shaky (yellow) / Good (green); a card's
  first answer in a round rates it (FSRS Again / Hard / Good) and sets its
  rest; Shaky clears the card like Good. Not soon is no longer offered.
- (Before FSRS) Rest ladder: 1 day, 3 days, 1 week, 3 weeks, 2 months, 6
  months; right first try climbed a step; not soon climbed three.
- Wrong: back into the queue 2 to 4 cards later (seeded random); stays in the
  round until answered right.
- Round building, by mode: **New** = never-seen cards in deck order;
  **Rehearse** = ready cards (rest over), lowest recall now first (FSRS); **Mix** = last round's misses first, then ready cards, then
  new ones to fill the count. Only picked nodes and the deck's current
  direction count.
- The in-round queue is derived: `queueOf(items, answers, seed)`. The server
  stores items and answers; nothing else. A reload resumes the round exactly.
- A node's bar: cards of the current direction known (last rating Shaky or
  Good), over its cards.

## Toki Pona kind (`toki-pona`)

- Payload: `{ word | sentence, english, sitelenSitelenSvg }`. Faces: English,
  sitelen pona, sitelen sitelen, word.
- Sitelen pona: the nasin-nanpa 4.0.2 font (MIT) shipped with the plugin and
  declared by a plugin-local `@font-face`; text is the latin word, the font's
  ligatures draw the glyph. No letter-spacing on it (it breaks the ligatures).
  First to verify: how a plugin ships a font file (`web-artifacts/CLAUDE.md`);
  there is no precedent.
- Sitelen sitelen: `olafjanssen/sitelen-sitelen-renderer` (MIT, wasm,
  `render_svg`). Run on the server in the kind's `onWrite`, the SVG stored in
  the payload with its global `<style>` stripped; the page never loads the
  wasm. Colours come from CSS on the symbol's own paths (see the mock).
- "10 more" on a lesson: a `defineJob` in the `machine/` half calling
  `runClaudePrint` with a zod `output` (precedent
  `tasks/task-title/machine/internal/generate-title.ts`, wrapped in
  `heldAtClaudeLimit`). Input: the lesson's notes, the words the user has
  already met, the lesson's existing sentences. Every returned sentence is
  refused unless each word is in the deck's word cards. Written as
  `origin: generated`.
- The deck itself (120 words in three groups, nine lessons with starter
  sentences, as in the mock) is authored once on main through
  `flashcards_write_deck`, by its own task.

## Theme and UI

- Theme: `shell/web/internal/theme.ts`, every value commented with the mock's
  CSS variable (precedent `apps/prototypes/plugins/shell/web/internal/theme.ts`).
  Dark palette from the mock; the light one is kept as the theme's light side.
  Display font Fraunces (in the Google catalog, weights 400 to 700; the mock's
  italics need the loader checked, else a token added to its group).
- Primitives to reuse: `Button`, `IconButton`, `Meter`, `ToggleChip`, `Sheet`,
  `Tree` + `useTreeModel`, `defineShortcut`. Missing and to add as primitives,
  not in the app: tri-state selection on `Tree`, a number stepper.
- The deck list on home is a `DataView` (the repo rule for record lists) with
  a card layout matching the mock.
- Keys: Space reveals; 1 / ←, 2 / → / Space, 3 / ↑ answer; S or `,` opens
  settings; Esc closes. No visible hints.

## Tasks (supervisor mode, main track)

Each step ends with build, checks, tests, then `./equin push -m`.

1. **Shell and theme.** App, dark theme, empty home pane, Isle building.
2. **Decks.** Tables, live reads, card-kind slot, MCP tools, history source,
   Toki Pona kind with font and sitelen sitelen rendering.
3. **Toki Pona content** (after 2 is on main and main has rebuilt, so the tool
   is listed): author the deck through the tool. No code.
4. **Scheduler and memory** (after 2, parallel to 3): pure core with tests,
   tables, endpoints.
5. **Home** (after 3 and 4): deck cards, selector, count, Play. Compare
   scenes `home`, `home-toki`.
6. **Round** (after 5): card, reveal, answers, settings pane, finish screen.
   Compare scenes `card`, `card-revealed`, `card-settings`, `done`.
7. **Sentence generation** (after 6): the "10 more" job.
8. **Close-out** (after 7): one e2e flow (`round/e2e/round-verify.ts`: play a
   round with a miss, check the card returns and the finish screen), all
   compare scenes passing, CLAUDE.md of each plugin.

## Verification

- `./equin test plugins/apps/plugins/flashcards`: scheduler rules (ladder,
  miss, not-soon, re-ask gap within 2 to 4, mode building, resume from
  answers), the Toki Pona validator.
- Per scene: `./equin run plugins/apps/plugins/prototypes/plugins/compare/e2e/compare-diff.ts
  --name proto-1796941087-qzib19 --metrics <plugin>/e2e/proto-1796941087-qzib19.parts.json
  --fail-on-metrics --scene <scene> --options theme=dark`.
- The e2e flow above on the worktree build.
- MCP tools: read a deck, add a card, restore the version from the history
  dialog.

## Out of scope

ML deck and its Q/A kind, "+ New deck" generator, audio, light-theme polish.
