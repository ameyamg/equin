# Flashcards: generic card fields replace card kinds

## Context

Flashcards has two hard-coded **card kinds** (`toki-pona`, `qa`), each a plugin
that fixes a payload shape, its faces and how they draw. A deck whose cards are
plain facts (flag / country / capital) has no home: it was squeezed into `qa`
(one direction, no Show / Recall), so the demo's "World capitals" duplicates
every country as a Capitals card and a Flags card. Faces belong to the kind, not
the deck, so the demo's Toki Pona lists a *sitelen sitelen* face its cards don't
have. And the demo's face picker is dead: the settings endpoint checks faces
against the server kind registry, which a browser host lacks for `toki-pona`
(its server half is `machine/`-only) → `409 no card kind "toki-pona" here`.

Goal (asked by the user): a **deck declares its fields**; each field has a
**field type** contributed by a plugin to a Flashcards-owned field-type
registry (same type × capability idea as `plugins/fields`, not that plugin).
Show / Recall = the deck's face fields that its cards fill. The app core knows
nothing about Toki Pona, flags or interviews. Both card kinds are deleted.
Existing decks render **pixel-identical**, proven by a before/after diff.

Main today: "Toki Pona" (476 cards, all with sitelen sitelen derived) and
"Interview" (2990 qa cards); 0 memory rows, 16 rounds, 4 answers.

## Design

### Core model (`flashcards/plugins/decks/core`, replaces `internal/card-kind.ts`)

```ts
defineFieldType<V>({
  id, label,
  value: z.ZodType<V>,          // checked on every write
  help: string,                 // agent-facing; payloadHelp is built per deck
  text(v): string,              // plain text: summary, ask card, default chip
  identityText?(v): string,     // e.g. Toki Pona strips closing mark / commas
  computed?: { when: "render" | "write" }, // value comes from field.source
  askSuggestions?(v): string[],
})

interface DeckField {
  id: string;        // = face id = payload key (FACE_ID rule; today's ids kept)
  label: string; type: string;
  role: "face" | "attachment" | "extra" | "meta";
  source?: string;   // computed fields: the field they derive from
  attachTo?: string; // attachment: drawn above this face (qa figures)
  fold?: string;     // extra: fold button label (Explain / Details)
  options?: CardJson;
}
interface DeckFields {
  fields: DeckField[]; identity: string[]; summary: string[]; chip: string[];
  defaultDirection: Direction;
  ask?: { name; line; glyph?; lines?; guidance?; suggestions? };
  generate?: { by: string; what: string };  // a Generator contribution id
  example?: string;                          // field whose type draws a section example
}
```

`checkDeckFields` and `checkCard` (refuses unknown keys, values for computed
fields, a card with no face value). Card payload = `{ fieldId: value }`;
`derived` = `{ fieldId: value }` for write-computed fields.

### Registries

- **Web** `Flashcards.FieldType` (dispatch by type id): `component`
  (`{ type, field, value, source, size: card|answer|chip|extra|inline }` —
  `source` is the source field's value, e.g. for `data-long`), optional
  `Sample` (picker chip; default the label), `Example`, `AskLine`.
- **Server**, split so checking never depends on `machine/`:
  - `FlashcardsServer.FieldType({ type })` — portable, every host (fixes the 409 at its root).
  - `FlashcardsServer.FieldDerive({ type, derive(values) })` — partial, may live in `machine/`; keeps `CardKindUnavailableError`.
  - `FlashcardsServer.Generator({ id, generate })` — partial ("10 more").
- **Faces with no value hidden**: server keeps `filled_fields` on the deck
  (updated in `commitDeck`); the picker lists only filled face fields. Picker
  shown when there are > 2 face fields (qa's 2 → no picker, as today).
- **Per-card gaps**: `facesOf` (`round/web/components/study-screen.tsx:113`)
  picks only (from, to) pairs the card fills; `memory/core/internal/build-round.ts`
  skips a card with none.

### Generic card composition (`decks/web/components/card-face.tsx`)

One `CardFace` used by round, finish screen and ask thread: attachments
above the face; at `answer` size the extras as folds (one open at a time, the
DOM and CSS of qa's Explain / Details, moved from `qa-face.css` and renamed).
Wraps only when a card has an attachment/extra, so Toki Pona faces render bare
exactly as today.

### Field-type plugins

- `flashcards/plugins/field-types/`: `text` (looks `prompt` / `word`),
  `text-list` (joined "; "), `marked` (qa's `core/marked.ts`, line or bullets),
  `figure` (qa's `core/figure.ts` allow-list, themed), `image` (any SVG drawn as
  `<img src="data:image/svg+xml,…">`: isolated, no id clashes, ~200 KB cap,
  not themed — flags), `key` (meta).
- `flashcards/plugins/toki-pona` stays as an ordinary contributor, no card kind:
  types `toki-pona-text`, `sitelen-pona` (render-computed: font + name boxes,
  `Example`, chip glyph), `sitelen-sitelen` (write-computed: wasm renderer in
  `machine/`), generator `toki-pona-sentences` (vocabulary check), and a deck
  template `TOKI_PONA_DECK`.
- `qa` plugin is reduced to the `interview-flashcards/v2` source format + a
  `QA_DECK` template (fields declared instead of `kind`). Its kind is deleted.
- Ask: guidance / lines / suggestions become deck data; the core builds the ask
  card as "Label: text" lines (prompt text changes slightly, no pixel change).
- MCP: `flashcards_import_deck` / `write_deck` take `create: { fields }`
  (or a template id); `payloadHelp` built from the deck's fields.

### Migration (one push, per `plugins/database/plugins/migrations/CLAUDE.md`)

1. Schema (generated by `./equin build`): `flashcards_decks.fields` json +
   `filled_fields`; drop `kind` in the contract phase.
2. Data (`./equin build --custom-migration --migration-name flashcards_kinds_to_fields`,
   DML, idempotent): set each deck's `fields` from its kind; Toki Pona payloads
   `{toki, meanings}` → `{word, english}`, `derived.sitelenSitelenSvg` →
   `derived["sitelen-sitelen"]`; qa `figure` with `side: "question"` →
   `question-figure`, `side` dropped; rewrite `entity_versions`
   (`source_id = 'flashcards-deck'`) snapshots the same way; fill `filled_fields`.
   Card ids and face ids unchanged → direction keys, rounds, answers and memory
   untouched. Dry-run by `migration-applies-clean` on a fork of main.

### Demo (`apps/website/demos/workspace`)

- Regenerate `data/flashcards/toki-pona.json` in the new shape
  (`scripts/export-toki-pona.ts`). Its cards have no sitelen sitelen →
  that chip disappears (the user's request).
- **World flags** replaces World capitals: fields `flag` (image), `country`,
  `capital` (text), `note` (extra); one section per continent; every section
  picked (fixture sets settings explicitly — `pickAfterWrite` picks the first
  only); default Show = flag, Recall = country + capital. Every country gets
  its real flag from `flag-icons` (MIT, LICENSE vendored), Spain included;
  the hand-drawn flag generators are deleted.
- Picker: a chip whose press can't make a direction is drawn disabled (with
  why), and a failed save is shown, not only logged.

## Pixel-perfect before / after

Main is read-only and can't be seeded, so both sides are shot on **this
worktree's build**: before the refactor, then after.

- New `plugins/apps/plugins/flashcards/plugins/round/e2e/fields-pixels.ts`
  (`kind: "tool"`, `writes: true`, manual) with `--out <dir>` and
  `--compare <dir>`. It touches only DB rows, URLs and stable selectors (never
  kind or field code), so the same file runs on both builds. Written first.
- Seed (`openDeployDb`, as `round/e2e/compare-seed.ts` does): the worktree DB
  is a fork of main (real Toki Pona with pictures, Interview) plus the
  `qa/e2e/ml-sample.ts` deck (figures) and Portuguese; fixed round ids, items,
  seed and show/recall; ask messages inserted directly.
- Scenes, light and dark, fixed viewport, reduced motion, after
  `document.fonts.ready`: home deck cards + selector (Toki Pona, Interview,
  Portuguese); round question and revealed for each Toki Pona direction; qa
  card with answer figure, with question figure, Explain open, Details open;
  finish screen; ask thread; `flashcards-toki-pona/faces` exhibit.
- Compare with `diffImages` (`e2e-harness/e2e/image-diff.ts`): **0 differing
  pixels** required; any diff is fixed, not tolerated. Intended changes
  (demo's sitelen sitelen chip, World flags) are shown separately with
  `register_before_after`.

## Steps

0. Pixel script; build; capture the baseline into `$EQUIN_SCRATCH`.
1. Core field types, registries, `CardFace` (beside card kinds).
2. Generic field-type plugins (`figure.ts`, `marked.ts` moved with their tests).
3. Toki Pona rebuilt as types + generator + template; exhibit updated.
4. Consumers to `deck.fields`: write, ops, sync, history, settings, tools,
   generate, ask reply, round, selector, finish, tool-cards, fixtures, source
   format. Delete `CardKind`, `useCardKindParts`, the qa kind.
5. Schema + data migrations.
6. Demo: Toki Pona JSON, World flags, picker fixes.
7. Pixel diff = 0; CLAUDE.md of decks / round / qa / toki-pona updated.

## Verification

- `./equin test` on flashcards (field-type checks, `checkCard`, migration of
  payload shapes, `facesOf` with gaps, build-round skip), qa's moved tests,
  toki-pona tests, demos/workspace boot test (three decks, World flags with a
  flag per country).
- `qa/e2e/import-verify.ts` (re-import keeps cards and memory) and
  `round/e2e/round-verify.ts` pass.
- Migration: `./equin check migration-applies-clean`; after build, `query_db`
  shows main-shaped decks with `fields`, no `kind`, same card ids.
- `fields-pixels.ts --compare` → 0 pixels.
- Demo by hand (`./equin build --composition website`): Toki Pona picker saves
  and has no sitelen sitelen chip; World flags shows a flag, Show/Recall works,
  all continents picked, Spain has its flag.

## Risks

- Wrapper markup changing line wrap — wrap only when needed; the diff decides.
- Hot-swap window: old backend writes old shapes until the contract phase; the
  data migration re-runs guarded, new code tolerates an old-shape card briefly.
- Toki Pona identity must stay the same normalized text, or re-imports duplicate.
- Agents' tool calls change (`create.kind` → `create.fields`); tool-card tests and prompts updated.
