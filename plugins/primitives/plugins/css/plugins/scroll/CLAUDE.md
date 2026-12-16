# scroll

The scroll-container box. ~100 call sites re-derived `min-h-0 flex-1
overflow-y-auto` by hand; `<Scroll>` owns that combination as one role.

## Why overflow and fill are one concern

A scroll pane inside a flex column needs **both** `flex-1` (claim the leftover
main-axis space) **and** `min-h-0` (allow shrinking below intrinsic content
height, so the overflow actually engages). Ship only `flex-1` and the pane grows
to fit its content, pushing past the parent — the whole page scrolls instead of
the pane. So `fill` emits the pair together (`min-w-0 flex-1` on the `x` axis);
splitting `min-h-0` back out re-opens that footgun.

The perpendicular axis is clamped to `hidden` for `axis="y"`/`"x"` so a vertical
scroller never sprouts a stray horizontal bar.

**One exception, declared by the content:** a `y` scroller (marked
`data-scroll-x-host`, and opening ui-kit's `SidewaysScroll` region for its
children) also scrolls sideways — and is an inline-size container (`100cqi` =
what it shows) — while it holds an element marked `data-scrolls-x`. A grid
`DataTable` wider than its box declares itself so with `useScrollsSideways(box,
active)`, which marks the box `data-scrolls-x` and every box from its parent up
to the scroller (included) `data-scroll-x-path`; the scroller's own classes key
on that mark (`data-scroll-x-path:overflow-x-auto`). The pane then stays the ONE scroller on both axes, which is what
lets the table's sticky header (top) and sticky first column (left) pin to the
same scroller — a table scrolling inside a box of its own would capture the
header's `top`, and its group headers with it.

Only the table moves (`web/internal/scroll.css`, base layer, `:where` — any
class the element carries wins): every box on the path from the scroller to the
table grows to the table (`fit-content`, `min-width: 100%`), and every child of
a path box that is off the path — a stats band, the DataView's toolbar band, a
side panel — pins `left: 0` at `max-width: 100cqi`. A positioned child
(`absolute`, `relative`) keeps its position and scrolls instead. Unmarked,
nothing applies. See `data-table`'s CLAUDE.md ("Wide tables").

**The path is named by the table, never found by a `:has()`.** The first
version found it in CSS — `[data-scroll-x-host]:has([data-scrolls-x])
:has([data-scrolls-x])`. Its last compound is a bare `:has()`, so Chrome tests
it on every element in every pane, and any DOM insertion anywhere in a pane
(a fold mounting its content, a live row arriving) invalidated every ancestor's
whole subtree: a full restyle of a long transcript (~37k elements, 0.3–0.7 s)
between a click and the fold it started. The `css:no-unanchored-has` check
rejects that shape anywhere.

## A clipping box ends a bleed

A `<Scroll axis="x" bleed>` (a markdown table) inside a bleed region grows
past its column up to the region's width. Any box between them that clips
would cut it off, with nothing left to scroll (the decisions panel's card in a
transcript did). So every box that clips or scrolls ends the region: `Clip` /
`clipClasses` (x or both) and every non-bleeding `Scroll` wear `bleed-stop`
(`--bleed-region: off`, ui-kit's `app.css`). Inside one, the table stays that
box's width and scrolls in its own box.

## Scope

Owns only overflow + the fill policy. **Sizing stays in `className`** — `h-*` /
`max-h-*` are not banned, so a fixed-height scroller is `<Scroll
className="max-h-96">` and a full-height one is `<Scroll className="h-full">`.

## Kept across a reload by default

A scroller's name in its keep scope is where it is written, and the build knows
that: `vite/index.ts` writes `keep={{ kind: "site", site:
"<repo file>#<Component>#<n>" }}` on every `<Scroll>` and `<Column>` imported
from their barrels and written with no `keep` (`n`: its place among that
component's stamped elements — so lines moving elsewhere in the file keep the
name). So forgetting to keep a scroller cannot be written; opting out is
`transient("<why>")`.

- **One site rendered more than once at a time in a scope** (a code block per
  row, a card per item) keeps nothing: its instances have nothing that tells
  them apart across a reload, and numbering them by mount order put one's
  offset into another once anything mounted, unmounted or moved. It keeps
  while one instance is live; a second makes every instance stand down, and
  the one left when the others are gone keeps again (`instances: "many"`,
  auto-scroll's `claimSharedKey`) — so a surface swapped for another of its
  call site with a cross-fade (a Places card) keeps after the fade. Such a
  scroller that needs keeping while several are live is given a name of its
  own per row.
- **Inside a popup** (ui-kit's `OverlayPanel` and sheet provide
  `PopupSurface`) a call site keeps nothing: a reload never reopens a popup,
  and a picker's list restored to an old offset fought its search box. A
  written name still keeps.
- The stamp runs **before the React Compiler** (`order: -200`): with function
  outlining on (off in our build, see react-compiler's CLAUDE.md), the
  compiler moves a capture-free `rows.map((r) => <Scroll/>)` callback into a
  module-level `_temp`, where the component it was written in is gone.

- Only the vertical offset is kept, so an `axis="x"` scroller keeps nothing
  by default.
- A stick-to-bottom follower (`useStickyScroll`, which needs `own`: it is
  the scroll owner's end mode) on the scroller: one that persists keeps the
  reader's row itself and the keep stands down; one that does not is kept by
  this keep — a parked reader's offset is saved, and a reload opens the
  follower parked there; a reader at the bottom saves nothing and still
  follows after the reload (auto-scroll's CLAUDE.md, "A follower decides who
  keeps its scroller").
- A spread after the stamp (`{...props}`) carrying `keep` overrides it, as a
  written one would.
- Tests run no build pass: there an unset `keep` keeps nothing; a test writes
  the `ScrollSite` itself.

Before (2026-11-26), keeping was opt-in by name, and each forgotten scroller
was found by the dev loss detector after it lost the reader's place (7
scrollers, 13 losses in two days).

## A scroller that scrolls vertically takes the focus on a press

A `Scroll` of `axis="y"` or `"both"` is focusable while it is pressed, and
only then: a press writes `tabindex="-1"` (and `data-press-focus`, which hides
the outline) on it before the browser picks what the press focuses; the
attributes go when the scroller loses the focus, or when the press focused
something else (a control inside, a scroller of its own inside, nothing).
The browser scrolls by keyboard (PageDown, the arrows, Space, Home, End) from
the box that holds the focus upward, never down into a scroller inside it;
and a click on plain content focuses the nearest focusable ancestor. Every
pane body and every raised surface is a focusable box (a Ctrl+A scope), so a
scroller that could not take the focus itself was dead to the keyboard after
a click on its content: Sonata's library, a `Column`'s body inside a `fill`
pane, on the old pane body and on the part alike (2026-12-08). A scroller
that cannot scroll further hands the key to the scroller around it. Checked
on a build by surface-parts' `e2e/keyboard-scroll.ts`.

- **At rest it has no `tabindex`**, so the browser's own rule holds: Chrome
  makes a scroller with no focusable child a Tab stop (with its focus ring),
  the only way a keyboard reaches a box of text that scrolls (a tool's
  output, a prompt with a max height). The first version rendered
  `tabIndex={-1}` and took that Tab stop away (1343579095; measured on three
  such boxes, Debug's CLI call detail and a transcript's tool output).
- **A caller that states a `tabIndex` decides** (a list that is a Tab stop,
  `tabIndex={0}`, with its own focus ring; the pane part's body, `-1`).
- **`pressFocus={false}`** for a scroller whose press must leave the focus
  where it is (the editable pasted block inside the prompt editor; the
  read-only one in a sent message takes the focus).
- **When the attribute goes**: the scroller's blur to another box (not the
  window losing the focus: it is still the active element, and must be
  focusable when the window returns), the focus landing inside it, or the
  press ending with the scroller unfocused, wherever it ends (a document
  listener for that press). A finger focuses after its pointerup, so a touch
  press keeps the attribute until its tap focuses, it is cancelled (a scroll)
  or the next press starts.
- **A press on the scrollbar** focuses the scroller too. Before this rule it
  focused the nearest focusable box around (a popover's panel, the pane), so
  an input beside the list lost the typing either way (measured on the tag
  picker and a filter's value picker, 2026-12-08).
- **Not covered**: `axis="x"` (a table, a wide line: the focus stays with the
  host around it, a page's block or an editor), and a scroller written
  without `Scroll`. The arrows do not scroll those after a click under a
  focusable box, as before.
- This compensates for the scopes holding the focus (select-scope;
  task-1796741653-dpltl0). With
  scopes that need no focus, a click on plain content would leave no focused
  box and the browser would scroll the box under the click, whatever wrote it.

## Props

- **`axis`** — `"y"` (default) | `"x"` | `"both"`.
- **`fill`** — emit the flex-child fill pair. Default false.
- **`hideScrollbar`** — `hide-scrollbar` (scrollable, no chrome). Default false.
- **`isolate`** — new stacking context (`isolate`). Default false.
- **`keep`** — how the offset fares across a page reload, within the
  enclosing keep scope (auto-scroll's `KeepScrollScope`; every pane opens
  one). **Leave it unset**: a vertical scroller is kept by default (above).
  A name (`keep="pane"`) keeps it under that name — unique in its scope, two
  live scrollers under one throw. `transient("<why>")` says its offset is
  throwaway by design. Outside a scope nothing is kept.
- **`pressFocus`** — `y` / `both`: a press gives the scroller the focus
  (above). Default true.
- **`own`** — `y` / `both`: auto-scroll's scroll owner owns the scroller
  (`OwnedScrollRoom` rendered as its first child): one writer of its
  offset, what the reader pressed does not move. Default: true under
  `OwnScrollersBelow`, else false. Required by `useStickyScroll` (the
  follower is the owner's end mode). Kept across a reload like any
  `<Scroll>`: the keep hands the saved offset to the owner (its offset
  mode). Opt-in while the owner rolls out (`Compensates for: rollout`,
  plan task 11 drops it); see auto-scroll's CLAUDE.md, "The scroll owner".
- **`as`** — host element. Default `div`. **`className`** composes last.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Scroll-container layout primitive: <Scroll axis fill> owns overflow AND the flex-child fill policy (min-h-0 flex-1) as one role. <Scroll own> (or every Scroll under OwnScrollersBelow) is owned by auto-scroll's scroll owner — opt-in while the owner rolls out.
- Web:
  - Uses:
    - `primitives/css/ui-kit.cn`
    - `primitives/css/ui-kit.SidewaysScrollProvider`
    - `primitives/dom/auto-scroll.OwnedScrollRoom`
    - `primitives/dom/auto-scroll.SCROLLER_ATTR`
    - `primitives/dom/auto-scroll.useKeptScroll`
    - `primitives/dom/input-mode.isPhysicalTouch`
    - `primitives/overlay/popup-open.useInPopupSurface`
  - Exports (types):
    - `ScrollAxis`
    - `ScrollKeep`
    - `ScrollProps`
    - `SidewaysMark`
  - Exports (values):
    - `OwnScrollersBelow`
    - `Scroll`
    - `scrollClasses`
    - `useScrollsSideways`
- Cross-plugin:
  - Uses tokens: `ui/tokens/density --space-sm`
  - Imported by: 112 plugins — full list in [REFERENCE.md](./REFERENCE.md)
    - `conversations` ×31
    - `apps` ×29
    - `primitives` ×19
    - `debug` ×9
    - `page` ×5
    - `build` ×2
    - `companions` ×2
    - `config_v2` ×2
    - `infra` ×2
    - `plugin-meta` ×2
    - `review` ×2
    - `stats` ×2
    - `code-explorer/file-resolve`
    - `fields/json/config`
    - `shell/notifications`
    - `tasks/decisions/page-block`
    - `ui/theme-engine/theme-gallery`
- Core:
  - Exports (types): `ScrollSite`

<!-- AUTOGENERATED:END -->
