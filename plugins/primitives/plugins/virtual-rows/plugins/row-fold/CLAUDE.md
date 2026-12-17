# row-fold

Disclosure motion for **flat** lists — where opening a node inserts sibling
rows rather than growing a nested box (that case is collapsible's
`FoldMotion`). Same look, same clock (`foldTiming`, read from `collapsible/core`, the one
fold timing: its duration from the distance the rows below travel, the opening
curve when the toggle only reveals).

## The renderer owns it; the owner only states its open set

`useRowFold({ items, getKey, openKeys })` is called by the flat renderers —
`VirtualRows`, `DataTable`, `GroupedSections`, `RowFoldColumn` — never by a
disclosure site. The list's owner
passes `openKeys`: the open disclosures its rows were flattened under, in its
own key space (the tree model's expanded ids, a table's open folds; a
`DataTable` adds its groups' open state itself). It is state the owner already
has, so there is no "this change was a toggle" call to forget.

`detectDisclosure` (core) decides: a change of `items` is a toggle only when
some open key flipped that is not itself a row appearing or vanishing (a row
inserted already open is live data) **and** the rows changed only as those
flips would change them — the surviving rows keep their order, each gap
between two of them only gains rows or only loses them, and, when every
toggled key is a line both lists draw, no more gaps change than lines toggled
(a toggled line's subtree is one run under it). A toggled key that is no line
(a fold line's, a group's) bounds nothing: a fold line puts each folded row
back in its sorted place.

**`openKeys` is the user's disclosure state, not what is drawn open.** A
search or filter that holds rows open draws them open without moving it —
the tree model's search forces its keepers open in the painted forest, never
in `openKeys`; the DataView live tree hands no expand map of its own under a
search for the same reason. The shape is the guard behind that, for an owner
whose open set still moves with a filter (a rows-scoped filter opening its
hits by default): a filter drops and adds rows all over the list, between
rows that stay, so it lands as it is and opens nothing to await. Scrolling a
window, a scope, live inserts, a page arriving land as they are too — and so
does a toggle landing in the same commit as such a change. A list passing no
`openKeys` never folds.

**A reveal may land after its toggle** — a lazy node opens onto a
"Loading…" placeholder its children replace one listing later; a live
DataView section opens empty and its rows arrive with its query. Neither
arrival flips anything, so each toggle leaves an `awaitedReveal`: the lines it
opened (waiting until a change of rows inserts nothing after them) and the
rows it revealed (stand-ins, waiting to be replaced). `detectContinuation`
folds a change that inserts rows straight after an awaited line or in a
stand-in's place — the placeholder folds out as the children fold in. Rows
inserted anywhere else are live data as ever.

## A flat-list disclosure folds here, and its trigger comes from the fold

A disclosure whose content is rows of the same flat list (closing a node
removes its rows; a tree, a picker's nested options, a section of a grid of
rows) folds through this primitive — never by filtering the rows out with
nothing drawing the fold, never with `FoldMotion` (a height tween relays out
every row below it each frame; tree CLAUDE.md, "Rows are flat").

- **A plain column** (unwindowed) is `RowFoldColumn` — `items`, `getKey`,
  `openKeys`, `gap`, `className`, and `children(item, { index, drawn,
  disclosure })`. It owns the host, each row's fold box (`rowProps`) and
  drawing `fold.items` (the rows folding away included): there is nothing to
  forget. The data-view list's plain sections, the trace spans lane, the
  Flashcards section picker and the config auto-merge review grid draw
  through it. An owner whose open set is re-derived by something that is no
  disclosure (the review's folds start open by comparing the shown columns)
  remounts the column on that change (`key`), so it lands as it is.
- **A renderer placing rows itself** (a window, a grid's subgrid rows, the
  page editor's block grid) calls `useRowFold` and spreads `hostProps` and
  `rowProps(key)` itself.
- **The trigger** is `disclosure(key)` (`useRowFold().disclosure`, handed to
  each `RowFoldColumn` row): `{ "aria-expanded" }` read from `openKeys` —
  spread it on the control that opens and closes `key`. So the trigger reads
  the open set the rows were drawn from; it cannot say "open" over rows drawn
  closed. A fold with no `openKeys` has no `disclosure` (tsc: the overload
  over a known `ReadonlySet` returns `RowFoldWithDisclosures`). A raw
  `aria-expanded` on a flat-list trigger is the bug this rules out.
- **A fold that is not drawn throws**, in the commit that reads it: rows
  were drawn (`rowProps` called) but no element carries the host's
  `hostProps` (a render drawing no row — a table's empty label in place of
  its grid — owes none), or the host draws children of which none of its own
  carries `rowProps`. A host drawing nothing (a window scrolled away) is
  fine; `aria-hidden` children (a window's probe and spacers) and what
  carries `chromeProps` (a table's column header — no row, the fold leaves it
  where it is) are not rows. Before, both landed as a jump, silently.

## Departures: a row leaving folds out too (`query`)

A row that LEAVES the list — a mail thread archived, a task deleted, here or
by live data — folds out like a hidden row instead of vanishing. Nothing
announces it: `detectDeparture` (core) reads it from the change, when rows
vanished, the survivors kept their order and every inserted row sits after
the last survivor (a paged window refilling its tail). A list emptied of
every row is not one (a source swap, a reload).

Only the owner can tell a row leaving from a filter narrowing the list, so it
passes `query` — what its rows are a window of, as one string (a DataView's
`rowsQueryOf(state)`: filter, sort, search, grouping, filter scope). While it
holds, departures fold; a change that comes with a new `query` lands as it
is. No `query`: departures land as they are. A disclosure flip in the same
commit takes the toggle path. DataView's list (windowed and plain sections)
and table layouts pass it; the gallery (a grid) does not fold.

A whole section leaving is the same change one level up: data-view's
`GroupedSections` runs `useRowFold` over its sections, header and body box
both carrying the section's `rowProps` (one run).

**A held row never draws what the owner lists now (`unlisted`).** A row
folding out is a snapshot; the owner may list it again (a move whose two
reads land a commit apart) or list part of what it draws nested (a parent's
attached rows, now beneath another row). `unlisted(item)` says what of it may
still be drawn — `null`: the row itself is listed (not a departure; one
already folding stops at once), else the item with what is listed taken out —
re-read on every render. One row in two places is two focus stops of one key
(report-1797369717-ocsq8d). data-view hands every fold its one listing
(`listedEntries(...).held`, core).

## Presence and motion

- **Hidden rows stay drawn** (`withFoldingRows`): put back after the surviving
  row they followed, `inert`, until the tween ends — then one commit drops
  them and cancels every held frame, so the rows below land in place.
- **A hidden row's box is frozen while it folds** (`FrozenRows`): held at the
  height it had at the commit (inline `height`, `overflow: clip`) until the
  fold ends. The plan moves the rows below by the height it read, so a
  leaver whose content keeps moving (an open Mail bundle's members folding
  away with it) must not shrink under them: they would overshoot, then jump
  back at the end.
- **Each run of revealed (hidden) rows is one growing (shrinking) box**: its
  rows stand still and are uncovered by a bottom `clip-path` inset, fading in;
  every row below moves by the runs above it (`transform: translateY`).
  Offsets and insets are linear in progress, so one easing keeps them in step
  (`fold-plan.ts`). The host carries `hostProps` (an id, not a ref — the
  hosts already hold refs of their own); rows are its elements carrying
  `data-row-fold` (`rowProps(key)`), in document order — direct children, or
  inside a box laying them out in the same column (a nested group's branch); rows whose path never crosses the
  viewport are not animated.
- **What follows the host slides too**: the next section of a grouped list,
  a fold line under the rows — no row of this host, so no transform reaches
  them. The host's own bottom margin carries them (`FoldPlan.follow`): offset
  up by every revealed run at the start, by every hidden run at the end, on
  the same tween, so the content below moves in layout with the rows instead
  of jumping when the hidden rows unmount (or the revealed ones mount).
- **The reader's view holds at the end of the scroller**: a fold that hides
  rows starts with `closes` (collapsible's `startFold`, which takes
  auto-scroll's `holdScrollRoom` on the host's scroller from the commit) and
  ends its run in its cleanup. Its `anchor` is the row the first hidden run
  hangs from (the nearest row before it that stays): a table group's pinned
  header stays under the pointer while its rows fold away under it. At the end of the list the room is held
  below, so the rows above stay put and the rows below move up into the
  leaver's place — the next row under the pointer — instead of the offset
  clamping and the whole list sliding down by the row.
- **Clock**: the commit pins the first frame in inline style; the tween starts
  on the next animation frame, re-measured there, with `startTime =
  performance.now()` — collapsible's `startFold`, the one clock `FoldMotion`
  starts on too; a no-op animation on the host is the fold's clock.
  `prefers-reduced-motion`: nothing folds. A new disclosure mid-fold ends the
  one in flight where it is (the hidden rows drop at once).
- **Windowed lists** draw `inFlight` (capped) rows past the window's end
  while a fold runs (`useVirtualRows`' `drawPastEnd`).
- **The scroller may move during the fold.** A scroll owner keeping what the
  reader pressed still writes the offset frame by frame as the rows slide,
  so rows off screen at the start come into view: a row is animated if its
  path comes within the fold's whole travel of the viewport (not only if it
  crosses it), and a row the renderer draws after the tween started (a
  window reaching new rows as the offset moves) gets the slide of its place
  — that of the row before it (`FoldPlan.after`) — on the tween's clock.
  Before, both stood at their final place below rows still offset by the
  slide: a blank band up to 289 px (window-open-above).

Probe: `e2e/row-fold.ts --path /agents/tasks --row <label>` (or `--group
<label> [--group-by <field>]` for a DataView group) toggles twice and reads
two clocks: the real one (what this machine painted — headless under load
paints ~5 frames a second, so expect one or two frames per 200 ms tween) and
the tween's own (every animation the click starts, paused and scrubbed — what
a 60 fps display paints). It passes on the tween clock. A flat list that is
no tree: `--trigger <label> [--nth <n>]` — an `aria-expanded` control inside
a fold host whose `aria-label` or text is the label (the spans lane's
`--trigger Collapse`). `--open <name>` first presses the button whose name
starts with it, for a list inside a card closed on load (`--path /flashcards
--open Interview --trigger Fold`).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Disclosure motion for flat lists: useRowFold — given the rows and the open keys they were flattened under, rows a disclosure reveals grow in, rows it hides fold out (kept drawn until gone) and the rows below slide; given a query (what the rows are a window of), rows that only leave the list fold out too; any other change (scroll, search, live inserts, paging) lands as is. Owned by the flat renderers (VirtualRows, DataTable). Core: the pure disclosure diff; the fold timing is collapsible's (foldTiming), one clock for every fold. RowFoldColumn draws a plain column that folds (host, row boxes, the rows folding away) and hands each row its disclosures' triggers (useRowFold().disclosure: aria-expanded read from openKeys — the only flat-list trigger); a fold read with no host or no marked rows throws.
- Web:
  - Uses:
    - `primitives/collapsible.startFold`
    - `primitives/css/motion.prefersReducedMotion`
    - `primitives/css/spacing.Stack`
  - Exports (types):
    - `RowFold`
    - `RowFoldChromeProps`
    - `RowFoldColumnProps`
    - `RowFoldColumnRow`
    - `RowFoldColumnRowBase`
    - `RowFoldColumnRowWithDisclosures`
    - `RowFoldHostProps`
    - `RowFoldProps`
    - `RowFoldTriggerProps`
    - `RowFoldWithDisclosures`
    - `UseRowFoldOptions`
  - Exports (values):
    - `RowFoldColumn`
    - `useRowFold`
- Cross-plugin:
  - Imported by:
    - `apps/flashcards/selector`
    - `config_v2/auto-merge`
    - `debug/trace/spans`
    - `page/editor`
    - `primitives/data-table`
    - `primitives/data-view`
    - `primitives/data-view/list`
    - `primitives/tree`
    - `primitives/virtual-rows`
- Exemptions:
  - Exempts itself from: `collapsible/no-adhoc-disclosure-trigger` — `web/internal/use-row-fold.ts` (sanctioned)
- Core:
  - Exports (types):
    - `AwaitedReveal`
    - `DisclosureRead`
    - `FoldingRow`
    - `IsStandIn`
    - `RowDisclosure`
  - Exports (values):
    - `awaitedReveal`
    - `detectContinuation`
    - `detectDeparture`
    - `detectDisclosure`
    - `NOTHING_AWAITED`
    - `withFoldingRows`

<!-- AUTOGENERATED:END -->
