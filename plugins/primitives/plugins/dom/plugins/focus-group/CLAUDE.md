# focus-group

The one owner of arrow-key movement between focusable items. The props that
make an item focusable are the props that carry its keys, so a focusable item
without arrow keys has no spelling. Plan:
[`research/2026-12-15-primitives-focus-group-arrow-keys.md`](../../../../../../research/2026-12-15-primitives-focus-group-arrow-keys.md).

```tsx
<FocusGroup preferred={selectedId}>        {/* draws no element */}
  <SearchBox {...useFocusField()} />        {/* ↓ enters, ↑ from the top returns */}
  {rows.map((r) => <Row key={r.id} row={r} />)}
</FocusGroup>

function Row({ row }) {
  const stop = useFocusStop(row.id, { activate: pick(row), open: () => openPane(row) });
  return <div role="option" {...stop}>{row.title}</div>;
}
```

- **Hosting is per stop, never a container handler.** Each stop's
  `onKeyDown` is stable; a key from a control inside the stop
  (`e.target !== e.currentTarget`: a rename input, an action button) is left
  alone, as is one already `defaultPrevented` or mid-IME composition.
- **Key order:** the segment's `onKey` (`useFocusSequence`) → the walk (plain
  arrows by the segment's movement, Home / End to the walk's ends) → Enter runs
  `open` (else `activate`), Space runs `activate`. `preventDefault` only on a
  key acted on — an arrow at an edge counts (↑ at the top returns to a
  `useFocusField`). **Escape is never handled**: the segment's `onKey` sees it (a
  row selection clears), its answer is ignored and it is never prevented. Arrows with a modifier never
  reach the walk (a segment takes Shift+↑/↓ in `onKey`).
- **One tab stop, no list re-render.** The tab stop is FocusGroup state
  published through a `LatestStore` (`latest-ref`); each stop selects
  "am I it?", so a focus move re-renders the two stops whose answer changed
  (pinned by the 50-stop test). It is: the stop focused last while it is still
  in the walk → else the first `preferred` held (outermost group first) → else
  the walk's first stop. A CHANGED `preferred` clears the remembered stop
  — not a group mounting with one (a nested tree joining), and never while
  the remembered stop holds DOM focus. It is re-resolved in one microtask after stops / sequences change (a window
  scrolling mounts many) — only `tabIndex` depends on it.
- **Groups join.** A `FocusGroup` inside another is a segment of it: one walk,
  one tab stop. Keys are per group (a tree id may equal a search row's id).
- **Every portal is a walk of its own.** Groups join through React context,
  which crosses a portal: a popover opened from a gallery card would join the
  gallery's walk (Home in the tag picker focused the card behind it), and so
  would a list in a sheet, a window or a menu. The scope lives at the portal
  (child plugin [`boundary`](plugins/boundary/CLAUDE.md)): its `createPortal`
  is the only one the repo calls, its content in a `<FocusBoundary>`, and
  every base-ui `<X.Portal>` (ui-kit's popover, menu, select, dialog, sheet,
  tooltip) holds one — the `focus-scope/portal-is-a-focus-scope` lint refuses
  any other portal. A group, stop or `FocusFallback` drawn through a portal
  sees nothing of a group outside it.
- **The walk** is the group's units sorted by page position
  (`compareDocumentPosition`): each `useFocusSequence` (its keys in MODEL
  order, mounted or not), each nested group, each loose mounted stop (in no
  sequence). A sequence is placed by its first mounted stop, else by the
  `element()` of a window that can mount its first key; with neither it is
  out of the walk.
- **Movement.** `list` steps along its axis without wrapping. `grid`: ↑/↓ to
  `nearestInDirection` — over the layout's `rect(key)` (that sequence only,
  mounted or not), else measured over every mounted stop of the group's
  measured grids (so across sections); with nothing that way it leaves the
  grid to the walk's next stop after it (or before it). ←/→ go in walk order
  in a measured grid (laid out row after row: the gallery, the icons), and
  by `nearestInDirection` over a `rect` grid, whose page is not its order (a
  masonry), stopping at its side. A stop is "that way" only once it starts
  past the origin's far edge: a tile beside a tall one is ←/→ of it, never
  below it.
- **A stop that is not mounted** is held as `wanted`; the window of ITS group
  that draws the key (`useFocusReveal`, never an ancestor's: keys are per
  group) reveals it, and the stop's own ref focuses it when it mounts — no
  effect, no polling. A focus or a press landing anywhere first drops
  `wanted`, so a row mounting later never steals focus. A key to a stop no
  window of its group draws throws: a sequence lists a key its renderer never
  draws, or the window sits outside the group.
- **`VirtualRows` / `useVirtualRows` register the reveal and pin the tab
  stop's row** (kept mounted while scrolled away, like `keepMounted`). A tab
  stop set on a row not drawn (a `preferred` far down, a deleted remembered
  row) calls the window's `keep`, which renews its range. Their item keys
  must be the rows' focus keys.
- `useFocusStop` outside any group is a group of one: tab stop + Enter/Space.
- Two mounted stops with one key in one group throw. A copy of a row that
  is a stop elsewhere (a drag overlay) renders under `<OutsideFocusGroup>`,
  and so does content drawn BESIDE a sequence's stops that is not one of
  them (a list row's open detail, a fold row's own body): a sequence is one
  atomic unit of the walk, so a stray stop inside it would be a unit of its
  own wedged between its rows.
- **A stop out of reach is out of the walk**: a mounted stop under `inert`
  (a row folding away, a closing section), with no box (`generatesBox`:
  a collapsed section kept mounted under `display: none`) or under
  `visibility: hidden` (computed) is skipped, and a sequence is placed by
  its first stop in reach. So a collapsed section's rows are never stepped
  to.
- **When the focused stop leaves, focus is put back** — it unmounts (seen
  in its ref's cleanup, which React runs before it removes the element, so
  focus is still on it), or goes out of reach while mounted (the browser
  blurs it to the page at its next frame: a `focusout` with no
  `relatedTarget`, watched by the root on the document). Its place in the
  walk is read then; once the change is in (a microtask) and only if focus
  really fell to the page (`document.activeElement` is `<body>`), focus
  goes, in order, to: the stop itself when it is back (the same key
  mounted again — its ref takes focus back through `wanted` — or the same
  element moved by a keyed reorder, which blurs it for a moment); the first stop in the walk the
  segment names with `useFocusSequence`'s `lostTo(key)` (the tree: the
  row's ancestors, so a row renamed under a folded parent lands on it); the
  nearest `<FocusFallback focus>` around the stop, then the next one out
  (a section's header — `GroupedSections`, and `DataTableGroup.focusHeader`
  in a grouped `DataTable`); else the stop after it in the walk, else the
  one before. Focus the user put elsewhere, or blurred to the page with the
  stop still drawn, is left alone; a group unmounting whole moves nothing.
  `<FocusFallback leaving>` says its stops are going now (the section
  collapsed): focus on one of them goes to the fallback in that commit,
  not waiting for the browser to blur a hidden row (Chromium does; not every
  engine does for `display: none` or `inert`).
- **Sealed activations: `stopActivation(activation)`.** A host handing its
  items their activation (DataView's `rowActivation`) seals it: a
  `StopActivation` is an object with nothing on it to read, so an item cannot
  spread `activationProps` on an element of its own. It is drawn only by
  `useActivationStop(key, { activate, open? })` → `{ stop, gestures }` (the
  stop's keys and the click's link gestures, from the one activation, on the
  same element), or run from a path that draws nothing (`runStopActivation`,
  `stopActivationHref`). `useFocusStop`'s `activate` takes it too.
- **`useJoinedRef(a, b)`** joins a renderer's own ref with a stop's,
  keeping each one's React 19 cleanup (`Row`'s `stop` prop, DataTable rows,
  the tree's rows).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Arrow-key movement between focusable items, owned once: <FocusGroup movement? preferred?> (no element of its own; a group inside another joins it as a segment — one walk, one tab stop) and useFocusStop(key, { activate?, open? }) → the props that make an element focusable AND carry its keys (roving tabIndex, arrows / Home / End along the walk, Enter / Space; keys from a control inside the stop left alone; Escape never handled; outside a group, a group of one). useFocusSequence({ keys, movement?, onKey?, onFocusMove? }) gives a segment's model order (unmounted stops reachable), useFocusReveal({ has, reveal, element }) lets a window mount a stop a key moves to (VirtualRows registers it and keeps the tab stop's row mounted), useFocusField() lets ↓ enter from a search field and ↑ return, useTabStopKey() reads the tab stop without re-rendering. When the focused stop leaves (unmounts, hidden, inert) and focus falls to the page, the group puts it back: where the segment says the stop now is (useFocusSequence lostTo — a tree row under a folded parent), else the nearest <FocusFallback focus> (a section header), else the neighbouring stop. stopActivation(activation) seals an activation a host hands its items, so they draw it only as a stop (useActivationStop: the stop and the click's link gestures together) or run it from a path that draws nothing (runStopActivation, stopActivationHref). A focus move re-renders two stops.
- Web:
  - Uses:
    - `primitives/dom/box-presence.generatesBox`
    - `primitives/dom/focus-group/boundary.FocusScope`
    - `primitives/dom/focus-group/boundary.useFocusScope`
    - `primitives/dom/scroll-reveal.focusElement`
    - `primitives/latest-ref.LatestStore`
    - `primitives/latest-ref.useLatestRef`
    - `primitives/latest-ref.useLatestSelector`
    - `primitives/latest-ref.useLatestStore`
    - `primitives/link-gesture.activationProps`
    - `primitives/link-gesture.gestureOf`
    - `primitives/link-gesture.LinkGestureProps`
  - Exports (types):
    - `ActivationStop`
    - `FocusGroupProps`
    - `FocusSequenceOptions`
    - `FocusStopOptions`
    - `FocusStopProps`
  - Exports (values):
    - `FocusFallback`
    - `FocusGroup`
    - `OutsideFocusGroup`
    - `runStopActivation`
    - `stopActivation`
    - `stopActivationHref`
    - `useActivationStop`
    - `useFocusField`
    - `useFocusReveal`
    - `useFocusSequence`
    - `useFocusStop`
    - `useJoinedRef`
    - `useTabStopKey`
- Cross-plugin:
  - Imported by:
    - `primitives/css/row`
    - `primitives/data-table`
    - `primitives/data-view`
    - `primitives/data-view/gallery`
    - `primitives/data-view/icons`
    - `primitives/data-view/list`
    - `primitives/data-view/map`
    - `primitives/data-view/masonry`
    - `primitives/data-view/table`
    - `primitives/tree`
    - `primitives/virtual-rows`
    - `tag-tree/picker`
- Core:
  - Exports (types):
    - `Axis`
    - `Direction`
    - `FocusKey`
    - `KeyResult`
    - `Movement`
    - `Rect`
    - `Step`
    - `StopActivation`
  - Exports (values):
    - `arrowDirection`
    - `axisTakes`
    - `nearestInDirection`
    - `stepInOrder`
- Test helpers:
  - Web: `@plugins/primitives/plugins/dom/plugins/focus-group/web/testing`
    - `FocusGroup` — A set of focusable items moved between with the arrow keys, with ONE tab stop (roving tabindex).
    - `useFocusSequence` — Declare the model order of some of the group's stops — a segment of its walk.
    - `useFocusStop` — Make an element a stop of the enclosing `FocusGroup`: the props carry its focusability AND its keys — one tab stop per group (`tabIndex` 0 on it alone), the arrows, Home / End, Enter / Space.
- Sub-plugins:
  - **`boundary`** [exempt] — Every portal is a focus scope: <FocusBoundary> makes its content a focus scope of its own, so a FocusGroup inside never joins one outside it (React context crosses portals: a popover opened from a…

<!-- AUTOGENERATED:END -->
