# row-actions

## The ONLY row-action cluster in the app

Every hover-revealed trailing action cluster renders through `RowActions`. Hosts
own **placement only** — never a reveal. Placement is a closed set:

| Host shape | Call |
|---|---|
| Row / tree row (overlays trailing edge) | `<RowActions>` (pins `right`) |
| Card cover (gallery card: actions over the picture) | one `Pin to="top-right"` holding `<RowActions pin={null} chrome="float">` (the hover arm) then `<RowActions pin={null} alwaysVisible chrome="float">` (the at-rest arm) — the resting icons keep the right edge, hover adds the others to their left; each arm its own float chip, collapsed when nothing renders in it |
| Card cover primary (the row's one main verb, bottom-right) | one `Pin to="bottom-right"` holding `<RowActions pin={null} alwaysVisible>` (active) and `<RowActions pin={null}>` (on hover) inside `PrimaryActionLook` (`icon-button`) — no chrome: the look draws the action's plain `IconButton` as the round filled button |
| Table (reserved `auto` grid track) | `<RowActions pin={null}>`, persistent twin `pin={null} alwaysVisible` before it |
| Beside prose (a headerless transcript turn) | `<RowActions pin={null} float reserve={n}>` — the text wraps around it; the float is one text line tall (`h-lh`), so it centres on the first line and only that line wraps; `reserve` lets it mount on reach behind a same-box placeholder |

`alwaysVisible` is **per-cluster by design** — a cluster either fades or doesn't.
Which cluster a given action belongs to is the *action's* call, declared once as
`data-view`'s `ItemActionContribution.zone`; a view then paints at most one
cluster per zone. Don't reach for a per-action `alwaysVisible` here.

`chrome="float"` puts the cluster on its own small float-surface chip
(`SURFACE_LEVELS.float`) — for a cluster over a picture, where there is no row
tint for a scrim to dissolve into. A pinned float chip paints no scrim, and the
chip hides while it holds no control (`not-has-[button,a[href],input]`, not
`:empty`: the slot's layout-neutral wrappers stay when an action renders
nothing).

`pin`/`float` are a discriminated pair: a pinned cluster is out of flow, so
only an unpinned one can take part in a text flow. A cluster beside prose
floats rather than overlaying it — an overlay over text hides the words under
it whatever chrome it paints. The `--scrim` obligation on the host applies
**only when pinned**.

Enforced by `row-actions/no-raw-actions-slot` (this plugin's `lint/`): an
`actions`-shaped prop must *reach* `RowActions` — as its child or forwarded as
an `actions=` attribute. Deliberately a **dataflow** rule, not a class-shape
one: a shape rule describes today's reveal mechanism, so a duplicate using a
different one satisfies it in place (which is how the tree's `w-0` cluster
survived `no-uncoupled-hover-reveal` in `ee2dfe424`).

`hover-reveal` still owns *single* affordances (a tab's `×`, a block's controls)
and nested reveal scopes, where per-instance JS state beats a shared CSS group.
Boundary: **an action cluster on a row/card/table row is this plugin, not that.**

## On touch: the row's long-press opens its actions (Android)

Nothing hovers on touch (`useIsTouch()`, `primitives/dom/input-mode`), so a
hover-revealed cluster draws **nothing at rest** — no `⋯` on every row or
card. Its row's long-press opens it as the row's menu (a sheet on a phone),
the same `FoldedActions` popover a narrow desktop row folds into:

- **The long-press is a `contextmenu`** (gestures turns a held finger into
  one; a right-click too). One document listener (`long-press-menus.ts`)
  reads every `contextmenu` once it went through every handler — React's
  root listener runs before the document's — and opens the cluster of the innermost
  `rowActionsAnchor` row under it, unless a handler took it
  (`preventDefault`). So a row's own menu and selection mode
  (multi-select's `useTouchSelection`) always come first: in a list with
  selection the long-press selects, and the row's actions are the selection
  bar's (below). Text entry keeps the browser's long-press.
- **A draggable row or card** (manual order, Home's app cards): its hold
  picks it up at 250ms, before the 450ms long-press, and the menu opens then,
  the finger still down; moving on closes it and drags, letting go leaves it
  open (gestures, "A draggable item's hold opens its menu at the pick-up"),
  as an Android launcher's icon does.
- **A visually hidden trigger** ("Actions", `sr-only!`) holds the popover's
  anchor and is the keyboard's and a screen reader's way in. A cluster with no
  `rowActionsAnchor` row above it has no long-press to open by and keeps a
  visible `⋯`, so no action is ever unreachable.
- A popover whose actions all rendered nothing for this row says "No actions".
- An `alwaysVisible` cluster is untouched. A cluster that is ONE main verb (a
  card's primary Play) passes `onTouch="show"`: on touch its buttons are drawn
  at rest instead.

The menu lists its actions as **labelled rows**, one under the other — each
action's `row` form (`PanelRowsForm`, `action-presentation/action-form`; an
`IconButton` draws its icon and label). No tooltip names an icon under a
finger, and on a phone the popover is a full-width sheet. A narrow desktop
row folding to fit keeps the strip of icons, each named by its tooltip.

### `RowActionsRelay`: the selection bar draws the selected row's actions

`<RowActionsRelay target={el}>` around a row draws every touch cluster inside
it into `el` (a portal) instead of behind the long-press — Android's
contextual action bar. multi-select's `SelectionActionsRelay` wraps each
selectable row with its bar's slot while that row is the ONE selected on
touch; a host never places it by hand. Off touch the relay is ignored (hover
clusters stay in their rows).

### `RowActionsMenu`: entries only the menu carries

A `<RowActionsMenu>{(close) => …}</RowActionsMenu>` among the cluster's
children is drawn **only inside a fold** (the touch menu, a narrow row's
`⋯`), on a line of its own under the buttons (a portal into the fold's menu
line, so React events still bubble through the cluster), and handed `close`
to shut it once an entry has done its job; unfolded it draws nothing. Where
no fold holds it (a relayed cluster in the selection bar, an
`alwaysVisible` one) it draws a `⋯` of its own opening just its entries. It
holds text entries for what the row offers by a gesture touch lacks —
DataView's "Edit <field>" for the pencil that hovers beside each value — so a
host passes it only on touch (`useIsTouch()`): a narrow desktop row that
folds to fit must not grow a menu the hover cluster never had.

## This plugin owns no button — put plain `IconButton`s in the cluster

The cluster applies `ControlSizeProvider size="xs"` and a muted resting tone
(`text-muted-foreground`; ghost's own hover brings it to foreground) to its
children, so an action button is an ordinary `IconButton` and needs no wrapper —
never give one a size or colour class of its own. Without the tone a ghost
button inherits whatever text the cluster sits beside, so the same strip read
bright beside prose and dim in a card header. **Do not add a
`RowActionButton` alias back.** It reads as a harmless convenience, but it drags
`icon-button` (and through it `action-presentation`) into this barrel — and
`css/row` composes this plugin, so the alias is what pushes `Row`, a *layout*
primitive, above `IconButton` in the graph. Everything `IconButton` renders is
then forbidden from using `Row`.
`research/2026-08-17-global-row-usable-below-icon-button.md`.

## Reveal: row hover, or keyboard focus INSIDE the cluster

`has-[:focus-visible]`, never `group-focus-within/row-actions` — **the row's own
focus must not count.** Clicking a row focuses something inside it on every
surface (a `CollapsibleCard` toggle, `ContentScope`'s `tabIndex={-1}` div, an
inline file link, a tree chevron, `Row`'s primary button), so a row-scoped focus
reveal leaves the actions on screen after the pointer leaves.

- **`has-[…]`** asks about the cluster: `:has()` matches descendants only, and
  these classes ride the outermost node the primitive renders (the `Pin`, or the
  `Stack`/`Surface` when `pin={null}`), which holds exactly the action buttons.
- **`:focus-visible`** keeps it keyboard-only — Chromium doesn't mark a
  mouse-clicked button focus-visible, so clicking an action doesn't pin its own
  cluster either; Tab always does.

`opacity-0`/`pointer-events-none` leave a button in the tab sequence, so tabbing
into the cluster reveals it in the same tick. Design:
`research/2026-08-07-global-row-action-click-pinning.md`.

## A pinned hover cluster mounts when its row is reached

A list mounts N rows at once (a group unfolding, a page of results), and a hover
cluster is the bulk of what a row costs — a handful of `IconButton`s, each a
tooltip root, often a reorder area of its own — for buttons nobody can see yet.
So a **pinned, hover-revealed** cluster renders only a hidden sentinel until its
row is *reached*, then mounts its buttons and keeps them:

- **pointer** — `pointerover` / `pointermove` on the anchor (`move` covers a row
  that mounted under a resting pointer), or the anchor already `:hover`;
- **focus** — `focusin` anywhere in the anchor. Tab lands on the row's own
  control first, which mounts the cluster just after it in the sequence.

Two cases mount at once, exactly as before: a row with **no focus stop of its
own** (a plain container row — Tab could only ever land on the actions
themselves), and a cluster with **no `rowActionsAnchor` above it** (nothing would
arm it). A hover-revealed **float chip** (`chrome="float"`) waits too, pinned or not:
it sits over a picture, never in a track. An **`alwaysVisible`** cluster never
waits (it is on screen at rest).

### An in-flow cluster waits only when it declares its box (`reserve`)

An **in-flow** cluster (`pin={null}`) is part of its row's layout — a header's
trailing slot, a table's `auto` track, the `float` prose wraps around — so its
buttons appearing would move things. Its box is unknowable without rendering its
children (contributions may render nothing, a `⋯` folds some, a timestamp's text
varies), so the host **declares** it: `reserve={n}`, in xs controls
(`--control-height-xs` each). Then:

- until reached, a **placeholder** holds the box — the same `Stack`, the same
  classes (reveal, placement, `float-right h-lh` + gutter), the same inline
  style, no children;
- the mounted cluster gets the same box: `min-inline-size: n × control`, plus
  `min-block-size: 1 control` unless `float` (one text line tall), buttons
  `justify-end` within it.

So reveal is pixel-identical whenever the content fits the reserve. The reserve
is an **upper bound**, chosen by the host: a row drawing more grows its box
once, when revealed (the only reflow left — degraded, not broken), and a row
drawing less keeps the reserved gutter at rest. Omit `reserve` and the cluster
mounts at once, sized by its content, exactly as before (tables, lists today).

The placeholder is a **focus stop** (`tabIndex=0`, `aria-label="Actions"`) in
the cluster's place in the tab sequence, so even a row with no control of its
own (plain prose) defers: Tab landing on it mounts the cluster (the row's
`focusin`) and hands focus to its first button — its last on Shift+Tab — which
is `:focus-visible`, so the cluster reveals. In an `inert` row (a transcript
stand-in) it takes no focus, as the buttons would not.

A test reaching for a hover action does what a user does first —
`fireEvent.pointerOver(<something in the row>)` — before querying it.

## The reveal is opacity-only, never layout

The cluster is pinned, so it reserves no flow width and its geometry is identical
hovered or not. Load-bearing: a dropdown launched from inside the cluster
**anchors to it**, so a layout-changing reveal moves the anchor and slides the
open menu sideways when the row loses hover. **This is the one hover-revealed
row-action implementation** — don't hand-roll a second (the tree's old `w-0`
cluster was exactly that). Design:
`research/2026-08-06-global-row-action-anchor-stability.md`.

Two consequences for the host row:

- It must co-publish `--scrim` alongside **every** background tint it paints
  (`hover:bg-accent hover:[--scrim:var(--accent)]`, selected, drop-target …),
  like `css/row` does — that is the colour `Pin mask` paints behind the buttons
  so the label/badge they overlay dissolves. Missing it makes a hovered row read
  as a hole.
- The reveal classes ride the **outermost** node (the `Pin`, when pinned): the
  scrim is opaque, so fading only the buttons would hide the row's trailing
  content at rest and park a live click-target over the row. The
  click/pointerdown guards stay on the inner cluster instead, so a press on the
  scrim's fade margin still reaches the row.

An open popup inside the cluster holds it revealed, via `<PopupOpenScope>`
(`primitives/overlay/popup-open`) — a typed React signal, deliberately not a
`has-[[data-popup-open]]` CSS selector naming another library's attribute
contract (that spelling silently rotted once). Geometry is stable by
construction; *visibility* rests on this signal, and only the runtime asserts it:
`apps/pages/page-tree/e2e/row-actions-overflow.ts`.

## A pinned cluster folds rather than cover more than 40% of its row

A pinned cluster overlays its row, so on a narrow row (a fitted Miller column)
its buttons would sit over the row's own content — the label the user clicks,
double-clicks to rename, drags by. When its buttons side by side would take
more than `FOLD_SHARE` (0.4) of the row, the cluster **folds** into one `⋮`
trigger ("Actions") opening the same buttons in a popover — one instance of
each, moved, never drawn twice — and unfolds once the row has room again.

- Measured before paint (`useResizeObserver` `beforePaint`) on the cluster and
  its anchor row, by `offsetWidth` (transform-free). The unfolded width is
  remembered while folded (folded, the cluster is one trigger wide).
- Only a pinned, scrimmed cluster folds: an in-flow one owns its box; a float
  chip sits over a picture.
- The popover content stops `click` / `pointerdown` like the cluster (React
  events bubble through the portal to the row); an open popover holds the
  cluster revealed (`PopupOpenScope`).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Hover-revealed row-action cluster: a row of ordinary IconButtons revealed when their row is hovered/focused. The primitive owns the reveal (opacity↔pointer-events coupled, so a hidden action is never a live click-target), the right-edge Pin positioning, and the icon-xs sizing and muted resting tone it applies to its children — so it ships no button of its own and stays BELOW icon-button, which is what lets css/row compose it. Reveal is driven by the primitive's own `group/row-actions` group, applied to the row via the exported `rowActionsAnchor` class — so it never piggybacks on a consumer's group name.
- Web:
  - Uses:
    - `primitives/action-presentation/action-form.PanelRowsForm`
    - `primitives/css/pin.Pin`
    - `primitives/css/pin.PinAnchor`
    - `primitives/css/spacing.insetClass`
    - `primitives/css/spacing.Stack`
    - `primitives/css/text.Text`
    - `primitives/css/ui-kit.Button`
    - `primitives/css/ui-kit.cn`
    - `primitives/css/ui-kit.ControlSizeProvider`
    - `primitives/css/ui-kit.Popover`
    - `primitives/css/ui-kit.PopoverContent`
    - `primitives/css/ui-kit.PopoverTrigger`
    - `primitives/css/ui-kit.SURFACE_LEVELS`
    - `primitives/css/ui-kit.WithTooltip`
    - `primitives/dom/element-size.layoutWidthPx`
    - `primitives/dom/element-size.useResizeObserver`
    - `primitives/dom/input-mode.useIsTouch`
    - `primitives/dom/scroll-reveal.focusElement`
    - `primitives/overlay/popup-open.PopupOpenScope`
    - `ui/icons.Icon`
  - Exports (types): `RowActionsProps`
  - Exports (values):
    - `RowActions`
    - `rowActionsAnchor`
    - `RowActionsMenu`
    - `RowActionsRelay`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/density --control-height-xs`
    - `ui/tokens/density --space-2xs`
  - Imported by:
    - `apps/image-studio/gallery`
    - `apps/prototypes/canvas`
    - `conversations/conversation-view/jsonl-viewer`
    - `conversations/conversation-view/jsonl-viewer/row-actions`
    - `conversations/conversation-view/jsonl-viewer/tool-call`
    - `page/page-reference`
    - `primitives/breadcrumb`
    - `primitives/commit-list`
    - `primitives/css/control-panel`
    - `primitives/css/row`
    - `primitives/data-table`
    - `primitives/data-view`
    - `primitives/data-view/gallery`
    - `primitives/data-view/icons`
    - `primitives/data-view/masonry`
    - `primitives/multi-select`
    - `primitives/tree`
    - `shell/health-report`
    - `tasks/decisions`
    - `tasks/decisions/inbox`
- Exemptions:
  - Exempts itself from: `hover-reveal-safety/no-hover-only-reveal` — `web/internal/row-actions.tsx` (sanctioned)

<!-- AUTOGENERATED:END -->
