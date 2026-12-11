# decks

Decks live in the database, on the instance the user runs (main); deck
content is never shipped in the repo. Agents edit them through two MCP tools
(their channel into main); every write is a version of the deck's history.

## Model

- `flashcards_decks` — a deck: name (unique), `kind` (a card kind id), and
  what the user last chose to study (picked nodes, shown / recalled faces,
  round size, mode).
- `flashcards_nodes` — the section tree (groups, lessons, topics): parent,
  title, fractional `rank` among siblings, `example`, `notes`.
- `flashcards_cards` — a card: `payload` (authored, checked by its kind) and
  `derived` (computed by the kind's writer on write, where it runs — Toki Pona's
  sitelen sitelen SVG), `origin` (`authored` | `generated`).
- `flashcards_placements` — (card, node) at a `rank` among the node's cards.
  **A card can sit in several sections and stays ONE card** (one id, so one
  memory per direction): answering it in one section counts in all.
  A kind's `identity(payload)` keeps a deck from holding the same card twice:
  adding one the deck holds is refused, naming the card to `place_card`.

The deck's direction is its shown and recalled faces; `directionKey` (core)
spells it once (`sitelen-pona,word>english`) — memory is kept per direction.
`updateDeckSettingsEndpoint` (`PATCH /api/flashcards/decks/:deckId/settings`)
changes what the user chose: picked sections (the deck's own), faces (its
kind's, a real direction), round size, last mode.

A deck never rests with nothing picked while it holds sections: every write
ends with `pickAfterWrite` — the picks it keeps (a deleted section's pick
goes), else the first section in deck order that holds cards (a new deck's
first lesson, or a deck whose picked sections were all deleted). Home's Play
still says why it cannot start (no cards picked, nothing new, …).

Live reads: `flashcards.decks` (whole set, oldest first), `flashcards.nodes` and
`flashcards.placements` (whole set per `deckId`), `flashcards.cards` (window
by `deckId`, or `{ ids }`).

## Card kinds are code, decks are data

`defineCardKind` (core) declares a kind: faces, default direction, payload
schema + `payloadHelp`, `identity`, `summary`. A kind plugin contributes:

- web: `Flashcards.CardKind({ match: kind.id, kind, component })` — a
  dispatch slot drawing one face (`CardFaceProps`: kind, face, payload,
  derived, size `card` | `answer` | `chip`); `useCardKinds()` lists kinds.
- server: `FlashcardsServer.CardKind({ kind })` from the kind's portable
  `server/` half — a complete list, so every host serving decks knows every
  kind (the browser-host coverage guard fails the build of a host booting
  the decks without one of its contributors; report-1797006037-r5ds35: the
  demo answered a Toki Pona deck's settings save with a 409 when the kind
  lived in `machine/` only).
- where it can run (often `machine/`): `FlashcardsServer.CardKindWriter({
  kind, derive?, generate? })` — what the kind computes when its cards are
  written. `derive` takes a write's payloads at once; throw
  `CardKindUnavailableError` when it cannot run at all (the write is
  refused, nothing written). `generate` writes more cards for a lesson ("10
  more", the `generate` plugin); only for a kind whose core declares
  `generates`. A host without the writer writes the kind's cards with
  nothing derived. `cardKindOf(id)` joins the two (`ServerCardKind`).

Optional `ask` (core) and the web parts `CardGlyph` / `AskLine` say how a
kind's cards are talked about in the round's ask thread (the `ask` plugin's
CLAUDE.md); every field has a generic default.

Consumers (tools, home, round, ask) name no kind.

## Tools

- `flashcards_read_deck({ deck?, node? })` — no deck: the decks; a deck (id
  or name): its tree with each card's id and summary, marked with the other
  sections holding it; `node` narrows to a subtree. Past 400 cards, counts
  only.
- `flashcards_write_deck({ deck, create?: { kind }, ops })` — ops in order
  (`add_node`, `edit_node`, `move_node`, `delete_node`, `add_card { payload,
  nodes[] }`, `edit_card`, `place_card`, `unplace_card`, `delete_card`,
  `rename_deck`). Sections are named by id, `$ref` (set by an earlier op of
  the call) or unique title; cards by id, `$ref` or identity. Every payload is
  checked and derived BEFORE the transaction; the ops then apply to an
  in-memory copy (`applyOps`, pure, tested) and the difference is written in
  one transaction holding the deck's row (`writeDeckState`). Any refusal
  writes nothing.

- `flashcards_import_deck({ deck, create?, file, removeCards? })` (the
  `machine/` half: it reads a file on this computer) — a whole deck from a
  **source-format file** or a **deck document**. A file with a top-level
  `"format"` field is converted by the `FlashcardsServer.SourceFormat`
  contribution of that id (`DeckSourceFormat`, core: `{ id, kind, label,
  toDocument }`, pure, owned and tested by the kind's plugin — qa's
  `interview-flashcards/v2`), so an agent imports the user's file as is and
  keeps no converter of its own; the format's `kind` must be the deck's.
  Otherwise the file is a deck document
  (`DeckDocumentSchema`, core: `{ sections: [{ title, example?, notes?,
  sections?, cards?: [payload…] }] }`). The way in for a deck too big for
  ops (thousands of cards: an agent cannot write them as tool arguments).
  Importing makes the deck exactly the document (`server/internal/sync.ts`,
  pure, tested): sections matched by title path (sibling titles must
  differ), cards by their kind's `identity` — a matched card keeps its id,
  so its memory; its derived data is kept while its payload is unchanged
  and derived again otherwise (only those are derived). What the document
  no longer holds is removed — **only when the call says how many**:
  `removeCards` must equal the count the import removes (absent = 0), else
  it is refused naming the count and the cards. A removed card's memory
  rows cascade with it; a history restore brings the card back (same id)
  but not its memory, so an empty or cut-short file can never wipe a deck by
  accident. Ranks are minted deterministically from order,
  so re-importing an unchanged document writes nothing. Same transaction and
  history version as a write (`commitDeck`, shared with `writeDeck`).

Each tool's answer text is written by one formatter and read back by one
reader in core (`tool-answer.ts`: `formatReadDeckAnswer` /
`readReadDeckAnswer`, and the same pair for write and import), so the
transcript cards (the `tool-cards` plugin) cannot drift from what the tool
says. Change an answer there, never in the tool.

`writeDeck` (the write tool's work, `by` naming the writer in the version's
label) and `readDeckState` are exported for the generate plugin.

## History

`flashcards-deck` history source, `coalesce: false`: one version per write
(labelled with what changed). A version holds the content without derived
data or study settings, so it stays the size of the text; a restore keeps a
card's derived data when its payload is unchanged and derives it again
otherwise. Ids are kept, so restored cards keep their memory. Restore through
`POST /api/history/flashcards-deck/:deckId/versions/:versionId/restore`
(home's open deck card: its history button opens the dialog, each version
shown as its sections and card counts against the deck now).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Flashcards decks, web half: registers the fcdeck / fcnode / fccard id kinds and owns Flashcards.CardKind — every card kind's face renderer, dispatched on the kind id (with the kind's faces beside it, read through useCardKinds). Flashcards decks, the record: the flashcards_decks / flashcards_nodes / flashcards_cards / flashcards_placements tables (a card belongs to its deck and sits in one or more of its sections — one card, one memory, however many sections hold it), served live (flashcards.decks, .nodes and .placements per deck, .cards as a window and by id); FlashcardsServer.CardKind, every card kind a deck may be (its payload check, identity and faces — on every host), and FlashcardsServer.CardKindWriter, what a kind computes when its cards are written, where that can run (derived data, generated cards); the flashcards_read_deck and flashcards_write_deck MCP tools (ops in order, one transaction, every payload checked and derived before any row is written); the deck history source (every tool write a version, restorable); and the deck settings endpoint (picked sections, shown / recalled faces — the deck's direction — round size, last mode).
- Web:
  - Slots: `Flashcards.CardKind`
  - Slot contributors:
    - `Flashcards.CardKind` ← `apps.flashcards.qa`
    - `Flashcards.CardKind` ← `apps.flashcards.toki-pona`
  - Contributes:
    - `IdKinds.Kind` "fccard"
    - `IdKinds.Kind` "fcdeck"
    - `IdKinds.Kind` "fcnode"
  - Uses:
    - `ids.IdKinds`
    - `primitives/css/text.Text`
    - `primitives/slot-render.defineDispatchSlot`
  - Exports (types): `CardKindParts`
  - Exports (values):
    - `Flashcards`
    - `useCardKindParts`
    - `useCardKinds`
- Server:
  - Contributes:
    - `ids.kind` "fccard"
    - `ids.kind` "fcdeck"
    - `ids.kind` "fcnode"
    - `resource.declare` "flashcards.cards"
    - `resource.declare` "flashcards.cards:groups"
    - `resource.declare` "flashcards.cards:rows"
    - `resource.declare` "flashcards.decks"
    - `resource.declare` "flashcards.decks:rows"
    - `resource.declare` "flashcards.nodes"
    - `resource.declare` "flashcards.nodes:rows"
    - `resource.declare` "flashcards.placements"
    - `resource.declare` "flashcards.placements:rows"
  - Uses:
    - `database.db`
    - `history/engine.defineHistorySource`
    - `history/engine.recordVersion`
    - `ids.IdKinds`
    - `infra/endpoints.HttpError`
    - `infra/endpoints.implement`
    - `infra/entities.defaultNow`
    - `infra/entities.defineEntity`
    - `infra/mcp.Mcp`
    - `network/live.serveCollection`
  - DB schema: `plugins/apps/plugins/flashcards/plugins/decks/server/internal/tables.ts`
  - Exports (types):
    - `CardKindWriterSpec`
    - `CardState`
    - `DeckOp`
    - `DeckState`
    - `DeriveResult`
    - `GenerateAnswer`
    - `GenerateInput`
    - `ImportDeckInput`
    - `ImportDeckOutcome`
    - `NodeState`
    - `RefusedCard`
    - `ServerCardKind`
    - `WriteDeckInput`
    - `WriteDeckOutcome`
  - Exports (values):
    - `_flashcardsCards`
    - `_flashcardsDecks`
    - `_flashcardsNodes`
    - `_flashcardsPlacements`
    - `cardKindOf`
    - `CardKindUnavailableError`
    - `deckChanges`
    - `deriveAll`
    - `FlashcardsServer`
    - `importDeck`
    - `readDeckState`
    - `sourceFormatOf`
    - `sourceFormats`
    - `writeDeck`
  - Register:
    - `defineHistorySource('flashcards-deck')`
    - `mcpTool('flashcards_read_deck')`
    - `mcpTool('flashcards_write_deck')`
  - Resources:
    - `flashcards.cards` (keyed, window)
    - `flashcards.cards:groups` (push)
    - `flashcards.cards:rows` (keyed, point)
    - `flashcards.decks` (keyed)
    - `flashcards.decks:rows` (keyed, point)
    - `flashcards.nodes` (keyed)
    - `flashcards.nodes:rows` (keyed, point)
    - `flashcards.placements` (keyed)
    - `flashcards.placements:rows` (keyed, point)
  - Routes: `PATCH /api/flashcards/decks/:deckId/settings`
- Core:
  - Uses:
    - `fields.FieldsRecord`
    - `fields.nullable`
    - `fields/date/config.dateField`
    - `fields/int/config.intField`
    - `fields/json/config.jsonField`
    - `fields/rank/config.rankField`
    - `fields/text/config.enumTextField`
    - `fields/text/config.textField`
    - `ids.defineIdKind`
    - `ids.idKindField`
    - `ids.IdOf`
    - `infra/endpoints.defineEndpoint`
    - `infra/entities.entityRef`
    - `network/live.liveCollection`
    - `network/live/query-resource.compositeKey`
    - `packages/list-bound.cappedList`
    - `packages/list-bound.cappedRecord`
  - Exports (types):
    - `CardAsk`
    - `CardAskSpec`
    - `CardFace`
    - `CardFaceProps`
    - `CardId`
    - `CardJson`
    - `CardKind`
    - `CardKindSpec`
    - `CardOrigin`
    - `DeckChangeCount`
    - `DeckChanges`
    - `DeckDocument`
    - `DeckDocumentSection`
    - `DeckId`
    - `DeckListEntry`
    - `DeckSnapshot`
    - `DeckSourceFormat`
    - `DeckToolRefusal`
    - `Direction`
    - `DirectionKey`
    - `ImportDeckAnswer`
    - `NodeId`
    - `PayloadCheck`
    - `ReadDeckAnswer`
    - `ReadDeckCard`
    - `ReadDeckSection`
    - `ReadImportDeckAnswer`
    - `ReadReadDeckAnswer`
    - `ReadWriteDeckAnswer`
    - `RoundMode`
    - `SourceConversion`
    - `WriteDeckAnswer`
  - Exports (values):
    - `CARD_ORIGINS`
    - `cardFields`
    - `cardIdKind`
    - `CardJsonSchema`
    - `CARDS_PER_DECK_MAX`
    - `cardsEntityRef`
    - `DECK_DOCUMENT_BOUNDS`
    - `DECK_HISTORY_SOURCE`
    - `DeckDocumentSchema`
    - `deckFields`
    - `deckIdKind`
    - `DECKS_MAX`
    - `decksEntityRef`
    - `DeckSnapshotSchema`
    - `defineCardKind`
    - `describeDeckChanges`
    - `directionKey`
    - `directionProblem`
    - `FACES_MAX`
    - `flashcardsCards`
    - `flashcardsDecks`
    - `flashcardsNodes`
    - `flashcardsPlacements`
    - `formatImportDeckAnswer`
    - `formatReadDeckAnswer`
    - `formatWriteDeckAnswer`
    - `GENERIC_ASK_SUGGESTIONS`
    - `nodeFields`
    - `nodeIdKind`
    - `NODES_PER_DECK_MAX`
    - `nodesEntityRef`
    - `placementFields`
    - `PLACEMENTS_PER_DECK_MAX`
    - `placementsEntityRef`
    - `readImportDeckAnswer`
    - `readReadDeckAnswer`
    - `readWriteDeckAnswer`
    - `ROUND_MODES`
    - `ROUND_SIZE_MAX`
    - `updateDeckSettingsEndpoint`
- Cross-plugin:
  - Imported by:
    - `apps/flashcards/ask`
    - `apps/flashcards/fixtures`
    - `apps/flashcards/generate`
    - `apps/flashcards/home`
    - `apps/flashcards/memory`
    - `apps/flashcards/presets`
    - `apps/flashcards/qa`
    - `apps/flashcards/round`
    - `apps/flashcards/selector`
    - `apps/flashcards/toki-pona`
    - `apps/flashcards/tool-cards`
    - `apps/website/demos/workspace/story`
- Machine:
  - Register: `mcpTool('flashcards_import_deck')`

<!-- AUTOGENERATED:END -->
