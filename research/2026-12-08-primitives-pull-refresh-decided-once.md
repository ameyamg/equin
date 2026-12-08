# Pull to refresh: decided once per touch, by its start

## Context

On a phone, dragging the Places map — or scrolling on Home — reloads the page.
The reload is the app's own pull to refresh (`primitives/dom/overscroll-hint`,
the browser's is off: `html { overscroll-behavior-y: none }`). Its detector
re-judges every frame: any batch of downward finger travel that scrolled
nothing, with nothing left to scroll up, feeds `refresh.pull()`. So:

1. a scroll that reaches the top mid-gesture turns into a pull (native never
   does this: a touch that began as a scroll stays one);
2. anything that takes the drag without a signal the detector reads (a
   `touchstart` preventDefault, a swipe that held earlier moves, a surface
   with no scroller at all — Home's fitted grid) reads as a pull.

## Model

A pull is one claimant of a touch, decided at the touch's start the way the
phone decides it, and never upgraded later:

- **claimed** — the touch's `touchstart` or any move before the decision was
  `defaultPrevented` (a swipe / sheet / canvas holding it: the gestures
  arbitration's own signal), a second finger joined, or `touch-action` on its
  chain forbids a vertical pan → never a pull.
- **pull** — the first movement past the slop is downward (dominant y), no
  scroller on the chain has room upward, and the chain HAS a vertical scroll
  area (a pane's scroll body: the app's analog of the document scroller —
  a full-bleed map, a fitted home grid has none) → the whole touch feeds the
  pull until release.
- **otherwise** — a scroll or nothing; the band may bounce, never pull.

## Changes

- `overscroll-hint/web/internal/overscroll-detector.ts`: per-touch owner
  (`undecided | pull | other`) set in `onTouchStart` / `onTouchMove` from the
  touch's start point; `wastedDelta` feeds `refresh.pull` only when the owner
  is `pull`. Reuses `touchMayPan` (gestures), `scrollsOn`/`hasRoomToScroll`.
- `map/web/components/map-view.tsx`: the renderer's box declares
  `touch-none` — a map takes every drag in its box, whatever its vendor's
  markup declares (the notice beside it untouched).
- `overscroll-hint/CLAUDE.md` + description: the pull rule.
- Tests: pure decision function `pullStart(...)` unit-tested (or jsdom test of
  the detector with touch events): mid-gesture top-reach never pulls; claimed
  start never pulls; no scroll area never pulls; plain pull at top does.

## Verification

`./equin test` on the overscroll-hint folder; `./equin build`; the
`overscroll-hint-verify.ts` e2e; independent Opus review against the
merge-base; then `./equin push -m`.
