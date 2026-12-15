# Arrow keys in every list of focusable items: one focus-group primitive

Task: task-1797319541-6ubdok. Asked by the user (Prototypes gallery → tag picker:
"when I have focus and press keys, nothing happens").

## Context

A list of focusable items ignores the arrow keys almost everywhere. Arrow-key
code exists twice, each private to one renderer:

- **Trees**: `useTreeKeyboard` (`primitives/tree/web/internal/use-tree-keyboard.ts`)
  is an optional hook. Only the DataView nested table wires it
  (`data-view/plugins/table/web/components/nested-table-view.tsx:544`), through
  `containerRef` / `onKeyDown` plumbing on DataTable's grid
  (`data-table/web/internal/data-table.tsx:682`, `:1030`). The tag picker and the
  Jukebox library draw `useTreeModel` + `TreeProvider` + `TreeRowChrome` with no
  keys. Rows are focusable only when `onOpen` or `selection` is passed
  (`tree-row-gestures.ts:87`), and an arrow move also selects, which is wrong for a
  picker.
- **DataView icons view**: a private root `onKeyDown`, `nextTile` and a
  `useState` tab stop (`icons-view.tsx:155-201`, `:288`, `:602`). List, gallery,
  masonry and the flat table each hand-roll `role` / `tabIndex` / Enter / Space
  and have no arrows.

Cause: keys are an opt-in a renderer adds beside the thing that makes its rows
focusable. Fix (rung 1): the props that make an item focusable are the same
props that carry the keys, so a focusable item without arrow keys has no
spelling.

## End state

### 1. Primitive: `primitives/plugins/dom/plugins/focus-group`

Under the `dom` umbrella (beside `scroll-reveal`, which owns `focusElement`).

```ts
// core (pure, bun tests beside it)
type FocusKey = string;
type Rect = { x: number; y: number; w: number; h: number };
type Movement =
  | { kind: "list"; axis: "vertical" | "horizontal" | "both" }
  | { kind: "grid"; rect?: (key: FocusKey) => Rect | undefined }; // absent: measured from mounted stops
stepInOrder(order, at, key, axis): FocusKey | null;
nearestInDirection(rects, from, dir): FocusKey | null;            // icons' nextTile, generalized
type KeyResult = { kind: "focus"; key } | { kind: "handled" } | { kind: "pass" };

// web
FocusGroup({ movement?, preferred?, children });
useFocusStop(key, { activate?: Activation; open?: () => void }): FocusStopProps;
  // { ref, tabIndex: 0 | -1, onKeyDown, onFocus, "data-focus-key" }
useFocusSequence({ keys, movement?, onKey? });   // model order: unmounted stops are reachable
useFocusReveal({ has(key), reveal(key) });       // a window says how to mount a stop
useFocusField(): { onKeyDown };                  // ↓ from a text field enters; ↑ from the first stop returns
useFocusedKey(): { get() };                      // read without re-render (window pins the focused row)
```

Rules:

- **Hosting is per stop, never a container handler.** Several renderers have no
  container element (the picker and Jukebox map rows in a fragment; the nested
  table's DOM is DataTable's). Each stop gets one stable `onKeyDown` from
  context; keys from a control inside the stop (`e.target !== e.currentTarget`:
  a rename input, an action button) are left alone.
- **One tab stop per group, no list re-render.** The group holds a
  `LatestStore<{ tabStop }>` (`primitives/latest-ref`); a stop reads
  `tabStop === key` through a selector, so a focus move re-renders two stops.
  With nothing focused the tab stop is `preferred` (the selected row) when it
  is in the walk, else the first stop.
- **Groups nest by joining.** A `FocusGroup` inside another becomes a segment
  of it. One rule covers a tree alone, a tree inside the picker (No tag / tree
  / New tag), and a nested table inside the DataView host.
- **Key order**: the segment's `onKey` (tree ←/→, Shift+arrows, ⌘A) → the walk
  (↑/↓, ←/→ by axis, Home/End; a `grid` segment uses `nearestInDirection`) →
  Enter/Space run `activate`, Enter runs `open`. `preventDefault` only on a
  handled key. Escape is never handled, so a popover's Escape still closes it.
- **A stop that is not mounted**: the group holds it as `wanted`, asks the
  reveal hooks (`has` → `reveal`), and the stop's ref callback focuses it when
  it mounts (`focusElement(el, { reveal: true })`). No effect, no polling.
  `VirtualRows` registers the reveal (`scrollToIndex`) and pins the focused key
  in its range, so scrolling never unmounts the focused row.
- `useFocusStop` outside any group is a group of one (tab stop + Enter/Space),
  so an exported card used alone keeps working.
- End is the last *loaded* stop (a paged tail's "Load more" line is a stop).

### 2. Tree

- `<TreeProvider model={model}>` renders the `FocusGroup` and a sequence over
  the model's painted lines. `treeKeyMove` keeps ←/→, expand and Enter on
  "Load more"; its ↑/↓/Home/End branch moves to the walk.
- `useTreeRow` returns `stop: FocusStopProps`; `treeRowGestures` and
  `TreeRowChrome` require it for an interactive row and lose their own
  `tabIndex` / `onKeyDown`. **Every tree row is a stop.**
- New **required** `TreeModelArgs.selectionFollowsFocus: boolean`:
  - `true`: an arrow also runs `onSelect` (and the row selection's `click`),
    Enter opens. Today's nested-table behaviour, with Shift+arrows, ⌘A, Escape.
  - `false`: an arrow only focuses; Enter/Space run the row's `select` (keeps
    `expandOnActivate` and link gestures); `onOpen` is double-click and F2.
- The nested table derives it: `!!onRowOpen || !!rowSelection` (file explorer
  selects; a navigation tree only focuses, so an arrow never opens a pane).
- Deleted: `use-tree-keyboard.ts` and its export, DataTable's
  `tree.containerRef` / `onKeyDown`, the `onOpen && "focus-ring"` gates.

### 3. Tag picker (and Jukebox)

- One outer group: search field (`useFocusField`), No tag, the tree (focus
  only), search-result rows, "Create a / b", New tag.
- **Behaviour change**: Enter on a row picks it (today Enter renames). Rename
  is double-click, F2 and the ⋯ menu. After a rename commits or reverts, focus
  returns to the row (today it falls to `body`).
- Jukebox: `selectionFollowsFocus: false`; Enter opens the tag or artist.

### 4. DataView host

- `DataViewBodyInner` (`data-view/web/components/data-view-body.tsx`) wraps
  band and body in one `FocusGroup preferred={selectedRowId}`; the toolbar
  search uses `useFocusField` (search suggestions still take ↓ while open).
- Views get an item's element half from ONE hook, `useDataViewRowStop(key, row)`
  → stop props + `activationProps` + `role` + `data-row-key`. The hand-rolled
  role / tabIndex / Enter / Space in `data-card.tsx`, `panel-card.tsx`,
  `masonry-tile.tsx` and `data-table.tsx:1417-1438` is deleted. A lint in the
  view plugins bans `activationProps` / `runActivation` outside the hook
  (`Compensates for:` a view still drawing its own element).
- Each section body registers a sequence over its drawn entries (the existing
  `stepOrder` rules: collapsed sections skipped, open fold members in place).
  Group headers stay ordinary Tab stops; collapsing the section of the focused
  row moves focus to its header.
- List's j/k (`use-step-keys.ts`) is unchanged: it moves the selection, which
  feeds `preferred`.

### 5. Grids

- Icons: `movement: grid`, measured; `TILE_SELECTOR`, `nextTile`, `focusedKey`
  and the root `onKeyDown` deleted.
- Gallery: `grid`, with `VirtualRows` reveal for unmounted lanes.
- Masonry: `grid` with `rect` from its layout numbers and a reveal on its own
  window, so DOM order (by top) and mounting stop mattering; the stop is the
  inner focusable, keyed explicitly.

## Tasks

| # | Task | Depends on |
|---|---|---|
| 1 | Primitive: core + web, `VirtualRows` reveal and focused-row pin, tests | none |
| 2 | Tree: `TreeProvider model`, `stop`, required arg, delete `useTreeKeyboard` and DataTable plumbing, migrate nested table and Jukebox | 1 |
| 3 | Tag picker: outer group, extra rows, search field, Enter picks, F2 renames | 2 |
| 4 | DataView host: host group, `useDataViewRowStop`, list, flat table, toolbar search, section sequences, lint | 1, after 2 |
| 5 | Grids: gallery, icons, masonry geometry; delete `nextTile` | 4 |

Each task is planned and implemented by a sub-agent under a supervisor (this
conversation), reviewed by an independent pass, and pushed on its own once the
user approves.

## Out of scope (parked)

Other hand-rolled focusable rows with no arrows: `ui/tab-bar` tab variants,
the browser app's tab strip, `Row`-based nav lists (app-shell sidebar, outline
rail, commit list). They can adopt `useFocusStop` later; `panel-action-row` is
deliberately Tab-only (a relocated slider needs the arrows).

## Verification

- Unit: `focus-group/core` (`stepInOrder`, `nearestInDirection`); jsdom: tab
  stop roves, inner input keeps its keys, wanted stop focuses on mount, nested
  groups join, field ↓/↑.
- Existing: `tree/core/internal/flatten.test.ts`,
  `data-view/plugins/table/web/__tests__/nested-lazy-open.test.tsx`,
  `icons-view.test.tsx`, `paged-phase.test.tsx`, `tag-picker-panel.test.tsx`
  (updated for Enter).
- New e2e `tag-tree/plugins/picker/e2e/keyboard.ts`: open the Prototypes tag
  picker, ↓ from search, walk rows, → / ← fold, Enter picks, Escape closes.
- New e2e in `data-view/e2e`: arrows, Home/End in a list, a gallery and a
  masonry over the windowing threshold; focus survives scrolling.
- By hand on the build: file explorer (Shift+arrows, ⌘A unchanged), Pages
  sidebar, Jukebox, Places sidebar picker, Image Studio masonry.
- Perf: a focus move in a 5,000-row list re-renders two rows (React profiler).

## 2026-12-15 — Part 1 landed: deviations from the API above

Part 1 (task-1797340643-re5pfx) built `primitives/plugins/dom/plugins/focus-group`
and the `VirtualRows` registration. The plugin's `CLAUDE.md` is the reference;
what differs from the sketch above, and what parts 2–5 must know:

- **Core is index-based, and failure is a type.**
  `stepInOrder(length, at, key, axis): Step`, where `Step` is
  `{ kind: "to"; index } | { kind: "edge"; direction } | { kind: "pass" }`
  (an arrow past an end is an `edge`, swallowed so the page does not scroll;
  ↑ at the top edge returns to a `useFocusField`). `nearestInDirection<K>(rects,
  from, direction)` is generic over the key and takes all four directions: the
  nearest stop that overlaps `from` across the direction (a masonry column),
  unless a whole line lies closer (a grid's short last row), else the nearest
  line and the closest centre on it.
- **`useFocusedKey` is `useTabStopKey(): { get() }`** — the tab stop (the
  stop focus is on or comes back to), which is what a window must keep
  mounted. `null` outside a group or when the tab stop is in a joined group.
- **`useFocusReveal({ has, reveal, keep, element })`** — `element()` (the
  window's sizer) places a sequence none of whose stops is mounted, so a
  windowed section scrolled away keeps its place in the walk; `keep(key)` is
  called when the tab stop lands on a row the window does not draw (a
  `preferred` far down) so it draws it. A window serves only the group it
  sits in (no lookup in ancestors: keys are per group) — a window must be
  INSIDE the `FocusGroup` whose stops it draws (part 2: the tree's group must
  wrap DataTable's windowed body).
- **`<OutsideFocusGroup>`** — for a copy of rows that are stops elsewhere (a
  drag overlay): two mounted stops with one key in one group throw.
- **A pending move to an unmounted stop is dropped** by the next focusin or
  pointerdown anywhere.
- **`useFocusSequence({ keys, movement?, onKey?, onFocusMove? })`** —
  `onFocusMove(key)` is new: called when the walk (not `onKey`, not a click)
  moved focus to one of its stops. Part 2's `selectionFollowsFocus: true` runs
  `onSelect` there. `onKey(e, at)` sees every key on its stops first,
  modified ones included; the walk only takes PLAIN arrows / Home / End, so
  Shift+↑/↓ and ⌘A must be answered in `onKey`.
- **`useFocusField(): { ref, onKeyDown }`** — the ref registers the field (↑
  needs an element to return to). ↓ enters at the walk's first stop.
- **Enter runs `open` if given, else `activate`; Space runs `activate`.**
- **Tab stop** = last focused stop while in the walk → else `preferred`
  (outermost group first) → else the walk's first stop. A new `preferred`
  value clears the remembered stop — only a change (not a group mounting
  with one) and never while that stop holds focus. Resolved in one microtask after stops or
  sequences change (only `tabIndex` depends on it).
- **Walk order** is page order of units (`compareDocumentPosition`): each
  sequence (model order inside), each nested group, each loose mounted stop.
- **Grid ←/→ go in walk order** (the icons view's behaviour); ↑/↓ use
  geometry, measured across all mounted stops of the group's measured grids
  (sections included), or `rect(key)` over that sequence alone; with no stop
  that way they leave the grid to the walk's next / previous stop. A masonry
  wanting geometric ←/→ can switch with a small change in `stepWalk`.
- **Contract for windows:** a `VirtualRows` / `useVirtualRows` item key must
  be its row's focus key (`useFocusStop(key)`), else neither reveal nor pin
  applies. `useVirtualRows` registers both, so DataTable's windowed body gets
  them too.
- **Loud failures:** a key moving to a stop that is in a sequence but neither
  mounted nor revealable throws; two mounted stops with one key in one group
  throw; `useFocusSequence` / `useFocusField` outside a `FocusGroup` throw.
- **Known costs for parts 2 and 4:** a key press builds the whole walk
  (O(keys), sub-millisecond at 10k); while nobody has focused the group, each
  batch of mounts (a window scrolling) re-resolves the first stop over the
  mounted stops and the sequences (not their keys). A key mismatch between a
  window's item key and its row's focus key fails silently (no reveal, no
  pin); part 4 may want VirtualRows to hand the row its focus key.

## 2026-12-15 — part 2 (trees) landed: what parts 3–5 must know

- **Escape now reaches `onKey`.** A segment's `onKey` sees Escape (a row
  selection clears on it); its answer is ignored and the key is never
  prevented, so an enclosing popover / dialog still closes.
- **`TreeProvider({ model, drawn? })`** is the tree's `FocusGroup` +
  `useFocusSequence` over `model.focus.keys` (node ids, "Load more" lines by
  `moreLineId`; `treeLineKey` / `treeFocusKeys` in tree core). `drawn`: the
  line keys the renderer draws, in its order, when that is not the model's
  (the grouped nested table: section after section, none of a collapsed
  one) — the walk, Shift+↑/↓ and ⌘A follow it; a key left out would throw.
- **Draggable rows**: pass dnd-kit's source to `treeRowGestures({ drag })`
  (or `TreeRowChrome`'s `dragAttributes` / `dragListeners`), never spread it
  beside: its `tabIndex: 0` made every row a Tab stop, and its keyboard
  `onKeyDown` runs only on keys the stop leaves alone.
- **`useTreeModel` takes `selectionFollowsFocus: boolean` (required)** and an
  optional `rowSelection` (the Shift+↑/↓, ⌘A, Escape keys moved from the
  deleted `useTreeKeyboard` into the tree's `onKey`). `treeKeyMove` now
  answers only ←/→; ↑/↓/Home/End are the walk's, Enter / Space the stop's.
  F2 opens (rows only).
- **A row's stop**: `RowControls.stop` (from `useTreeRow`; `activate` = the
  `selectHref` link or `select`, `open` only under `selectionFollowsFocus`).
  `treeRowGestures` requires it and returns it (ref included);
  `TreeRowChrome` requires `stop` unless the row is inert (all interaction
  props absent). `useJoinedRef(a, b)` (tree web) joins a renderer's own row
  ref with the stop's, keeping React 19 cleanups.
- **DataTable** has no tree keyboard any more (`DataTableTree.containerRef` /
  `onKeyDown` gone); the nested table spreads the stop through its row
  decoration.
- **Part 3 (tag picker)**: its tree runs `selectionFollowsFocus: false`, so
  Enter / Space on a tree row now PICK (rename moved to double-click, F2 and
  ⋯). The search results, the Create row, "No tag", "New tag" and the draft
  row are each `useFocusStop` but outside the tree's group — groups of one
  (each its own Tab stop, Enter activates) until part 3 joins them into one
  walk with the search field.
- **Part 4 (list)**: the list's `rowChrome: "tree"` rows (Pages' Favorites)
  call `useFocusStop(key, { activate })` with no group around them — groups
  of one until part 4 puts the list in its focus group.

## 2026-12-15 — part 4 landed (DataView host): deviations and notes for part 5

- **Each view is a group of its own** (`ListView`, a flat `DataTable` with
  activating rows) that joins the host's `FocusGroup` (band + body,
  `data-view-body.tsx`; one more around every section of a sections
  toolbar). The plan had the host group alone: a view mounted without the
  host (every list unit test, a bare `DataTable`) needs its own, and a
  window must register its reveal inside the group its stops are in.
- **`useDataViewRowStop(key, activation)`** returns `{ stop, ...activationProps }`
  or `null`; no `role` / `data-row-key` (the `Row` infers its element, the
  view stamps the key). `Row` gained `stop` (lands on its synthesized
  control; throws beside a caller's `tabIndex` / `onKeyDown` / `onFocus`).
- **The lint bans `activationProps` / `activationKeyDown` only** in view
  children (`data-view/no-view-activation-props`), not `runActivation`: j / k,
  map pins and a tree row's `onSelect` run an activation without drawing.
  Gallery, masonry and icons carry debt exemptions naming
  task-1797340688-hcbqmq — **part 5 removes them** (delete
  `plugins/{gallery,masonry}/exempt/index.ts` and the icons entry).
- **The flat table needed no data-view hook**: `DataTable` itself makes each
  activating row a `useFocusStop` and the hand-rolled `role` / `tabIndex` /
  Enter / Space are gone; its sequence is the rows in paint order. A table's
  section headers stay ordinary Tab stops.
- **Out of reach**: the primitive leaves a mounted stop under `inert` or
  without a box (`generatesBox`) out of the walk, so a collapsed section
  kept warm (`display: none`) or folding (`inert`) is skipped with no
  per-view code. `GroupedSections` focuses the header when the focused row's
  section collapses (the header's `focusRef`).
- **`OutsideFocusGroup`** wraps content drawn beside a sequence's rows that
  is not one of them (a list row's detail, a fold row's custom body):
  a sequence is one atomic unit of the walk.
- **`VirtualRows.focusKeys(item)`**: a list entry draws several stops (its
  row, open attached rows, open fold members); the reveal and the tab-stop
  pin find the entry by any of them.
- `useJoinedRef` moved from tree to focus-group (row and data-table use it).
- **For part 5**: gallery / icons / masonry are inside the host group already
  (their cards are plain tabbables there, not stops). Moving them means: a
  `useFocusSequence({ keys, movement: "grid", layout? })` per section (the
  list's `SectionStops` is the pattern), each card's element from
  `useDataViewRowStop`, icons' own ArrowUp/Down handler deleted, and their
  windows given `focusKeys` if an item draws more than one stop.

## 2026-12-15 — part 5 landed (grids): deviations and notes

- **Each grid view is a `FocusGroup` of its own** (gallery and icons
  `movement: { kind: "grid" }`, masonry default), joining the host's, like
  the list. Each section's activating items are one run through
  `useDataViewSectionStops(keys, movement?)` (data-view web; the list's
  private `SectionStops` now calls it too).
- **`rowStopElementProps(rowStop)`** (data-view web): the stop, the click's
  gestures and `role="button"` for a view drawing a plain element (a card, a
  tile), nothing for an item that does not activate. `DataCard` /
  `PanelCard` take a required `rowKey` (their focus key) and call
  `useDataViewRowStop` themselves; icons draw each tile through a
  `TileStop` component (the hook, joined with `useTileRef`'s ref).
- **Windowed gallery / icons**: each lane names its items
  (`VirtualRows.focusKeys`), so the reveal and the tab stop's pin find the
  lane. ↑/↓ are measured over mounted stops; from the last mounted lane ↓
  leaves to the walk's next stop (the next lane's first item, revealed) —
  overscan makes that rare in practice.
- **Masonry**: its band's run moves by the layout's numbers (`rect` from
  `tileSpan` / `top` / `height`); its own window (`useMasonryWindow`)
  registers the reveal (`has` / `reveal` / `keep` draw the tile, its stop
  focuses and scrolls it in) and draws `useTabStopKey()`'s tile outside the
  range, so focus survives scrolling.
- **Primitive changes**: over a `rect` grid ←/→ now go by
  `nearestInDirection` too (data order is not the page's) and stop at the
  grid's side; and `nearestInDirection` counts a stop as "that way" only
  once it starts past the origin's FAR edge (a tile beside a tall one was
  taken for the one below it). The measured grids keep ←/→ in walk order.
- **Icons' add tile** is a stop (`useDataViewRowStop("::add-tile", …)`) in
  no sequence, placed after the last tile: End reaches it. The
  `TILE_SELECTOR` / `nextTile` / `focusedKey` / root `onKeyDown` are gone.
- **Empty-state creators**: gallery and masonry hand-rolled the create
  buttons with `activationProps`; now one `EmptyStateCreators` (data-view
  web, sharing `CreatorsControl`'s busy flag). The three
  `no-view-activation-props` debt exemptions are deleted.
- **`Surface` keeps a ref's React 19 cleanup**: its ref wrapper dropped the
  cleanup a focus stop detaches through, so an unmounted `PanelCard` stayed
  registered (and a remount would have thrown "two mounted stops").
- Image Studio's tiles have no activation (no role, no stop) on main or
  here, so they take no keys; the masonry is pinned on its exhibit.
- Verified: `e2e/grid-arrow-keys.ts` (new; `gallery/many` exhibit, 240
  cards, and `masonry/thousands`), part 4's `e2e/arrow-keys.ts`, by hand on
  the Prototypes gallery and Home's icons.

## 2026-12-15 — a stop that is mounted but not drawn (task-1797347932-u52rfh)

- Already fixed on main by part 4's `outOfReach` (`inert` or no box via
  `generatesBox`). Checked on a build in Mail's collapsed rail (760 px): the
  tag picker's "New label" stop (`rail="none"` → `data-rail-off` →
  `display: none`) has no box; End and ↓ from the last label stay on it, Home
  and End go between the drawn labels. Pinned by the focus-group test "leaves
  a stop that is mounted but not drawn out of the walk".
- Still open (not cheap, filed as follow-ups): `visibility: hidden` still
  counts as a box, so such a stop stays in the walk; focus is not rescued
  when the focused stop unmounts or moves (a grouped DataTable section
  collapsing around its focused row, a tag-picker rename moving the row
  under a folded parent).

## 2026-12-15 — views get a sealed activation; the lint is gone (task-1797352647-3efo19)

- The hole: `DataViewRenderProps.rowActivation` handed views a raw
  `Activation`, so a view could still spread `activationProps(act)` on an
  element of its own — a focusable, clickable item outside the focus group.
  Only the lint `data-view/no-view-activation-props` (view plugins only, the
  import only) stood in the way.
- Now the host seals each row's activation (`stopActivation`, focus-group
  web) and views get a `StopActivation`: an empty frozen object whose
  `Activation` lives in a module-private WeakMap. The only ways to use it are
  `useActivationStop(key, { activate, open? })` → `{ stop, gestures }` (what
  `useDataViewRowStop` and DataTable's row now call), `useFocusStop`'s
  `activate`, and `runStopActivation` / `stopActivationHref` for paths that
  draw nothing (j / k, map pins, the hierarchy tree, the list's tree-chrome
  row). `activationProps(stopActivation)` is a type error.
- The seal lives in focus-group, not data-view, because `DataTable` (which
  data-view's table view hands rows to, and which makes its own row stops)
  sits below data-view: both read the one type without either exporting an
  unseal.
- The lint and its test are deleted. Residue, not a hole: a view can still
  build an activation of its own and spread `activationProps` on it — that
  is a view inventing a click, not drawing the row's.

## 2026-12-15 — focus is put back when the focused stop leaves (task-1797352860-c185yo)

- The hole: a stop holding focus that unmounts, goes inert, hidden or
  `visibility: hidden` dropped focus on `<body>`, and the arrow keys
  answered nothing until a click. The list had a private fix
  (`GroupedSections`' layout effect on `collapsed`); the grouped tables and
  the tag picker (a rename moving the row under a folded parent) had none.
- Now the primitive owns it (`group.ts`, "Losing the focused stop"). Two
  signals, no polling, checked in Chromium: a removed focused element blurs
  synchronously, but React detaches its ref first, so the stop's ref cleanup
  sees focus still on it; a hidden / inert / `visibility: hidden` one is
  blurred at the next rendering update with a `focusout` whose
  `relatedTarget` is null and `activeElement` is `<body>`, which the root
  watches on the document. The rescue runs a microtask later, only if focus
  is still on the page: the same key remounted (a moved row) → the
  segment's `lostTo(key)` (the tree answers the ancestors) → the
  `FocusFallback`s around the stop (a section header) → the walk's next
  stop, else the previous.
- `GroupedSections`' private effect is deleted: its body is a
  `FocusFallback` to its header. `DataTableGroup.focusHeader` does the same
  for the flat and nested grouped tables (`useSectionHeaderFocus`, data-view
  web, keeps one `RowFocus` per section key).
- Review fixes: a row moved by a keyed reorder (same element, blurred while
  detached) takes focus back; `<FocusFallback leaving>` (a section's
  `collapsed`) moves focus to the header in the collapsing commit, so the
  sections do not depend on the browser's blur of a hidden row (Firefox /
  WebKit not checked); one pair of `wanted` listeners per root; the rescue
  checks the walk through a set; nothing runs when the whole group unmounts.
- `outOfReach` also leaves `visibility: hidden` stops out of the walk
  (computed visibility).
- Verified on a build: `/agents/tasks` (grouped nested table) and
  `/debug/logs` (grouped flat table, and its List view) — a focused row's
  section collapsed by a click that does not move focus lands focus on the
  header (main: `<body>`); the Prototypes tag picker — "Slides" renamed to
  "App / Slides" with App folded lands focus on App, and → unfolds it.

## 2026-12-15 — two e2e failures on main, traced (task-1797352860-c185yo, second pass)

- **Tag picker `keyboard.ts`, "Home lands on the first row"**: a real bug,
  not a stale script. Since part 5 the gallery is a focus group, and groups
  join through React context — which crosses a portal. The Prototypes tag
  picker is a popover opened from a gallery card, so its group joined the
  gallery's walk: Home in the picker focused the first gallery card behind
  it. Fix: `focus-group/boundary` (`<FocusBoundary>`, a scope a group, stop
  or fallback inside never crosses), wrapped once by ui-kit's `OverlayPanel`
  around every overlay's content.
- **`data-view/e2e/arrow-keys.ts`, "flat table: End … scrolled into view"**:
  not a focus race. Probed 12 runs, sampling `activeElement` and its place:
  End focuses the last row and it is on screen (~150 ms) in every run; the
  view (Tasks, grouped by priority — server sections, each its own read)
  then has the "Should" section's tail on screen just above the last
  section, so that section loads its next page (100 rows) at ~600–750 ms,
  landing BETWEEN the first row on screen and the focused row: the focused
  row moved down 3900 px, off screen. The script probed at ~750 ms, hence
  the coin flip. `KeepAnchorAcross` did not act (its key changed only with
  placeholders) and, had it, anchored the first row on screen, above the
  insertion. Fix: it anchors on the keyboard-focused row (`:focus-visible`)
  while that is on screen, and
  data-view's anchor key also changes with a server section's paging state
  (its footer, and growing ending when its page lands) — not its row count,
  so a live insert at a section's head still shows.

## 2026-12-15 — every portal is a focus scope; the e2e verdict (task-1797359250-itkh7x)

- **The scope moved from `OverlayPanel` to the portal.** `OverlayPanel` scoped
  the popovers, but sheets (`SheetContent`: the metrics drill drawer),
  `ViewportOverlay` / `SurfaceOverlay` (windows), the bottom sheet, the
  cursor menu and every raw `createPortal` were not, so a list in one of
  them still joined the page's walk. Now `focus-group/boundary` owns the one
  `createPortal` (react-dom's, its content in a `FocusBoundary`), every
  base-ui `<X.Portal>` in ui-kit holds a `<FocusBoundary>` as its one child,
  and the `focus-scope/portal-is-a-focus-scope` lint refuses any other
  portal. `OverlayPanel` no longer wraps one: every portalled panel is
  scoped by its portal, and the one drawn inline (`FloatingAction`'s, a
  panel morphing out of an on-page button, not a separate surface) is
  page content and joins the page's walk like any inline content (no stops
  in it today). Pinned by focus-group's `portal-surfaces.test.tsx` (a
  list in a popover, menu, dialog, sheet and bottom sheet opened inside a
  page group: two tab stops, Home stays in the surface — all five fail
  without the change) and focus-group's portal tests.
- **`arrow-keys.ts` exited 0 on a failed check** because it never called
  `finish()`, and the harness's verdict lived there alone: the process ended
  when its loop drained, with the runtime's exit 0. Twenty-odd scripts had
  the same shape. The harness now finishes the newest open report on
  `beforeExit`, and whichever report ends the run counts every open one
  (`e2e-harness/e2e/report.test.ts`).
