# Every disclosure folds with motion — structural fix

Task: task-1797347932-nyb2mp. Asked by the user after the flashcards deck card
opened and closed with no animation.

## Context

Disclosure content is meant to fold with motion. The only enforcement is the
lint `collapsible/no-unanimated-disclosure`, which follows a disclosure boolean
inside one component. The deck card had its trigger (`aria-expanded={open}`) in
a child component and its gate (`{open ? body : null}`) in the parent, so the
rule saw nothing. The deck card is fixed in this worktree (not pushed).

The first idea — hand out an opaque fold handle instead of a boolean `open` —
was measured and dropped:

- Of 32 hook call sites, `open` is legitimately read outside trigger and
  content in ~11 render sites, ~4 non-render sites (a websocket enabled only
  while open, "ensure open" before sign-in) and ~10 pass-downs (one a public
  contract: the health report's `GlanceProps.expanded`).
- It would not have fixed the bugs. Of the unanimated disclosures on screen
  today, most never touch `useCollapsible`.

Unanimated today (measured, ~70% confidence the list is complete):

| Surface | Shape | Why no guard sees it |
|---|---|---|
| Page editor: collapse a block's children | flat list | rows filtered in another file (`flattenVisible`) |
| Settings → Config auto-merge review | flat list | closed rows never emitted by core |
| Flashcards section picker | flat list | filter in a recursive `walk` |
| Jukebox library tag/artist tree | flat list (tree) | `model.flat.map` by hand, no `aria-expanded` |
| Tag picker tree (Places filter, Mail labels, picker popovers) | flat list (tree) | same |
| Pasted text block (composer, sent messages) | block | class toggle on `max-height` |
| Flashcards answer side, extra-field folds | block | gate on a derived local |
| Agent thread body and composer | block | gate on a derived local |
| Config detail "View diff" | block | no `aria-expanded` at all |

So there are two kinds of disclosure, each with its own primitive, and each
needs its own structural fix:

- **Block fold** — one trigger, one content box: `collapsible` (`FoldMotion`).
- **Flat-list fold** — rows come and go in a flat list: `virtual-rows/row-fold`
  (`useRowFold`).

## Design

One idea for both: **a disclosure trigger can only be obtained from the
primitive that folds its content, and that primitive fails loudly when the
fold is not drawn.**

### 1. Triggers come only from primitives (rung 3, syntactic)

New rule `collapsible/no-adhoc-disclosure-trigger`: a raw `aria-expanded`
(JSX attribute, object key, `setAttribute`) and a native `<details>` are
rejected outside the primitives that own a trigger. No data flow, so no
component boundary to miss. Precedent: `theme-boundary/no-adhoc-theme-scope`.

- Allowed on the same element: `aria-haspopup` (not `false`) or
  `role="combobox"` — a popup is not a fold. 8 of 9 popup sites already comply;
  `phone-action-button.tsx:605` gets `aria-haspopup`.
- Self-exempt (`sanctioned`, per file): collapsible, `css/row`
  section-header-row, the four data-view fold files, `tree`, `row-fold`.
- Website iceberg (its own imperative scene): `sanctioned` in its plugin.
- `No flaw:` JSX accepts any ARIA attribute on any host, so no API can
  withhold it.

### 2. Block folds: the trigger proves its fold (rung 2 + rung 4)

In `collapsible/web/internal/use-collapsible.ts` and `collapsible.tsx`:

- `contentProps` carries an opaque `fold` token; `FoldMotion` registers under
  it. A hand-built `<div id={contentId}>` registers nothing.
- `contentId` leaves the public return and context; the context carries the
  trigger and content bags instead (3 readers migrate: health-row,
  section-header-row, place-facts). A trigger can then only name a region the
  hook issued.
- `useCollapsible({ parts })` → `partProps(key)` for one trigger over several
  regions (Mail sidebar "More": `view-core` `tucked` takes the fold props).
- `SectionHeaderRow` takes a `trigger` bag instead of `open` + `onClick`.
- **Fold check**: on a closed→open flip, `useCollapsible` verifies a
  `FoldMotion` holding its token saw that flip. Otherwise it reports
  `no-fold` (nothing drew the region) or `mounted-open` (the fold was itself
  gated). Reported through a `defineReportSink` and a new collector
  `reports/plugins/unanimated-disclosure` (template:
  `reports/plugins/popover-anchor-lost`), plus `console.error` in dev.
  `Compensates for:` `useCollapsible` hands out `open`, which legitimate
  readers need, so content can be gated on it in any spelling.
- `useExpandAll` and single-open lists need no change: each row is a
  controlled `useCollapsible`.

The old data-flow rule is narrowed to its hook sources (`open` from the hooks,
`expanded.has`): it stays the pre-landing signal for the common spelling; the
check covers the rest.

### 3. Flat-list folds: the primitive draws the rows (rung 1 for trees)

`useRowFold` already works on a plain, non-windowed list (`PlainRows` in
`data-view/plugins/list/web/components/list-view.tsx`) and keeps closing rows
on screen itself, so no core row builder changes.

- **row-fold**: `fold.disclosure(key)` returns the trigger props
  (`aria-expanded` read from `openKeys`); a `RowFoldColumn` component owns
  container, row wrappers and `fold.items` for plain columns (replaces
  `PlainRows`). Loud asserts where it is silent today: a fold detected with no
  container or no rows carrying `rowProps`.
- **tree**: `TreeProvider` draws `model.flat` itself through `RowFoldColumn`
  (`line` arm) — the same move as the arrow keys in 99e0a15bc7, so no renderer
  can skip the fold. The nested table keeps its own renderer
  (`renderer="external"`, `DataTable openKeys`), and `useTreeRow` asserts its
  row sits in a fold container. `TreeDisclosureToggle` gains `aria-expanded`.
- No `FoldMotion` in flat lists: row-fold moves rows by transform/clip, which
  respects the relayout warning in `tree/CLAUDE.md`.

### What stays open

A toggle on a plain `useState` with no `aria-expanded` anywhere
(`config-detail.tsx` "View diff") is ordinary conditional rendering; no rung
reaches it. It is fixed by hand here and the limit is documented.

## Tasks (supervisor mode)

This task becomes the supervisor; each row is a worker task. A and B are
independent tracks and run in parallel.

| Id | Task | After |
|---|---|---|
| A1 | collapsible API groundwork: fold token, drop `contentId`, `parts`, `SectionHeaderRow trigger`; migrate the 3 `contentId` readers and `Part.Card` | — |
| A2 | Fold check + sink + `reports/unanimated-disclosure` collector; fix what it reports on day one (agent-thread body, deck card loading branch) | A1 |
| A3 | Rule `no-adhoc-disclosure-trigger` + self-exemptions + iceberg + phone fan; `debt` entries (naming A4/B tasks) for unmigrated sites | A1 |
| A4 | Migrate block sites to the trigger bag: the 15 that fold already (step-list, context-card, op-status, contact-reach, ranked-panel, thread-reader ×2, code-block, review-file-row, health-row ×2, places fold-line + fact-row), Mail sidebar via `parts`; fix pasted-text block, flashcards card-face, config "View diff" | A2, A3 |
| A5 | Narrow `no-unanimated-disclosure`; docs (`collapsible/CLAUDE.md`, `css/row`, mail, view-core) | A4 |
| B1 | row-fold: `disclosure()`, asserts, `RowFoldColumn`; move `PlainRows` onto it | — |
| B2 | tree: `aria-expanded` on the toggle, `TreeProvider` `line` arm; migrate Jukebox tag tree and tag picker; nested table → `external`; `useTreeRow` assert | B1 |
| B3 | Flashcards section picker (keep the walk, on `RowFoldColumn`) and auto-merge review grid | B1 |
| B4 | Page editor block children: short spike first (drag, selection bands, container frames), then the migration | B1 |

Each task removes the `debt` entries for the sites it migrates. Whichever of
A3 / B2 lands second adds the tree's self-exemption.

Decisions taken (say if you want another):

- Popups: `aria-haspopup` / `role="combobox"` on the element is enough; no
  forced move to overlay primitives.
- Fold check in dev: report + `console.error`, no throw.
- No `useExpandAll().fold(id)` helper; inline-mapped rows become row
  components.
- Page editor container frames snap at the end of the fold in B4; a row-fold
  span extension that shrinks them in step goes to Parking unless the spike
  shows the snap is ugly.
- Not in scope: inline menus mounted with no motion (Isle weather/stations),
  Jukebox "N more artists", the four borderline toggles (Config raw view,
  Broadcasts add form, Sonata Chords chip, AskUserQuestion comment) — Parking.

## Critical files

- `plugins/primitives/plugins/collapsible/web/internal/{use-collapsible.ts,collapsible.tsx}`, `lint/`, `exempt/`, `CLAUDE.md`
- `plugins/primitives/plugins/css/plugins/row/web/internal/section-header-row.tsx`, `css/plugins/surface-parts/web/internal/parts.tsx`
- `plugins/reports/plugins/popover-anchor-lost/` (collector template)
- `plugins/primitives/plugins/virtual-rows/plugins/row-fold/web/internal/use-row-fold.ts`, `e2e/row-fold.ts`
- `plugins/primitives/plugins/tree/web/internal/{use-tree-row.tsx,tree-disclosure-toggle.tsx}` and the `TreeProvider`
- `plugins/primitives/plugins/data-view/plugins/list/web/components/list-view.tsx` (`PlainRows`), `data-view/plugins/view-core/web/components/view-list.tsx` (`tucked`)
- Surfaces: `tag-tree/plugins/picker/web/components/tag-picker-panel.tsx`, `apps/jukebox/.../tag-tree.tsx`, `apps/flashcards/plugins/selector/web/components/section-picker.tsx`, `config_v2/plugins/auto-merge/web/components/auto-merge-review.tsx`, `page/plugins/editor/web/components/{block-editor,block-rail}.tsx`, `conversations/plugins/agent-thread/web/components/agent-thread-view.tsx`, `apps/mail/plugins/threads/web/components/mail-sidebar.tsx`

## Verification

- **Rule**: rule-tester cases (valid: bag spreads, `aria-haspopup`, combobox,
  Tailwind `aria-expanded:` classes, type members; invalid: raw attribute on a
  host or a component, object key, `setAttribute`, `<details>`).
- **Fold check** (jsdom, `collapsible/web/__tests__/fold-check.test.tsx`): the
  deck-card shape (trigger in a child, gate in the parent) reports
  `mounted-open`; a hand-built region reports `no-fold`; starts-open, warm,
  reopen mid-fold, controlled flips, parts, static render report nothing.
- **row-fold / tree** unit tests: `disclosure()` reflects `openKeys`; missing
  container or `rowProps` throws on a fold; closed rows stay drawn and `inert`
  until the clock ends; `useTreeRow` throws outside a fold container.
- **On each migrated surface, on the worktree build**: frame-by-frame heights
  with `collapsible/e2e/fold-motion.ts` (block) or `row-fold/e2e/row-fold.ts`
  extended with `--trigger` (flat list); the tag picker's `e2e/keyboard.ts`
  as a regression check.
- **End state**: `./equin exempt list` shows no `debt` entry for either rule;
  no `unanimated-disclosure` report after clicking through the surfaces in the
  table above.
