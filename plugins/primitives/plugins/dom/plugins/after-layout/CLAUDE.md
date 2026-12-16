# after-layout

Read layout where the browser already computed it.

## API

- `afterLayout(read, about?)` → cancel — run `read` once the current frame is
  styled and laid out, before it paints. `read` may set React state and may
  return a **write** (a DOM mutation built from what it read). Every read
  queued in the frame runs in one batch: reads first, then the returned writes,
  all inside one `flushSync`, so their React updates commit before paint.
  `about` is a getter for the element(s) the read measures, asked only if the
  phase loops: the loop error names them (see *How*). Pass it whenever the
  read has an element.
- `runAsAfterLayout(fn, delivered)` — run a `ResizeObserver` callback as part
  of the phase: reads queued by what it commits run at its end, same frame.
  `delivered` is the callback's entry targets: their shallowest depth bounds
  what the rendering step can still deliver.
- `commitInPhase(update)` — commit React updates (`flushSync`) as part of the
  phase: the one way an observer callback (or a read the phase drains) commits
  before paint. Whatever that commit resizes at or above the delivery is
  answered in the same phase (see *Commits inside a delivery*).
- `observeInPhase(observer, el, onHeldBack?)` → release — start an observation
  where the browser can deliver it, and keep it in the set the phase settles
  (release it instead of `unobserve`). Outside a phase it observes now and arms
  the root trigger, so the first notification shares the root's broadcast
  (whose shallowest depth is the root's: its callback may commit layout at any
  depth). Inside a phase, a target deeper than the delivery observes now; one
  at or above it — which the browser would hold back with a "loop completed"
  error — observes at the next frame's animation-frame callbacks, before that
  frame gathers its observations. `onHeldBack` is the observer's response to a
  resize, run in the phase when one of its commits resizes `el` where the
  browser can no longer deliver it.
- `watchMutations(target, init, onChange)` → stop — the one MutationObserver
  of app code (lint `mutation-observer-safety/no-raw-mutation-observer`). A
  delivery only holds its records; `onChange(changes)` runs once per frame in
  this phase with every record since, or `"overflow"` past 2,000 held (a
  hidden tab renders no frame: re-read the subtree). It may return a write. A
  raw observer's callback runs after every mutating script, so a subtree
  watch that walks or reads style paid it many times a frame with style
  dirty: the divider's orphan rule (800 `getComputedStyle` for a
  100-mutation burst, report-1796472203-9ljo1f) and the icon rail's sort.
- `afterPaint(read)` → cancel — run `read` in a task queued now (from an
  animation-frame callback), after the frame's rendering step: its layout,
  this phase's reads AND writes, its paint. For a watcher judging what the
  user saw: a read in this phase runs before the phase's writes (a scroll
  owner's correction), so it sees a state never painted
  (task-1797374169-4kx109).
- Under jsdom (its user agent says so) reads run at once, where they are
  queued: there is no layout to wait for, and nothing a read could force.

## Why

A layout or style read (`getBoundingClientRect`, `getComputedStyle`,
`offsetWidth`, `checkVisibility`…) on React's commit path — a layout effect, a
ref callback — forces the browser to recompute style and layout for the whole
dirty document right there; a write between two reads makes the next one pay
again. Right after a large style change (the desktop's full-screen switch), the
first reader paid hundreds of ms. After layout, the read costs nothing.

## How

The phase is a `ResizeObserver` delivery — the rendering step's one callback
point between layout and paint — armed by observing the root element afresh
(a new observation of a box with a size is delivered at the next rendering
step). Readers mounted by the phase's own commit, or by a commit inside
another observer's callback (element-size wraps its callbacks in
`runAsAfterLayout`), are drained in the same frame instead of arming a new
observation mid-delivery, which the browser would defer with a "loop
completed" error. A read that keeps re-queueing itself throws after 50 passes,
naming the reads still queued: each by its `about` elements (`data-source`,
the file:line that rendered it, else tag and class) AND the frame that
queued it ("`row-actions.tsx:480` queued by `useX (…)`") — a stack taken
only in a phase's last 3 passes, so a phase that settles pays nothing for it.
Both, because one element is measured by many readers (a slot's item box)
and a frame names a hook, not which instance.
A read that throws does not cost the rest of the batch its turn: every read
runs, then the failures are rethrown (one error, or an `AggregateError`).

## Commits inside a delivery

The browser delivers resizes in broadcasts of increasing depth: after a
broadcast, it delivers in the same step only elements DEEPER than that
broadcast's shallowest target. A commit made inside a deep callback (a column
fit, a first measure mounted by another measure's commit) can resize anything —
the chrome above the measured box, a fixed band, the box itself; the browser
would hold those resizes back a frame (painting the old size meanwhile) and
report "ResizeObserver loop completed with undelivered notifications".

So the phase settles them itself. `commitInPhase` records, before the phase's
first commit, the box of every observation at or above the delivery, read as
the browser compares it: the element's used width and height (computed style:
untransformed, wherever it sits) and its scrollbar gutters (offset − client
size). Never the rendered rect: under a scaled ancestor (a desktop window
opens from `scale(0.96)`) its size is float math on the box's position, so an
element a commit only moved "resized" by 1e-5 px — answered, and when the
answer moved something again, answered until the loop guard threw. When the phase ends, each one the
commits resized is stopped (nothing left for the browser to hold back),
restarted at the next frame, and answered now through its `onHeldBack` — which
may commit and resize more, settled the same way (at most 10 passes, then it
throws, naming first what drove it in its last 3 passes — each observation
whose `onHeldBack` committed, and each read those commits queued (its subject,
else where it was queued), with the passes it committed in — then the observations that kept resizing and their last boxes; an
element by its `data-source`, else tag and class `in` the nearest ancestor's
`data-source`. The resized boxes say what moved, the drivers whose answer
moved them (report-1796499500-17127d named only the two most-resized boxes;
the driver was among "+4 more"). A phase that settles records nothing
before a settle's last 3 passes, and builds no label). A phase that commits nothing reads nothing; the root's phase reaches
every connected depth and reads no box.

A commit can also **detach** an element that is still observed (a component
whose observer kept an element React replaced: virtual-rows' boxes above its
list when the DataView toolbar remounts). The browser reports it as 0×0 at a
detached node's depth, above any delivery, so it is held back whatever depth
it was observed at. The snapshot therefore notes every connected observation
(a deeper one without reading its box), and one the commit detached is
answered and restarted like a resize.

Not covered: a change of the content box alone (padding, with the used size
and gutters unchanged on a border-box element) — the browser still reports
that one, and the resize-loop tracer (`element-size/resize-loop-trace`) names
it.

## Caveats

- **Reads wait for a rendered frame.** In a hidden tab the rendering step does
  not run, so a read queued there runs when the page is shown again (the
  synchronous read it replaces would have measured a page nobody sees).
- **A library's own `ResizeObserver` commits with a raw `flushSync`.** Base
  UI positions every popup with floating-ui, whose `autoUpdate` observes the
  trigger and floating element itself and commits from a microtask of its
  callback (`computePosition(...).then(() => flushSync(...))`); the lint
  (`no-raw-resize-observer`) cannot see `node_modules`. The phase therefore
  watches every delivery on the page, not only its own: this module replaces
  the page's `ResizeObserver` when it evaluates (`installDeliveryWatch`, no
  install step to forget), so each callback — whoever created the observer —
  marks a delivery with its targets until the rendering step ends (the next
  task, or the next frame's first animation callback). Inside one, the root
  trigger is never armed (queued reads run as a phase of that delivery, in a
  microtask) and `observeInPhase` starts a target the delivery can no longer
  reach at the next frame. The watch also overrides `observe` / `unobserve` /
  `disconnect`, so a library's observations join the set the phase keeps:
  started inside a delivery (a popup mounted by a phase's commit), a shallow
  one starts at the next frame; resized by a `commitInPhase` above the
  delivery, it is stopped and restarted at the next frame,
  whose first notification brings the library its new size (it has no
  `onHeldBack` to answer in the phase). (2026-11-15: the demo's desktop e2e
  saw a loop error 1 run in 5 whose step delivered only the Pages sidebar's
  first measures, with a popup's `autoUpdate` observer on a desktop shelf
  entry among the next frame's notifications.) What a library's own commit RESIZES
  above its delivery is still the browser's to report (it never goes through
  `commitInPhase`); the resize-loop tracer names the observer and the element.

Who reads through it: `dom/element-size` (initial measure, target resolution)
and `dom/layout-host` (`useHostFlowAxis`).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Read layout where the browser already computed it: afterLayout(read) runs `read` once the current frame is styled and laid out, before it paints (a ResizeObserver delivery), batched with every other read of that frame — reads first, then the writes they return, then one React commit (flushSync) — so a layout or style read never forces a synchronous recalc on React's commit path, and a write never sits between two reads. runAsAfterLayout(fn, delivered) lets a ResizeObserver callback join the phase; commitInPhase(update) is its one way to commit before paint — whatever that commit resizes at or above the delivery (which the browser could only deliver a frame late, with a 'ResizeObserver loop' error) is answered in the same phase through the observer's onHeldBack, and its observation restarted at the next frame; observeInPhase(observer, el, onHeldBack?) starts and keeps an observation where the browser can deliver it — at once, or (a target the running delivery can no longer reach) at the next frame — and arms the root trigger with one started outside a phase, so its first callback shares the root's broadcast. A library's own observer (floating-ui's autoUpdate) is kept the same way: the page's ResizeObserver is replaced so its observe() joins the set. element-size and layout-host read through it. afterPaint(read) runs `read` in a task after the frame's rendering step (its after-layout writes and paint included): what a watcher judging what the user saw reads through (auto-scroll's pressed-element watch). watchMutations(target, init, onChange) is the one MutationObserver of app code: a delivery only holds its records, and onChange runs once per frame in the after-layout phase with every change since ("overflow" past 2,000 held records), so no subtree watch walks or reads style per delivery (lint no-raw-mutation-observer).
- Cross-plugin:
  - Imported by:
    - `hints`
    - `layouts/miller`
    - `primitives/adaptive-bar`
    - `primitives/css/control-panel`
    - `primitives/css/layout-harness`
    - `primitives/css/motion`
    - `primitives/css/ui-kit`
    - `primitives/data-view`
    - `primitives/data-view/list`
    - `primitives/data-view/masonry`
    - `primitives/dom/auto-scroll`
    - `primitives/dom/auto-scroll/resize-anchor`
    - `primitives/dom/element-size`
    - `primitives/dom/layout-host`
    - `primitives/dom/page-styles`
    - `primitives/outline/scroll-spy`
    - `primitives/virtual-rows`
    - `reorder/editor`
    - `reorder/node-types/divider`
    - `search/find-in-surface`
- Exemptions:
  - Exempts itself from:
    - `resize-observer-safety/no-raw-resize-observer` — `web/internal/after-layout.ts` (sanctioned)
    - `mutation-observer-safety/no-raw-mutation-observer` — `web/internal/watch-mutations.ts` (sanctioned)
- Web:
  - Exports (types):
    - `AfterLayoutRead`
    - `AfterLayoutSubject`
    - `MutationChanges`
  - Exports (values):
    - `afterLayout`
    - `afterPaint`
    - `commitInPhase`
    - `observeInPhase`
    - `runAsAfterLayout`
    - `watchMutations`

<!-- AUTOGENERATED:END -->
