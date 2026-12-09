import {
  Core,
  type PluginDefinition,
} from "@plugins/framework/plugins/web-sdk/core";
import { LongPressMenuRoot } from "./internal/long-press-root";

export {
  claimPress,
  closeWhenHoldDrags,
  isFingerContextMenu,
  isHeldPickUp,
} from "./internal/long-press-menu";
export {
  onFingerPress,
  type FingerPress,
  type FingerPressHandlers,
  type OwnedFingerPress,
} from "./internal/finger-press";
export {
  onOneFingerZoom,
  type OneFingerZoomTarget,
  type ZoomAnchor,
} from "./internal/one-finger-zoom";
export { pickUpByTouch } from "./internal/hold-feedback";
export {
  holdOwnerProps,
  isHoldOwned,
  type HoldOwnerProps,
} from "./internal/hold-owner";
export {
  touchMayPan,
  useSwipe,
  type UseSwipeOptions,
} from "./internal/use-swipe";

export default {
  description:
    "The touch gestures every app shares. Long-press is a contextmenu: one Core.Root installer turns a touch press held 450ms within an 8px slop into a `contextmenu` PointerEvent at the finger, so every onContextMenu handler opens its menu by touch with nothing to wire (Android's own long-press menu is deduplicated, a claimed press eats its release's click and holds off text selection until it lifts, text entry and pens keep the platform's long-press; claimPress(start) stands it down on a press a touch drag takes). A finger is input-mode's isFingerPointer: a touch, or a mouse while Touch mode forces touch, so a laptop long-presses, holds-to-drag and swipes with its mouse. Hold feedback: a ring at the finger fills toward the moment a hold takes and pulses with a haptic tick (navigator.vibrate; none on iOS) when a menu opens or a drag picks up; pickUpByTouch(start, node) — the drag sensor's pick-up: the tick, a brief pop of the item, and its long-press menu dispatched with the finger still down (isHeldPickUp(e) tells that contextmenu apart); moving past the slop closes every popup that opened for it (closeWhenHoldDrags(close), called by ui-kit's popup roots) and the drag goes on, letting go in place leaves the menu open. isFingerContextMenu(e): a contextmenu is a finger's long-press (ours, or Android's own), not a right-click. onFingerPress(el, onPress) — a custom gesture's finger presses (a touch, or a mouse acting as a finger), each to watch or own: an owned press's pointer events stop at el, its touch events are cancelled (no scroll, no click) and claimed from the long-press menu, and a mouse-finger's mouse events, click and dblclick are eaten, so no gesture hand-rolls either half. holdOwnerProps(owned) / isHoldOwned(target, draggable): an item whose hold is its own (a long-press that selects) marks itself, and the touch drag sensor stands down for a press on it — the innermost gesture wins. onOneFingerZoom(el, target) — one-finger zoom as on the phone map apps (tap, then press again and drag: down zooms in, up out, around the first tap; a released drag coasts and slows to a stop; a second tap without a drag is the target's doubleTap), for any camera that says its zoom in levels and moves (begin / zoomTo / settle / doubleTap) — the Google map and Isle's canvas share it. useSwipe(ref, { axis | edge, onMove, onSwipe, onCancel }) — a one-finger swipe by touch events (and by pointer events for a mouse acting as a finger) that holds the moves heading its way and locks onto its axis past the slop, letting a scroll across it go; `edge` makes it the edge swipe a stack goes Back with. Core: createSwipeTracker (pure swipe recognition: lock, commit past 30% or on a 0.4px/ms flick, reversed flick cancels), createPanZoom (tap / pan / two-finger pinch recognised from pointer events, lifted from the image viewer; the view math stays the caller's), and DRAG_ACTIVATION (mouse and pen 4px, touch 250ms hold) read by sortable-list's one drag-sensor set.",
  contributions: [Core.Root({ component: LongPressMenuRoot, scope: "page" })],
} satisfies PluginDefinition;
