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
