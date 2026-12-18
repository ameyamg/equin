# One owner of each scroller's position

Origin: task-1797360286-y5s26r (asked by the user). Two scrolling bugs in the
Mail thread, recorded on main 2026-12-15, after three fixes to the same code in
twelve days (8ccaa584c5, c9fddc2b51, b15fd6274e).

## Context

### What was measured

Recording: Mail thread `thread-1a273b63b8f40d4e`, 1728×963 at 2x, 120 Hz.

1. **Fold at the end of a scrolled thread.** The fold runs correctly, then the
   whole thread slides down 0.5 px per screen frame (1 px during the fold)
   until `scrollTop` is 0: 62 px in 0.8 s. Not reproduced in headless or headed
   Chromium at 1x or 2x. Suspected cause, from the code only:
   `hold-scroll-room.ts` lowers its floor on every scroll event
   (`floor = min(floor, scrollTop + clientHeight)`, lines 142 and 220), its own
   clamps included, with an integer `clientHeight` against a fractional box.
   **Unconfirmed**: it needs a measurement in the user's Chrome.
2. **Open the first message of a scrolled thread.** The body unfolds out of
   view. Reproduced on main, headless at 2x: `scrollTop` 62 → 525 (one frame) →
   78 → creeps 20 px a frame → 198. Cause: opening a message closes the
   header's preview line (`FoldMotion open={folded} kind="state"`,
   `thread-reader.tsx:528` and `:624`), so the fold clock takes the shrink hold
   (`closes: !motion.opening`, `collapsible.tsx:511`) on content that is
   growing: browser anchoring off, a per-frame `scrollTop += moved`, an anchor
   picked for a shrink.

### Why it keeps coming back

`primitives/dom/auto-scroll` exports eight independent compensators. Each
chooses its own anchor, writes `scrollTop` at its own moment, and has its own
idea of "the reader scrolled":

| Mechanism | Trigger | Anchor |
|---|---|---|
| `holdScrollRoom` | fold clock; rAF loop; every scroll event | fold trigger, else previous sibling |
| `KeepAnchorAcross` | React snapshot / didUpdate on `changeKey` | focused row, else first `[anchorAttr]` |
| `KeepScrollAcross`, `restoreScrollOffset` | snapshot / caller | raw pixels |
| `keepInPlace`, `keepInPlaceAfter` | caller, synchronous | caller's element |
| `useAnchorAcrossResize` | ResizeObserver before paint | hit-test from the top edge |
| `useScrollAcrossReload` | every mutation frame while restoring | raw pixels |
| `useStickyScroll` | sentinel, ResizeObserver, motion rAF | the bottom |
| `@tanstack/react-virtual` | its own size-change adjustment | its own |

Facts from the inventory:

- Four separate reader-input event lists (`use-sticky-scroll.ts:595`,
  `use-scroll-across-reload.ts:259`, `use-anchor-across-resize.ts:37`,
  `browser-hold-release.tsx:4`).
- Three save-and-restore owners of the scroller's inline `overflow-anchor`
  (`use-sticky-scroll.ts:268`, `use-scroll-across-reload.ts:202-235`,
  `hold-scroll-room.ts:259`). Interleaved, one writes back a stale value.
- Only `KeepAnchorAcross` checks whether the scroller follows its bottom
  (`bottom-pin.ts`); the others can write in the same frame as the follower.
- The hold's tests are jsdom (no layout). No e2e folds or opens anything in a
  scrolled pane. Nothing runs e2e scripts automatically.

Each fix so far handled the one scenario measured. The fix is one level up.

## End state

**One position owner per scroller.** Features ask for a position; none can
compensate.

### 1. Position is state

```ts
type ScrollPosition =
  | { kind: "start" }
  | { kind: "end" }                                   // a follower
  | { kind: "anchor"; target: AnchorRef; wantedTop: number }
  | { kind: "offset"; px: number };                   // a reload restore
```

`wantedTop` is read once, from a real rect, when the anchor is chosen. Every
correction is the difference against it, never a running `+= moved`, so a
write snapped to a device pixel converges instead of accumulating.

### 2. One writer, one moment

The owner reconciles in the after-layout phase (`afterLayout`, before paint):
measure the anchor, write `scrollTop` once if it is off by half a device pixel
or more. Triggers only queue a reconcile; a reconcile is idempotent.

| Trigger | Catches |
|---|---|
| Reader scroll input | re-captures the anchor; never writes |
| ResizeObserver on the scroller and its direct children | viewport and width changes, content growth |
| The shared scroller-placement tracker (`element-size/scroller-placement.ts`), for the current anchor's ancestors | late layout inside `h-full` panes |
| `watchMutations(scroller, childList + subtree + style/hidden/inert)` | rows arriving, page swaps, framed bodies reporting a height |
| Declared layout motion, once per frame while it runs | fold tweens (`el.animate` fires no event), `transitionrun` / `animationstart` |

No content wrapper is added to `<Scroll>`: `h-full` children, flex and grid
scrollers and sticky containing blocks depend on its children being direct.

### 3. One rule for the anchor

**What the reader acted on does not move.** Resolution chain:

1. The element pressed (pointer down) inside this scroller, or `owner.actOn(el)`
   for gestures that are not a press (⌘-wheel zoom, a zoom key).
2. Keyboard: `document.activeElement` if `:focus-visible` and on screen.
3. A press in a portal resolves to its opener (the `aria-controls` trigger).
4. A pressed element that is leaving (a Done row, `inert`): its top edge while
   connected, then the nearest preceding staying row by content key.
5. Otherwise the first element on screen, by content key in a windowed list
   (`data-virtual-key`, `data-row-key`), skipping placeholders.

A press anchor lasts until the first frame with no declared motion in which it
did not move (capped near 1 s). A windowed region registers
`locate(key) → offset` so an anchor the window has not drawn can be placed.

Not applied while following the end: a click on a card must not park a
follower (documented in `auto-scroll/CLAUDE.md`).

### 4. End room is derived

The first-child marker stays (three other designs already failed, see
`auto-scroll/CLAUDE.md`), rendered by `<Scroll>`. What changes is its bottom:

- raised, in the same pass and before the scroll write, to what the anchor
  needs: `max(room, desiredScrollTop + viewportHeight)`, with the height from
  `getBoundingClientRect()`, snapped up to a device pixel plus one;
- lowered **only by reader scroll input**;
- released when the content alone reaches past it or the reader is at the top.

Our own writes and the browser's clamps cannot move it: no ratchet.

### 5. Only reader input changes intent

One shared reader-input detector (wheel, touch, pointer down on the scroller,
scroll keys, find). Scroll events it does not explain never feed state. This
is the rule `useStickyScroll` reached in
`research/2026-10-23-global-sticky-scroll-input-driven-intent.md`, made
general.

**2026-12-16: the window ends at a frame boundary, not on a clock.** "A
scroll within 150 ms of input is the reader's" assumed a scroll event comes
within 150 ms of the input that caused it. WebKit delivers it at the next
rendering update, however late: in Playwright's WebKit on a loaded host the
wheel was handled with `scrollTop` already moved and its scroll event came
300–410 ms later, so the owner undid every notch (30 notches down left an
owned list at 0). Chromium dispatches wheel input aligned to its frames and
never showed it, even with a 400 ms task after each wheel. Now a scroll
event is the reader's when reader input (or their scroll) happened since the
last rendering update that ran once `READER_SETTLE_MS` had passed:
reader-input's `createReaderWindow`, shared by the owner (its follower mode
included) and `useAnchorAcrossResize`. `PressedWatch` and the unowned reload
restore stop at the input itself and needed nothing. Pinned by
`reader-window.test.ts` and the owner's 400 ms-frame cases (red on the old
rule), and in a browser by `auto-scroll/e2e/wheel-delivery.ts`. With a
400 ms task after each wheel there, WebKit's owned list stayed at 0 against
500 unowned.

### 6. Browser anchoring has one switch

Changed from my first proposal after review. The browser's anchoring is the
only sensor that sees every layout change, so it is **not** switched off
everywhere:

- **Phase 1**: on at rest; the owner alone sets `overflow-anchor: none`, and
  only while it holds a claim (a pressed anchor through its motion, end room,
  an offset restore, the end, a windowed region).
- **Phase 2**, later and only if the detector shows the owner's sensing is
  complete: off everywhere.

### API

```ts
interface ScrollOwner {
  reveal(target: Element, o?: ScrollChildIntoViewOptions): void; // navigation
  actOn(el: Element): void;                  // the reader acts on this
  locate(region: Element, attr: string, at: (key: string) => number | null): () => void;
  follow(o: { threshold?: number }): FollowHandle;   // end mode
  restore(px: number): () => void;           // offset mode until reader input
}
function scrollOwnerOf(el: Element): ScrollOwner;        // throws without one
function useScrollOwner(el: HTMLElement | null): void;   // non-<Scroll> scrollers
```

No exported function takes a delta, an anchor to keep, or a snapshot, so a
compensation has no spelling. `startFold(box, { immediate }, start)` loses
`closes` and `anchor` and declares its motion itself; `foldAnchor` and
`hangsFrom` are deleted.

Stays separate: storage and keys (`positionStore`, `claimKeptKey`, scroller
marks), the follower's sentinel observer, and miller's horizontal
`restoreScrollOffset({ left })`.

### Guards

- **Lint**: `scroll-safety` also refuses `overflow-anchor` writes outside the
  owner. `No flaw: CSS cannot express a single owner.`
- **Check**: every `overflow-y: auto` element is `<Scroll>` or `useScrollOwner`.
- **Runtime detector** (report kind `scroll-anchor-moved`): the element the
  reader pressed moved on screen with no reader scroll input before the motion
  settled. Pattern: `reports/plugins/popover-anchor-lost` + a report sink.
- **Invariant e2e** at `deviceScaleFactor: 2`.

## Tasks, in order

Sizes: S under a day, M one to two, L three or more.

| # | Task | Size | After | Main files | Verified by |
|---|---|---|---|---|---|
| 0 | Invariant e2e at 2x + a `ThreadReader` exhibit (text bodies, a static thread) + a fold / Done stage. Asserts: after a press, the pressed element does not move for 500 ms | M | — | `apps/mail/reader/exhibits/`, `auto-scroll/e2e/anchor-invariant.ts` (precedent `data-view/masonry/e2e/live-inserts.ts`) | It fails on bug 2 today |
| 1 | Shared reader-input detector; the four lists use it | S–M | — | `auto-scroll/web/internal/reader-input.ts` | Existing tests; task 0 unchanged |
| 2 | Runtime detector + report kind `scroll-anchor-moved` | M | 1 | `auto-scroll/web/internal/pressed-watch.ts`, `reports/plugins/scroll-anchor-moved/` | Files a report for bug 1 in the user's Chrome |
| 3 | Pure owner state machine, exhaustive tests: no sequence of non-reader signals changes the anchor; room only falls on reader input | M | — | `auto-scroll/web/internal/scroll-owner-machine.ts` | `./equin test` |
| 4 | Owner core (resolution chain, reconcile, room, triggers, phase-1 anchoring), opt-in via a temporary `<Scroll own>` | L | 1, 3 | `auto-scroll/web/scroll-owner.ts`, `css/scroll/web/internal/scroll.tsx` | Task 0 green on an owned exhibit |
| 5 | **Fixes both Mail bugs.** Fold clock drops `closes` / `anchor`, declares motion; Mail's thread is owned | M | 4 | `collapsible/web/internal/fold-clock.ts`, `collapsible.tsx`, `pinned-fold.tsx`, `virtual-rows/plugins/row-fold/.../use-row-fold.ts`, `mail/reader/.../thread-reader.tsx` | Task 0 green at 2x; task 2 reports stop |
| 6 | `keepInPlace*` sites: decision-ask, side-note, turn-section, iceberg; image viewer with `actOn` | S each | 4 | the five call sites | Per site, on the build |
| 7 | virtual-rows: its `scrollToFn` through the owner, size-change adjustment off, `locate`, the owner's writes fed to its offset | M–L | 4 | `virtual-rows/web/internal/virtual-rows.tsx` | `data-view/e2e/live-pages-scroll.ts` |
| 8 | data-view `KeepAnchorAcross`, then masonry | M | 7 | `data-view-body.tsx:2230`, `masonry-view.tsx:418` | masonry `live-inserts` |
| 9 | Transcript and tag-sidebar `KeepAnchorAcross`; sidebar resize anchor | S–M | 4 | `transcript-view.tsx:543`, `tag-sidebar.tsx:274`, `ui-kit/.../sidebar.tsx:435` | On the build |
| 10 | Follower becomes end mode; reload restore becomes offset mode | L | 4, 1 | `use-sticky-scroll.ts`, `use-scroll-across-reload.ts`, `scroller-marks.ts` | The machine's tests ported; a follower e2e |
| 11 | Owner by default (drop `own`); non-`<Scroll>` scrollers; delete `holdScrollRoom`, `KeepAnchorAcross`, `KeepScrollAcross`, `keepInPlace*`, `bottom-pin`, `useAnchorAcrossResize`; lint and check tightened | M | all | auto-scroll barrel | `./equin check`; detector quiet for a week |
| 12 | Phase 2: browser anchoring off everywhere | S | 11 | owner | Detector |

Parallel: 0, 1, 2, 3. Then 4 alone. After 5: 6, 7 and 9 in parallel; 8 after 7;
10 is one agent. 11 last.

Task 8 found a third writer on owned scrollers: overscroll-hint's bounce
moved the owner's room marker and hung its end anchor in it (354 px of empty
room at the end of Mail's Inbox), and the owner read the displaced drawing
as its anchor moving. The marker and a bouncing scroller are now marked
(`owned-mark`): the bounce leaves the marker alone, the owner waits it out.

Bug 2 is fixed at task 5. Bug 1 is expected fixed there too, but only task 2's
report from the user's Chrome can confirm it.

## Task 11, stage 1: where every scroller stands (2026-12-17)

Task 11 lands in stages (the supervisor's plan): this inventory and
deleting what has no caller; then the default flipped one area per push;
then the stopgaps and compensators deleted and the guards added.

### Owned today (opt-in)

| Scroller | How |
|---|---|
| Mail's thread | `thread-reader.tsx` `<Scroll own>` |
| Mail's Inbox | `mail-screen.tsx` `<PaneScroll own>` |
| All Conversations | `PaneChrome ownScroll` |
| Decisions inbox detail | `PaneChrome ownScroll` |
| website Foundations | `WebsiteChrome ownScroll` |
| image viewer grid | `viewer-grid.tsx` `<Scroll own>` |
| Places tag sidebar | `tag-sidebar.tsx` `Column own` |
| followers: transcript, agent thread, live log channel, background shell output, Flashcards ask | `<Scroll own>` (`useStickyScroll` needs it) |
| ui-kit's own scrollers: overlay panel body (every popover, menu, select, dialog panel that scrolls), detent sheet body, `ScrollArea` | `useScrollOwner` inside ui-kit, unconditionally — no caller can leave one unowned (task-1797538702-36e1fl) |

Everything else is unowned: 172 `<Scroll>` call sites outside exhibits and
tests, 6 `PaneScroll` / `FloatingHeaderScroll`.

### Callers of the old helpers

| Helper | Callers left | Its fate |
|---|---|---|
| `KeepScrollAcross` | none | deleted (stage 1) |
| `holdScrollRoom` | collapsible's fold clock (`unownedHold`), row-fold, pinned-fold | goes with the unowned fold path, last stage |
| `KeepAnchorAcross` | data-view body (stands down when owned) | last stage, once every DataView is owned |
| `keepInPlace` | decision-ask toggle (both homes owned: it already hands to `actOn`), side-note toggle | `actOn` at the call site once the side note's scroller is owned |
| `keepInPlaceAfter` | masonry band (2 sites) | last stage, masonry owned |
| `useAnchorAcrossResize` | ui-kit sidebar (its lists are `<Scroll>`s the app shell draws, flipped by the sidebar's own stage) | stands down on an owned scroller; goes in the last stage |
| `restoreScrollOffset` | miller (`left`: stays, a navigation-class writer); website story data-views (a hand-written HTML mini-app: `left` on its tab strip, `top` on `.sbb` / `.nsc` — both navigations, `glideTo` / `toTop`) | `top` goes from the API; the story's two writes become navigations of a declared opt-out, or the mini-app's scrollers become `<Scroll>` |
| `scrollChainBy` | virtual-rows (unowned windows) | stays for unowned windows until none are left |
| `OwnScrollersBelow` | none | kept for stage 2: the per-area flip vehicle |
| `useScrollOwner` | none | kept for stage 2: non-`<Scroll>` scrollers |
| `cloneWithScroll` | miller column fade, desktop window snapshot | stays: it copies an offset onto a stand-in, never writes a live scroller |

### Vertical scrollers not drawn by `<Scroll>`

| Scroller | Writes of its own |
|---|---|
| ui-kit overlay panel body (`overlay-panel.tsx`) | none — **owned** (`useScrollOwner`) |
| ui-kit `SidebarContent` (`sidebar.tsx`) | had no caller — **deleted** (the app sidebar scrolls in `<Scroll>`s) |
| ui-kit detent sheet body (`detent-sheet.tsx`) | on leaving full, `scrollToTop` (an announced navigation) on it and every scroller inside — **owned** |
| ui-kit `ScrollArea`: version history, quick find, command palette, Ultimate Guitar import | none — **owned**; now one native scroller (base-ui's custom thumb wrote the viewport's offset from outside it, which the owner put back) |
| ui-kit Select's list (base-ui `Select.List`) | base-ui's own: the selected option over the trigger on open, the hover scroll arrows — **not owned**: owned, the owner put each write back (opened at its end, arrows dead). Waits on an owner API for a third-party writer (task-1797540610-ycf4t1) |
| text-editor `ContentEditable` | Lexical's own caret reveal |
| syntax-highlight `pre` (`highlighted-code`, `code-listing`) | none |
| adaptive-bar overflow sheet (CSS) | none |
| media player settings sheet (CSS) | none |
| browser app start page host (`viewport.tsx`) | none |
| Flashcards deck sections (CSS) | none |
| Sonata chord progression | `scrollChildIntoView` |
| website story CSS (`essay pre`, data-views `.sbb` `.ms` `.nsc`) | story data-views: `restoreScrollOffset` |

**The ui-kit rows, unblocked (task-1797538702-36e1fl).** auto-scroll
imported ui-kit only for the jump button's `Button`; `JumpToBottomButton`
moved to the child `auto-scroll/plugins/jump-button`, so auto-scroll
imports nothing of ui-kit and ui-kit calls `useScrollOwner` on its own
scrollers — inside the component, so no caller can leave one unowned, and
no seam the app root must provide. `SidebarContent` had no caller (the app
sidebar's lists are `<Scroll>`s the app shell draws) and is deleted;
`ScrollArea` is one native scroller now, in the theme's native scrollbar
(base-ui drew an always-shown 7 px thumb in `--border`; the theme styles the
native bar's colour only, on purpose), and a Tab stop while it overflows, as
base-ui's viewport was (WebKit never makes a scroller one by itself; ui-kit's
`e2e/scroll-area-keyboard.ts`: Tab reaches it without moving it, PageDown /
arrows / Home scroll it and the owner keeps each scroll). The Select's list is the one
exception, above. They are not `<Scroll>`s: css/scroll
still imports ui-kit (`cn`, `SidewaysScrollProvider`), and none of them
keeps a reload offset (a popup reopens at its top; the sidebar's lists keep
their own). `e2e/anchor-invariant.ts`' `popover-show-fewer` (ui-kit's
`ui-kit/popover-scroller` exhibit) holds the panel.

### Measured before any flip

- **Detector**: no `scroll-anchor-moved` report on main since it landed
  (2026-12-16 00:42). The report path works end to end: a scroll written
  80 ms after a real press on the worktree build filed one. It judges only
  a press whose scroller's offset moved: content reflowing above a pressed
  element at a still offset is not filed (`scrollerMoved`, press-trace), so
  quiet means no scroll writer moved what was pressed.
- **Cost** (`auto-scroll/e2e/owner-cost.ts` on css/scroll's
  `scroll/owner-cost` exhibits: one `<Scroll>` of 2000 drawn rows, the 60
  above the reader — parked 680–780 px below them, checked — growing and
  shrinking together every frame; Chromium, 2x, medians of 5, a loaded host
  at ~19 fps): mount +9 % (noise level); 5 s of churn script 578 vs 478 ms,
  task 1176 vs 878 ms (about +3 ms a frame); 60 wheel notches script 54 vs
  29 ms, task 210 vs 109 ms (about +1.7 ms a notch). **Split
  (task-1797538714-m5ls95):** the churn figure was totals over 5 s, whose
  frame count varies with the host (76–120); per frame painted, churn is
  owned ≈ unowned within one stage's own spread (±20 %). The wheel cost was
  real: the browser checking one observation per direct child at every
  rendering update (~0.2 ms each at 2000 rows — what still grows with
  drawn rows), and the placement tracker walking and observing every row
  above the anchor at each settle (fixed: it covers only the anchor's
  direct child). A follower's own write each frame was read at its scroll
  event, forcing a second layout of the whole column (0.33 ms a frame at
  1500 rows; fixed: read after layout). Numbers in auto-scroll's
  CLAUDE.md, "What the owner costs".
- **A regression found by stage 1's e2e**: `decision-ask-open` at 1x red on
  main (the toggle 68 px down, every run): the chat's editor autofocuses in
  the toggle's commit, the owner read the browser's focus scroll as the
  reader's and dropped the press claim. Fixed in the owner: a focus under a
  press claim does not arm the reader window (a Tab still does, as a key).

## Task 11, stage 2a: the app sidebar and the DataViews (2026-12-17)

Vehicle: an explicit `own` at each host scroller (`PaneChrome ownScroll`,
`<Scroll own>`, `Column own`, `Part.Panel own`, new in this stage). Not a
DataView claiming its scroller from below: the reload keep attaches at the
scroller's mount and the owner's attach throws over an unowned keep already
attached, so ownership is decided at render, on the scroller. Every flip is
one greppable prop; stage 3 deletes them all when the default flips.

### Owned in 2a

| Area | Hosts |
|---|---|
| App sidebar | app-shell's sidebar `<Scroll own keep="sidebar">`; Pages and Mail sidebars' `<Scroll own>`; conversations sidebar data view; Files places sidebar |
| data-view | band-surface's list, overlay and aside scrollers (Places' map bands); not its backdrop (one full-height map that never scrolls: an owner would reconcile on every map DOM mutation; stage 3 needs a declared opt-out or a cheaper owner) |
| Places | the panels (`places-panel`, `page-overlay-panel` :302) via `Part.Panel own` |
| Deploy | deployments, servers, deploy history, site feeds editor |
| Events | sources, runs, event list |
| Image Studio, Prototypes, Files, Home, Flashcards, Jukebox, Sonata | gallery / library / home / list panes (Prototypes' canvas version list too) |
| Plugin Studio | explorer, compositions, release, closure tree |
| Mail | sorting check |
| Agent manager | tasks pane and task detail, automations, spend, background supervisors, Decisions inbox LIST and tray, agents, agent side body, running agents band |
| Other | stats, notifications, commit detail, menu-bar app grid |

`useAnchorAcrossResize` and data-view's `KeepAnchorAcross` stand down on
each of these (they check `isScrollOwned`); they still run on the rest.

Owner fixes found by the stage's review (machine tests red without each):
`scrollChainBy` (an unbounded window's reveal: an owned scroller bounded
only by a max-height, inside a shorter clip) threw on its owned link; it now
steps through the owner. A nested scroller was descended into: the outer
owner could anchor on a row inside it and undo its scroll; now a nested
scroller is one box (`firstOnScreen` stops at it, `actedBox` lifts a press
inside it to it).

### Left for later stages

- **2b** Pages editor: done (next section).
- **2c** Debug panes, config_v2, Settings, auth, google-maps usage, theme
  customizer and pickers, backup, deps, events-test, build panes and
  popover, projects pr / shell: done (stage 2c section).
- **2d** the rest: conversation view's nominal host, before-after, the
  scrollers not drawn by `<Scroll>` (above). Places' page-overlay panel
  :220 is still unowned.
- **(e)** ui-kit's overlay panel body, detent sheet, `ScrollArea`
  (task-1797538702-36e1fl). `SidebarContent` had no caller: (e) deletes it.
  `useAnchorAcrossResize` stays on ui-kit's `SidebarDesktop` rail box: it
  stands down on the owned sidebar scrollers, so rail ↔ full keeps the
  reader's row through the owner (`sidebar-rail-verify` H).
- Unowned DataView hosts not in a stage list: Places' search results panel
  (`search-results-panel.tsx`) and page-overlay :220.

## Task 11, stage 2b: the Pages editor (2026-12-17)

### Owned in 2b

| Area | Hosts |
|---|---|
| Pages panes | page-tree's `pageDetailPane`, `blockDetailPane` (through `PageSurface`), `pagesTreePane` and their pending / missing / failed bodies: `PaneChrome ownScroll`; backlinks is a DataView inside the page pane |
| Welcome | the bare `/pages` landing (`PaneChrome ownScroll`) |
| Inside a page | the task-decisions block, page-link picker, tag picker, place search, prototype picker (`<Scroll own>` each, max-height lists) |
| Trash | Pages trash dialog's list (`<Scroll own>`) |

No compensator ran under these hosts (`holdScrollRoom`, `keepInPlace(After)`,
`restoreScrollOffset`: none), so nothing had to go first. No opt-out.

The editor's own scroll writes, each classified:

- **Caret reveal while typing** (Lexical's `scrollIntoViewIfNeeded` after a
  keystroke, the browser keeping the caret in view): the `edit` input, so the
  reader's. Enter at the end of a long page follows the caret down.
- **A landing that asks for a scroll** (`focusEditor(…, { scroll: true })`,
  editor-focus's one focus call): now `announceNavigation` before
  `editor.focus()` — a navigation, not a compensation. Landings without
  `scroll` focus with `preventScroll` as before.
- **`scrollIntoView` / `focus()` callers**: scroll-reveal's `focusElement` /
  `revealElement` already announce; the outline rail and find-in-surface go
  through them.
- **Drag-reorder autoscroll** (dnd-kit) and drag-select (`useEdgeAutoScroll`):
  a held press that dragged (`pressCanScroll`), so the reader's.
- **⌘F**: the `find` input; find-in-surface's reveal announces.
- **Block folds**: the fold clock declares its motion; the chevron is a press.

Owner fix: a press landing on a glyph inside a control (the fold chevron's
`<svg>`, turned 90° by a 150 ms transform transition) was the anchor; its
box grows and shrinks as it turns, and the owner moved the page 2–3 px for a
few painted frames (`editor-fold`, `editor-fold-end` red at 1x and 2x).
`actedBox` now lifts a press to the control it landed in (button, link,
`role=button`, summary, label, form fields), then to the outermost nested
scroller as before. Machine test red without it.

E2E: `pages/long-page` exhibit (a memory-mode editor, 12 sections of prose
and toggles, a find bar) with anchor-invariant cases `editor-unfold`,
`editor-fold`, `editor-fold-end`, `editor-reload`, and page-tree's
`e2e/owned-editor-scroll.ts` (typing mid-page keeps the line still, typing
and Enter at the end follow the caret, a block dragged past the bottom edge
autoscrolls, ⌘F lands on its match), painted frames at 2x and 1x. Editor
scripts that set `scrollTop` on the page pane now wheel (`wheelIntoView`).

Cost (page-tree `e2e/typing-cost.ts`, `pages/long-page-cost` owned vs
`-unowned`, a ~700-block memory page parked at 15 000 px, 40 keys then 8
Enters, keydown to painted frame, 2x, host load 12–15, 2026-12-18): keys
even in every run (medians 98–122 owned vs 102–118 ms unowned). Enter
medians over four runs of 5 (3 for one): 295/202, 212/145, 177/212, 188/190 ms
(owned/unowned). The sign flips between runs, so the difference is within
the host's noise. Profiled (`--profile`, the Enters): self time is React's
commit and the editor's rows on both sides, no owner function among the top
25, script per run 2270 vs 2297 ms. Not separable from noise on this host.

## Task 11, stage 2c: the Settings and Debug panes (2026-12-18)

### Owned in 2c

Every vertical scroller found under these plugins (79 hosts in 52 files),
plus three the Debug app draws from other plugins (the exhibits list,
Recovery, the JSON config field's bounded block), each flipped at the host: `PaneChrome ownScroll` on every pane body (its
pending / missing / failed bodies too), `<Scroll own>` on every scroller
inside a pane.

| Area | Hosts |
|---|---|
| Debug panes | reports (list, detail), logs (catalog, channel), traces (slow events, detail), slow-ops detail and cluster, queue (list, job, dead, emission, trigger details), background (list, entry), boot profiles (3), Claude CLI calls (list, detail), MCP tools (list, tool), tests (list, health, file), broadcasts, worktree cleanup, render profiler, memory (pane, its list and content), heap snapshot, read set, config orphans, live-state emit and health, health monitor, billing and meter, icons, profiling (pane, op detail, build detail, tab memory), timeline's detail strip |
| Settings | the Config index, config_v2's nav and detail panes, its invalid / conflict diffs; auth's accounts and account panes, privileged access and grant; the theme customizer pane and the theme gallery's picker list |
| Others in the stage | backup (pane, run), deps (Dependencies), build (pane, detail, popover's list, deployment chain), projects' home / app / debug panes, events-test view |
| Debug panes from other plugins | the exhibits list (plugin-meta/exhibits), Recovery (conversations/recover, a bare `<Scroll own>`) |
| Nested bounded blocks | queue's `CodeBlock` / `JsonBlock` (`<Scroll own as="pre">`, shared by every queue detail), reports' payload, Claude CLI call blocks, the JSON config field's read-only block |

Not flipped, for the supervisor's call (2d): the exhibit detail pane and
the exhibit stage (`exhibits-pane.tsx` `ExhibitBody` / `ExhibitDetail`'s
`<Scroll>`, `exhibit-stage.tsx`). They draw any exhibit inline, among them
the unowned baselines (`-unowned` cost exhibits, unowned fold and masonry
exhibits) whose compensators find the nearest scroll parent and throw on an
owned one (`holdScrollRoom`, `keepInPlaceAfter`), and the anchor-invariant
cases run on the stage: owning it is a decision about the e2e baselines, not
a flip. Also not flipped: two sideways-only scrollers (`axis="x"`: auto-merge review's
diff row, browser recordings' run strip — the owner owns a vertical offset
only). google-maps' usage readout draws no scroller of its own (it sits in
the Settings pane, now owned). Outside the stage, left for 2d: the Events
app's root pane and `eventSourceDetailPane`'s pending / missing bodies (its
found body was owned in 2a).

No compensator ran under any of these hosts (`holdScrollRoom`,
`keepInPlace(After)`, `restoreScrollOffset`, `KeepAnchorAcross` /
`useAnchorAcrossResize` beyond the DataViews', which stand down) and none
of these plugins writes a scroll of its own (no `scrollIntoView`, `focus()`
that scrolls, `scrollTop`, jump to a row): the lists are DataViews (their
reveal goes through virtual-rows, already announced); the one log that
follows its end in scope is the build pane and popover's
`LiveLogChannel` (`useStickyScroll`, the owner's end mode since task 10),
now nested in an owned pane. Debug → Logs is a newest-first DataView of
lines, not a follower. No opt-out.

E2E: queue's `debug/detail-pane` exhibit (a flow body of twelve folding
section cards with meta grids and bounded code blocks, fixture data), with
anchor-invariant cases `detail-unfold`, `detail-fold`, `detail-fold-end`,
`detail-code-press` (a press on a nested owned `<pre>`) and
`detail-reload`.

## Task 11, stage 2d: the raw scrollers, the exhibits and the declared exceptions (2026-12-18)

### The one way out: a declared unowned scroller

A vertical scroller the owner cannot serve is declared, never left silently
unowned: `unownedScroller(el, { why, task? })` / `useUnownedScroller` /
`<Scroll unowned={{ why }}>` stamp `data-scroll-unowned="<why>"`; the owner
refuses a scroller carrying it, `<Scroll>` throws on `unowned` with `own` or
on `axis="x"`. `why` is the closed set `UNOWNED_REASONS` (owned-mark);
`./equin check auto-scroll:unowned-listed` holds every declaration (file,
reason) to the table in auto-scroll's CLAUDE.md, both ways.

| Scroller | Reason | Why it cannot be owned |
|---|---|---|
| ui-kit Select's list | `third-party-writer` | base-ui writes its offset (selected option over the trigger, hover arrows) from no input the owner hears |
| data-view band-surface backdrop (Places' map) | `never-scrolls` | clips one full-height map; owning it only reconciles on every map mutation |
| text-editor's editable root | `library-owns-children` | Lexical removes every node it did not make from its root (`badDOMTargets`), the room marker included; its caret reveal is the reader's edit |
| website story figures (`.sbb`, `.ms`, `.nsc`) | `figure` | a picture of another product in a shadow root; its scroll writes are the picture's own animation |
| exhibits `data-view/owned-list` (`list-unowned`), `virtual-rows/owned-window` (`long-unowned`), `pages/long-page` (unowned stage), `scroll/owner-cost-unowned` | `test-control` | the e2e baselines: what the reader sees without the owner. Each carries its own scroller; they go with the opt-in at stage 3 where nothing measures against them |

### Owned in 2d (P1/P2)

| Scroller | How |
|---|---|
| exhibit stage and exhibit detail (`plugin-meta/exhibits`) | `<Scroll own>`; the unowned baselines carry their own declared scroller inside, one box to the stage's owner |
| adaptive-bar overflow sheet | `useScrollOwner` on the sheet |
| media player settings sheet (touch) | `useScrollOwner` while it is a sheet |
| browser app start page host | raw `overflow-auto` → `<Scroll axis="both">` (owned with the app at P3) |
| website story essay's update-skill `pre`, Isle's growth digest `pre` | → `<Scroll as="pre" axis="both">` |
| Sonata chord progression | → `<Scroll>` (its `scrollChildIntoView` announces a navigation) |
| Flashcards deck sections | → `<Scroll>` on the deck card only (`scrollSections`); unbounded elsewhere it is no scroller |
| syntax-highlight `pre` | not a scroller (no height cap): its `<Scroll axis="both" max-h>` host is |

Wrapper defaults that blocked `OwnScrollersBelow` (`own = false` written as a
default, which wins over the context): surface-parts' `PartPane` /
`PartPanel`, pane's `FloatingHeaderScroll` and `PaneChrome`'s `ownScroll` now
default to unset.

`masonry/live` (masonry's own `keepInPlaceAfter` baseline, `e2e/live-inserts.ts`'s
default) scrolled the stage once the stage was owned, so it measured the
owner, not the compensator: it carries its own scroller now, declared
`test-control` with task-1797538775-gp8lt5 (it goes at stage 3);
`masonry/live-owned` draws the same component in an owned `<Scroll>`.

### P3a: every app's root but the agent manager

`<OwnScrollersBelow>` wraps each app's layout component (`Apps.App`'s
`component`): Home, Pages, Mail, Files, Places, Events, Sonata, Flashcards,
Image Studio, Jukebox, Chord, Isle, Keyboard Party, Browser, Prototypes,
Plugin Studio, Projects, Deploy, Settings, Debug, the website, the menu-bar
panel, the browser-extension panel and the recorder relay page. A layout with
several returns is renamed `<X>Body` and wrapped once by `<X>`. Not wrapped:
the agent manager (P3b, its own push), Desktop (no layout component of its
own: its windows draw the apps above, each under its own provider) and the
circle prototype layout (a frame, no scroller).

The website wraps its pages only (`FullPane`, inside `Website.Resident.Wrap`):
the live demo's resident portals its embedded apps from outside them, and a
provider above it would have owned the embedded Agent Manager ahead of P3b
(React context crosses portals). An embedded app is owned by its own layout's
provider.

What it takes in: every `<Scroll>` whose `own` is unset under those roots,
`PartPane` / `PartPanel` / `FloatingHeaderScroll` / `PaneChrome` included
since the wrapper defaults went (Places' search results and page overlay,
Events' panes without `ownScroll`).

`auto-scroll/e2e/scroller-sweep.ts` checks it in a browser: it opens every
app root and classifies each vertical scroller that scrolls (or carries
`data-scroller`; open shadow roots included) as owned, declared or neither
(`--strict 1` fails on neither); `--drive 1` wheels the tallest owned
`[data-sweep-main]` scroller 3 notches, reloads, requires the offset back
within 2 px, then one more notch to move it. On this build: no page error
anywhere; every root scroller owned or declared but the agent manager's
(P3b); reload kept and the wheel moved on Agents, Mail, Places, Sonata,
Image Studio, Jukebox, Chord, Prototypes, Settings, Debug and the three
website pages (and no page error while driven); nothing owned scrolls at the root of the others with no
data (Home, Pages, Files, Events, Flashcards, Isle, Keyboard Party, Browser,
Plugin Studio, Projects, Deploy, the two panels). Files by hand: a long
folder wheeled to 1500 px, reloaded at 1500.

### P3b: the agent manager

`<OwnScrollersBelow>` around `AgentManagerLayout`: every column it draws
(conversations, review, tasks, decisions, stats, the welcome pane) is owned.
`scroller-sweep.ts --strict 1 --drive 1`: every app root's vertical scrollers
owned or declared. In a browser on this build: the Tasks list (wheeled to
1200 px, a group folded — the chevron still on every frame — reloaded at
1200), a task's detail (the Prompt card folded, its header still on every
frame), a 7000 px conversation (owned follower; parked at 4812 and reloaded
at 4812), the review pane (owned; its one-file diff does not overflow).

Owner bug found by the review: the room marker took a bottom margin from a
sibling-margin class on its scroller (`space-y-px` on the dependencies list),
room in the flow pushing the rows down 1 px. The marker's bottom margin is
now always written (0, or the flex gap taken back), tested in
`scroll-owner.test.tsx`.

Measured (`owner-profile.ts --stage transcript`, 2x, a loaded host): a
follower inside an owned box that never scrolls (the conversation pane's
`Part.Pane` around the transcript; the exhibit stage around the exhibit) —
both owners' reconciles together ~0.16 ms a frame, the follower's wiring
~0.23 ms, against ~7.3 ms busy (React ~5.4 ms). The outer owner reconciles
on every streamed mutation though it cannot scroll: a cost to drop at stage 3
when every pane body is owned (skip the look while the scroller has no
overflow and sits at 0).

### P3 final: owned is the default

- **A vertical `<Scroll>` is owned unless declared unowned.** `own` is no
  longer read for an owned answer: `own={false}` alone throws (a vertical
  scroller the owner does not serve says why, `unowned={{ why }}`); with
  `unowned` it stays unowned. A sideways scroller (`axis="x"`) is never owned.
- **The per-app `OwnScrollersBelow` providers came out** (P3a, P3b: every app
  root, the website's pages, the companions' panels, the relay page), and the
  context with them. What they did not reach is now owned too: the global
  chrome (popovers' own `<Scroll>`s, the health report, notifications), the
  desktop mode's windows and launcher. Checked in a browser on this build:
  `/desktop` with a Files window and the launcher open (5 scrollers, all
  owned), the health report popover (4, all owned), no console error.
- **A raw scroller is reported** (`UnownedScrollWatch`, auto-scroll's
  `Core.Root`): a vertical scroller with neither mark that moves is an
  `UnownedScrollerError` through `reportError`, once per element. No build
  step sees a raw `overflow: auto` box in a stylesheet or a library's DOM;
  this is the loud runtime rung for them (`Compensates for`: the box has no
  API to declare itself through). Not seen: shadow roots, frames, the
  document, form controls.
- **Final inventory**: every vertical scroller is owned, or one of the nine
  declarations in auto-scroll's CLAUDE.md table (`auto-scroll:unowned-listed`
  holds the table to the code): `third-party-writer` ×1 (ui-kit's Select
  list), `never-scrolls` ×1 (an overlay DataView's backdrop),
  `library-owns-children` ×1 (the text editor's root), `figure` ×1 (the
  story's figures, in a shadow root), `test-control` ×5 (unowned baselines;
  masonry/live's goes at stage 3).

What stage 3 (task-1797538775-gp8lt5) must know:

- `own` / `ownScroll` / `own` on the wrappers (`Column`, `PaneScroll`,
  `PaneChrome`, `Part.Panel`, `WebsiteChrome`) still exist and are now
  no-ops but for `false`; they go with the compensators.
- The compensators are dead on every owned scroller; their remaining live
  callers are the declared unowned scrollers (masonry/live's baseline,
  `holdScrollRoom` under a declared one).
- An owned box that never scrolls still reconciles on every mutation inside
  it (P3b's measure, ~0.16 ms a frame for two owners around a streaming
  transcript): skip the look while it has no overflow and sits at 0.
- Touch and momentum on a real phone were not verified by an agent.

## Stage 3 and the close of the plan (2026-12-18)

Task-1797538775-gp8lt5, in two pushes: the opt-in props (`own`, `ownScroll`
and the wrappers' `own`, ~139 files), then the compensators, the baselines
that needed them, the guards and the docs.

### What was built

- **One writer per vertical scroller, by construction.** The owner
  (`scroll-owner.tsx` on `internal/scroll-owner-machine.ts`) is the default
  for every vertical `<Scroll>`; a scroller not drawn by `<Scroll>` calls
  `useScrollOwner` or is declared. The follower is its end mode, the reload
  keep hands it an offset (offset mode), windowed regions place their rows
  through `locate`, a fold only declares its motion.
- **Deleted at stage 3**: `holdScrollRoom` (and the fold clock's
  `unownedHold`, `unownedFoldAnchor`, `unownedHangsFrom`, `landed`),
  `KeepAnchorAcross`, `keepInPlace` / `keepInPlaceAfter`, the vertical
  `restoreScrollOffset`, the `resize-anchor` plugin (`useAnchorAcrossResize`),
  the unowned reload restore (`useScrollAcrossReload` throws without an
  owner; a `<Scroll unowned>` keeps nothing and a written `keep` beside it
  throws), `assertNotOwned` / `ScrollOwnedError` / `keptUnowned` (nothing
  left to refuse), the `masonry/live-owned` and `list-unowned` baselines.
- **Where a helper still had a job, one named replacement**: `actOn(el)`
  for `keepInPlace` (side note, decision ask, masonry's zoom and slider);
  `<OwnerAnchored>` for `KeepAnchorAcross`'s one remaining job, the region's
  box out of the browser's anchoring (data-view's rows and paging footer);
  `restoreScrollLeft` for the horizontal half of `restoreScrollOffset`
  (miller's row, the story figure's tabs). The story figure's vertical
  writes became navigations (`glideScroll`, `scrollToTop`).
- **Guards** (auto-scroll CLAUDE.md, "Where a second writer is refused"):
  the API itself (rung 1: no delta, snapshot or anchor function exists);
  `scroll-safety/no-adhoc-scroll-write` with auto-scroll's exemption narrowed
  from its whole `web/` to the nine funnel files (rung 3);
  `scroll-safety/no-adhoc-overflow-anchor` (rung 3, _No flaw_: CSS can
  always spell it); `auto-scroll:vertical-scrollers` (rung 3: a vertical
  scroller spelled outside `<Scroll>` in a file that neither owns nor
  declares it, a stylesheet's in a plugin that does neither);
  `auto-scroll:unowned-listed` now also refuses `test-control` outside an
  `exhibits/` folder — the owner off is a test-only control product code
  cannot reach; `UnownedScrollWatch` stays the runtime rung (4).

### What differs from the plan

- The plan's `KeepScrollAcross` and `bottom-pin` were gone before stage 3
  (task 10). `scrollChainBy` never threw: it already routed owned links
  through `revealOffset`.
- `KeepAnchorAcross` did not disappear outright: its region box
  (`overflow-anchor: none` on a windowed list's rows) is still needed while
  phase 1 keeps the browser's anchoring on at rest, so it lives on as
  `OwnerAnchored`, which writes nothing else.
- The vertical-scroller check is a static check over spellings plus the
  runtime watch, not a proof: a class cannot be tied to its element, so a
  stylesheet's scroller is judged by its plugin.

### The declared exceptions, reviewed

Seven are left (from nine), each a literal `why` at its call site and a row
of auto-scroll's CLAUDE.md table (`auto-scroll:unowned-listed`):

| Scroller | Reason | Why the owner cannot serve it |
|---|---|---|
| ui-kit's Select list (`select.tsx`) | `third-party-writer` | base-ui writes its offset on open (the selected option over the trigger) and from its scroll arrows, from no input the owner hears: owned, each write would be put back |
| an overlay DataView's backdrop (`band-surface.tsx`) | `never-scrolls` | it clips one full-height view (Places' map) and never scrolls; owned, it would only reconcile on every mutation inside |
| the text editor's root (`text-editor-impl.tsx`) | `library-owns-children` | Lexical removes any node it did not make, so the room marker cannot live there |
| the website story's figures (`story/data-views/app.ts`) | `figure` | a drawn picture of another product's lists, in a shadow root: their scrolls are the picture's own animation (navigations and `restoreScrollLeft` since stage 3) |
| css/scroll's owner-cost exhibit | `test-control` | the unowned baseline the owner's cost is measured against |
| virtual-rows' owned-window exhibit | `test-control` | `long-unowned`: what the reader sees without the owner |
| page-tree's long-page exhibit | `test-control` | the long page's unowned stage |

None uses a deleted helper. `masonry/live` and data-view's `list-unowned`
went with the helpers they were baselines for.

### Where coverage moved

The jsdom suites that drew a paged list (data-view's `page-placeholders`,
`describePagedConformance` for list / table / gallery / icons / masonry,
masonry's `live-changes`) asserted `KeepAnchorAcross` and masonry's own
writes on their harness scroller, a plain box no owner holds — the deleted
unowned path. They now pin only what the view guarantees: no scroll written,
a release moving nothing, every tile moving as one. **Keeping the reader's
row across a page released or landing above it is covered only by manual
e2e** (`anchor-invariant.ts`' `dv-*` cases, `data-view/e2e/live-pages-scroll.ts`,
masonry's `live-inserts.ts`), which gates no push. Owning the harness
scroller needs a jsdom model of the owner's room marker and after-layout
reconcile that `LaidOutPage` does not have (tried: 12 cases fail on that
model, not on the owner).

### What is left

- **Phase 2** (task-1797374234-k5b6ic, parked): the browser's anchoring off
  on every owned scroller, once the detector shows the owner misses nothing.
- **The owner's cost on a box that never scrolls** (~0.16 ms a frame for two
  owners around a streaming transcript, P3b): not skipped here. Skipping the
  look while a scroller has no overflow needs a trustworthy signal for
  overflow arriving (a resize of the content, not of the box) — a change to
  the reconcile's triggers, not a deletion.
- **The gaps parked on the Parking page.**
- **Touch and momentum on a real phone**: unverified, no agent can drive one.
- **After-layout's contract is changing** (conv-1797581097-oodolz,
  task-1797581097-hmd0wf): a read after-layout drops is settled, and the
  owner's `queued` flag with it — an owner whose read was dropped never
  corrected its scroller again.
- **`mail-quoted-open-cold` at 2x** (`anchor-invariant.ts`): see the run
  counts in task-1797538775-gp8lt5's report.

## Risks

- **A missed trigger is silent drift.** Why phase 1 keeps the browser's
  anchoring and task 2 lands before any fix.
- **Behaviour changes**: a programmatic `focus()` that scrolls a parked reader
  (treat a focus-then-scroll in one task as a navigation, or audit
  `preventScroll`); position semantics at offset 0.
- **Cost**: a mutation observer per scroller (today only while restoring).
  Measure on the observer-count exhibit before task 11.
- **react-virtual** learns the owner's write at the next scroll event; a shift
  past its overscan could paint one blank band. Task 7 feeds it the write.
- **Not the sign-blind sensor** the 2026-05-25 redesign removed: a size change
  here only says when to look; what to do comes from the measured position of
  a chosen anchor.

## Verification, end to end

1. `./equin run plugins/primitives/plugins/dom/plugins/auto-scroll/e2e/anchor-invariant.ts`
   at 2x: red before task 5, green after, on the Mail exhibit and the fold /
   Done stage.
2. On the build, the recording's steps on the same thread: fold the fourth
   message at the end (nothing moves after the fold); open the first message
   from a scrolled thread (the header stays, the body starts under it).
3. In the user's Chrome at 2x: the same steps; no `scroll-anchor-moved` report.
4. `./equin test` over auto-scroll, collapsible, virtual-rows, data-view,
   mail/reader; `./equin check`.
