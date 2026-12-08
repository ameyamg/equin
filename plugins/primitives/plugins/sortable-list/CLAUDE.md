# sortable-list

The one way into `@dnd-kit` for a sortable list: `SortableList` owns the
context, sensors and optimistic order;
`SortableItem` owns the node, the activator (`handle` → `handleProps`, ref
included) and the transform.

The transform is `CSS.Translate`, never `CSS.Transform`. With no `DragOverlay`,
dnd-kit scales the dragged item to the rect it is over, so `CSS.Transform`
squashes an item onto a differently-sized neighbour's aspect ratio. It is the
snippet in dnd-kit's own docs and invisible with equal-size items, which is why
it kept coming back. Two lint rules (`lint/`) close it:
`sortable-list/no-scaling-transform` bans `CSS.Transform` everywhere, and
`sortable-list/no-raw-dnd-kit` bans importing `@dnd-kit/*` outside the drag
primitives (this one, rank-reorder, tree, the page editor) — extend this
primitive rather than wiring `useSortable` by hand.

## The sensors: one set, for a mouse and a finger

`useDragSensors({ keyboard? })` is the sensor set every dnd-kit context mounts
— `SortableList`, rank-reorder's two contexts and the page editor. Nobody else
writes an activation constraint (`sortable-list/no-raw-drag-sensor` refuses
importing dnd-kit's sensors anywhere else), so every drag answers each kind of
pointer the same way, with the timings from `primitives/dom/gestures`'
`DRAG_ACTIVATION`:

- **Mouse and pen** — dnd-kit's pointer sensor after 4px, so a click still
  clicks. It ignores touch pointers; a mouse acting as a finger (below) gets the finger's hold.
- **Finger** — dnd-kit's touch sensor after a 250ms hold (8px drift allowed).
  A finger that moves at once is scrolling, and the list scrolls; once the
  hold activates, the sensor cancels the touch's moves so the page stays put
  under the drag, and it tells the long-press menu to stand down
  (`claimPress`): a held drag never opens a context menu. The pick-up
  ticks and pops the item (gestures' `pickUpByTouch`). A press on
  an item that owns its hold (gestures' `holdOwnerProps` — a selectable row
  at rest) is no drag: the long-press is the item's.
- **A mouse acting as a finger** — while Touch mode forces touch in the window
  (input-mode's `isFingerPointer`, read at the press), the mouse is the
  finger above: the same pointer sensor takes the press with the finger's
  hold, the same claim and the same stand-down on a hold-owning item. One
  sensor, its constraint picked per press: dnd-kit keys a draggable's
  listeners by event name, so a second `onPointerDown` sensor would replace
  the first.
- **Keyboard** — with `keyboard`, on a handle (below).

Each activator fires only on a press that is the handle's own
(`gesture-origin`'s `isChromeGesture`): not one bubbled through React from a
portaled popover, not one in text entry.

## The activator: a handle, or a pointer-only whole item

dnd-kit hands a draggable two things: pointer/keyboard `listeners` and a11y
`attributes` (`role="button"`, `tabIndex=0`, `aria-roledescription="sortable"`).
Where they go is the primitive's call, not the caller's:

- **`handle`** — the handle wears both (`handleProps`, its activator `ref`
  included). It is the only keyboard activator: `SortableList keyboard` picks
  it up with Space/Enter, moves with the arrows, drops with Space/Enter.
- **No handle (the whole item)** — the wrapper takes the pointer listeners
  ONLY. It is never a focusable `role="button"`: an item holding its own
  control (a sidebar row's `<button>`, a tab chip) would otherwise be a button
  nested in a button, two tab stops per row. A whole item is therefore
  pointer-only: a `SortableItem` without `handle` under a `keyboard` list
  throws, and the deferred list's props have no `keyboard`. Same rule as
  rank-reorder's `useRankSortableItem`.

## `DeferredSortableList` — draggable only in a mode

For a list that is sortable only in a mode (reorder's edit mode) and plain the
rest of the time. `SortableList` wraps its items in a `DndContext` and every
`SortableItem` runs `useSortable` (~50 hooks) even while `disabled`; mounting the
context only while enabled would instead put a new ANCESTOR in front of the items
on the flip, and React remounts every subtree whose ancestor changes type.

So the drag host is a **sibling** of the items, not their parent:
`DeferredSortableList enabled={…}` provides a per-list binding store and, only
while `enabled`, mounts a plain `SortableList` whose children are one invisible
registrar per id. Each `DeferredSortableItem` publishes its wrapper `div` by id;
the registrar runs `useSortable` against that node and publishes the drag props
(pointer listeners, `CSS.Translate` transform, `isDragging`) back for
the item to wear. Disabled, nothing is mounted and the item is a plain box;
flipping never remounts an item. A `DeferredSortableItem` outside a deferred
list throws — no host could ever bind it.

**Two halves, two plugins.** The items' half — `ItemBindingProvider` (the
binding store) and `DeferredSortableItem` — lives in the child plugin
[`deferred-item`](plugins/deferred-item/), which imports no `@dnd-kit`. This
plugin keeps the drag half: `DeferredSortableHost` (the registrars inside a
`SortableList`, bound against the enclosing provider) and `DeferredSortableList`,
which is just `ItemBindingProvider` + children + `enabled && <DeferredSortableHost>`.
A surface that draws the list at rest in every bundle but drags it only where an
editor ships (reorder's slot layouts) composes the halves itself: it imports
`deferred-item` alone, and the editor mounts `DeferredSortableHost` beside the
items. Importing this barrel for an item would pull dnd-kit into that bundle.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Generic sortable list primitive with smooth displacement animations. Wraps @dnd-kit/sortable into SortableList + SortableItem components, useDragSensors — the one drag-sensor set every dnd-kit context mounts (mouse and pen after 4px, a finger after a 250ms hold so a moving finger still scrolls, keyboard on request; each activating only on a press that is the handle's own — not one bubbled from a portaled popover, not one in text entry), plus DeferredSortableList / DeferredSortableHost for a list draggable only in a mode (no drag machinery mounted while disabled, items never remounted by the toggle; its items are deferred-item's DeferredSortableItem, which imports no dnd-kit).
- Web:
  - Uses:
    - `primitives/dom/gesture-origin.isChromeGesture`
    - `primitives/dom/gestures.claimPress`
    - `primitives/dom/gestures.isHoldOwned`
    - `primitives/dom/gestures.pickUpByTouch`
    - `primitives/dom/input-mode.isFingerPointer`
    - `primitives/dom/input-mode.isPhysicalTouch`
    - `primitives/dom/input-mode.useIsTouch`
    - `primitives/sortable-list/deferred-item.ItemBindingProvider`
    - `primitives/sortable-list/deferred-item.ItemBindingStore`
    - `primitives/sortable-list/deferred-item.useItemBindingStore`
  - Exports (types):
    - `DeferredSortableHostProps`
    - `DeferredSortableListProps`
    - `SortableItemProps`
    - `SortableItemState`
    - `SortableListProps`
    - `SortingStrategy`
  - Exports (values):
    - `arrayMove`
    - `DeferredSortableHost`
    - `DeferredSortableList`
    - `rectSortingStrategy`
    - `SortableItem`
    - `SortableList`
    - `useDragSensors`
- Cross-plugin:
  - Imported by:
    - `apps-core/tab-bar`
    - `apps/desktop/shelf`
    - `apps/sonata/rich/rhythm-controls`
    - `config_v2/fields`
    - `fields/list/config`
    - `fields/media/config`
    - `layouts/miller`
    - `page/editor`
    - `primitives/data-view`
    - `primitives/data-view/view-core`
    - `primitives/rank-reorder`
    - `reorder/editor`
    - `tasks/task-draft-form`
- Exemptions:
  - Exempts itself from:
    - `sortable-list/no-raw-dnd-kit` — `web` (sanctioned)
    - `sortable-list/no-raw-drag-sensor` — `web/internal/drag-sensors.ts` (sanctioned)
  - Exempted by:
    - `page/editor` (0 debt)
    - `primitives/rank-reorder` (0 debt)
    - `primitives/sortable-list` (0 debt)
    - `primitives/tree` (0 debt)
- Sub-plugins:
  - **`deferred-item`** — The drag-free half of a deferred sortable list: ItemBindingProvider (a per-list binding store) and DeferredSortableItem (a box that wears whatever drag props a sibling host publishes for its id, and…

<!-- AUTOGENERATED:END -->
