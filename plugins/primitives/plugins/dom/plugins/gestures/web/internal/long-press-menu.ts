import {
  isFingerPointer,
  isPhysicalTouch,
} from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import {
  DRAG_ACTIVATION,
  driftedPastSlop,
  LONG_PRESS_MS,
  nativeMenuAction,
  type PressPhase,
} from "../../core";
import {
  hapticTick,
  holdRing,
  wasPickedUp,
  whenPickedUp,
  type HoldRing,
} from "./hold-feedback";

/**
 * Long-press opens the context menu — every one in the app, with nothing to
 * wire: there is ONE context-menu path, the `contextmenu` event.
 *
 * A mouse's right-click fires it. A finger's long-press fires it on Android,
 * never on iOS. So this installer, mounted once, watches touch presses on the
 * window; a press held {@link LONG_PRESS_MS} within the slop
 * dispatches a `contextmenu` at its target — a `PointerEvent` whose
 * `pointerType` says it came from a finger, at the finger's point — and every
 * `onContextMenu` handler, today's and tomorrow's, opens its menu by touch.
 *
 * Exactly one reaches the handlers per press:
 *
 * - the browser's own (Android) arrives first → it is the menu; the timer
 *   stands down;
 * - ours arrives first and a handler took it (`preventDefault`) → the
 *   browser's, if it follows, is swallowed before any handler sees it, and
 *   so is the click the release would make; until the release the page
 *   neither selects text nor shows the OS callout over the menu;
 * - ours arrives and nobody took it → the browser's own long-press (text
 *   selection, a link preview) is left alone.
 *
 * Text entry keeps the browser's long-press (selecting, the caret loupe): a
 * press that lands in an input, a textarea or an editable region is not
 * watched. A press another gesture takes stands down through
 * {@link claimPress}: the touch drag sensor claims every press that
 * lands on something draggable (a hold there is a drag, never a menu).
 *
 * A finger is whatever input-mode's `isFingerPointer` says: a touch, or a
 * mouse while Touch mode forces touch in this window (a laptop trying the
 * touch layout) — its held left button long-presses as a finger would, and
 * the `contextmenu` it makes says `touch` like any finger's.
 *
 * Pens are left to the platform: Windows and Android open the menu on a pen
 * hold themselves, and dnd-kit's pointer sensor cancels every `contextmenu`
 * while a pen press on a draggable is pending, which would read as a menu
 * opened.
 *
 * Every watched press is fed back (`hold-feedback`): a ring at the finger
 * fills toward the moment the hold takes — the menu's, or the drag's when
 * the drag sensor claimed the press — and pulses with a haptic tick when it
 * takes (a menu opened by ours or by the browser's own `contextmenu`, here;
 * a drag picked up, by `pickUpByTouch`).
 *
 * A draggable item's hold is both (Android's launcher): the moment it picks
 * the item up, its `contextmenu` is dispatched with the finger still down,
 * and the menu opens under it. Moving past the slop then closes that menu
 * (every popup that opened for the hold, through {@link closeWhenHoldDrags})
 * and the drag goes on; letting go in place leaves it open. A pick-up no
 * handler took the menu of keeps the older reading: let go in place, its
 * `contextmenu` is dispatched then (a selection-mode row selects on that
 * release, not on the hold — {@link isHeldPickUp}).
 */

/** The press being watched (one finger: a second one ends it). */
interface Press {
  readonly pointerId: number;
  /** The `pointerdown` that began it: a drag sensor may claim it
   *  ({@link claimPress}) even where its bubbling to the window is stopped. */
  readonly down: Event;
  readonly start: { x: number; y: number };
  readonly target: Element;
  phase: PressPhase;
  timer: ReturnType<typeof setTimeout> | null;
  /** While claimed: puts the target's selection style back. */
  release: (() => void) | null;
  /** The hold's ring at the finger. */
  readonly ring: HoldRing;
  /** The touch drag sensor claimed it: the hold picks an item up. */
  drag: boolean;
  /** The start event the drag sensor claimed (`drag`), which says whether
   *  the hold picked the item up (`wasPickedUp`). */
  dragStart: Event | null;
  /** The finger drifted past the slop at some point. */
  drifted: boolean;
  /** The browser's own long-press menu opened and a handler took it. */
  menuTaken: boolean;
  /** The pick-up's own menu: `held` — dispatched at the pick-up and taken
   *  (the menu is open under the finger); `declined` — dispatched there and
   *  nobody took it (let go in place, it is dispatched again); `none` — no
   *  pick-up yet. */
  pickUpMenu: "none" | "held" | "declined";
}

/** The events this installer dispatched, so its own listener lets them pass. */
const synthesized = new WeakSet<Event>();
/** The press starts (`touchstart` / `pointerdown`) another gesture claimed
 *  ({@link claimPress}). */
const claimed = new WeakSet<Event>();
/** The presses (by `pointerdown`) a custom gesture owns ({@link yieldPress}). */
const yielded = new WeakSet<Event>();
/** The `contextmenu`s dispatched at a drag's pick-up, the finger still down. */
const heldPickUps = new WeakSet<Event>();

/**
 * Whether a `contextmenu` is a draggable item's held pick-up: dispatched the
 * moment its hold picked the item up, the finger still down — a menu opens
 * now and closes if the hold becomes a drag. A handler whose answer must not
 * be undone by the drag (a selection-mode row selecting) declines it and
 * answers the one dispatched when that hold is let go in place.
 */
export function isHeldPickUp(e: Event): boolean {
  return heldPickUps.has(e);
}

/**
 * Whether a `contextmenu` is a finger's long-press, not a right-click: the
 * one this installer dispatched (for a touch, or a mouse acting as a finger),
 * or the browser's own for a touch (Android's — a `PointerEvent` of a touch,
 * or a mouse event that says it fires touch events). Pass the native event.
 */
export function isFingerContextMenu(e: Event): boolean {
  if (synthesized.has(e)) return true;
  const native = e as Event & {
    pointerType?: string;
    sourceCapabilities?: { firesTouchEvents?: boolean } | null;
  };
  return (
    isPhysicalTouch(native.pointerType ?? "") ||
    native.sourceCapabilities?.firesTouchEvents === true
  );
}

/**
 * The held pick-up's menu session: from the moment a draggable item's hold
 * dispatches its menu (the finger still down) until that hold lets go or
 * drags — what closes the popups that opened for it. Not installed state: a
 * press's, begun and ended by the installer as the press goes, and read only
 * at the moment a popup opens.
 */
class HeldMenu {
  #closers: Set<() => void> | null = null;

  /** A held pick-up dispatches its menu: popups opening now are its. */
  begin(): void {
    this.#closers = new Set();
  }

  /** The held menu is over; `close` — it became a drag, its popups close. */
  end(close: boolean): void {
    const closers = this.#closers;
    this.#closers = null;
    if (close && closers !== null) for (const fn of [...closers]) fn();
  }

  /** Hold `close` to the session, if one is on. Returns the release. */
  hold(close: () => void): () => void {
    const closers = this.#closers;
    if (closers === null) return () => {};
    closers.add(close);
    return () => closers.delete(close);
  }
}

const heldMenu = new HeldMenu();

/**
 * A popup that has just opened: if it opened for a draggable item's held
 * pick-up (its long-press menu, the finger still on the item), `close` runs
 * once that hold drifts past the slop — it became a drag, and the menu gives
 * way to it, as Android's launcher's does. Returns the unsubscribe; nothing
 * is held (a no-op) when no such hold is down. ui-kit's popup roots call it
 * as they open, so every menu a long-press opens closes with nothing to wire.
 */
export function closeWhenHoldDrags(close: () => void): () => void {
  return heldMenu.hold(close);
}

/** How long after a claimed release its click may still arrive (ms). */
export const CLICK_AFTER_RELEASE_MS = 600;

/** Where text entry owns the long-press. */
const TEXT_ENTRY = "input, textarea, select";

/** In text entry: a field, or an editable region — unless the nearest
 *  `contenteditable` is "false" (an editor's chip, which is not text). The
 *  same reading as gesture-origin's `isChromeGesture`. */
function inTextEntry(el: Element): boolean {
  if (el.closest(TEXT_ENTRY) !== null) return true;
  const host = el.closest("[contenteditable]");
  return host !== null && host.getAttribute("contenteditable") !== "false";
}

/**
 * Hold selection off on the pressed element (where iOS would start it) —
 * never on `<html>`, whose every write restyles the whole page: inline
 * `-webkit-user-select` and `-webkit-touch-callout` keep iOS from selecting
 * the word under a held finger and from drawing its callout, while a claimed
 * press is down. Returns the release, which puts back whatever inline value
 * the element had. Each property is spelled out (not a loop over names), so
 * every write names a standard property the custom-property lint can read.
 */
function holdSelection(el: Element): () => void {
  if (!(el instanceof HTMLElement || el instanceof SVGElement)) return () => {};
  const style = el.style;
  const select = style.getPropertyValue("-webkit-user-select");
  const callout = style.getPropertyValue("-webkit-touch-callout");
  style.setProperty("-webkit-user-select", "none");
  style.setProperty("-webkit-touch-callout", "none");
  return () => {
    if (select) style.setProperty("-webkit-user-select", select);
    else style.removeProperty("-webkit-user-select");
    if (callout) style.setProperty("-webkit-touch-callout", callout);
    else style.removeProperty("-webkit-touch-callout");
  };
}

function stop(press: Press, phase: PressPhase): void {
  if (phase !== "claimed") {
    press.release?.();
    press.release = null;
  }
  if (press.timer !== null) clearTimeout(press.timer);
  press.timer = null;
  press.phase = phase;
}

/**
 * Another gesture takes this press: its long-press must not open a menu under
 * it. Pass the event that started it — a finger's `touchstart`, or the
 * `pointerdown` of a mouse acting as a finger (the drag sensors do, from their
 * activators: a press on something draggable is a drag, never a menu). The
 * installer reads the mark when that event bubbles to the window.
 */
export function claimPress(start: Event): void {
  claimed.add(start);
}

/**
 * A custom gesture owns the press its `down` started (gestures'
 * `onFingerPress`): no menu, no ring — unlike {@link claimPress}, which says a
 * drag took it and retimes the ring to the drag's. Call during the
 * `pointerdown`'s dispatch; read once that event went by.
 */
export function yieldPress(down: PointerEvent): void {
  yielded.add(down);
}

function fire(press: Press): void {
  press.timer = null;
  if (press.phase !== "holding") return;
  if (claimed.has(press.down) || yielded.has(press.down)) {
    press.phase = "taken";
    return;
  }
  dispatchMenu(press);
}

/** Dispatch the press's `contextmenu` at its target: `claimed` once a
 *  handler took it (returns true), `declined` otherwise. `tick: false` — the
 *  hold was fed back already (an item picked up ticked then); `held` — a
 *  drag's pick-up, the finger still down ({@link isHeldPickUp}). */
function dispatchMenu(
  press: Press,
  { tick = true, held = false } = {},
): boolean {
  const menu = new PointerEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: press.start.x,
    clientY: press.start.y,
    button: 2,
    pointerId: press.pointerId,
    // A finger's long-press, whatever made it: a mouse acting as a finger is
    // one too, so every handler reading `pointerType` treats them alike.
    pointerType: "touch",
    isPrimary: true,
  });
  synthesized.add(menu);
  if (held) heldPickUps.add(menu);
  // A target that left the document since the press began has no menu.
  if (!press.target.isConnected) {
    press.phase = "declined";
    press.ring.settle("let-go");
    return false;
  }
  if (!tookMenu(press.target, menu)) {
    press.phase = "declined";
    press.ring.settle("let-go");
    return false;
  }
  press.phase = "claimed";
  if (tick) tookHold(press);
  // The OS may already have begun selecting the word under the finger; and
  // nothing cancels the touch, so stop it beginning until the release.
  window.getSelection()?.removeAllRanges();
  press.release = holdSelection(press.target);
  return true;
}

/**
 * Dispatch `menu` at `target`; whether a handler took it. Read as it reaches
 * the document, after every handler of the page (React's root listeners, and
 * row-actions' document listener): an active dnd-kit drag `preventDefault`s
 * every `contextmenu` at the window, which would read as a menu opened. A
 * handler that stopped it before the document is read afterwards (the drag's
 * window listener never saw it).
 */
function tookMenu(target: Element, menu: Event): boolean {
  let atDocument: boolean | null = null;
  const read = (e: Event): void => {
    if (e === menu) atDocument = e.defaultPrevented;
  };
  document.addEventListener("contextmenu", read);
  try {
    target.dispatchEvent(menu);
  } finally {
    document.removeEventListener("contextmenu", read);
  }
  return atDocument ?? menu.defaultPrevented;
}

/** The hold took (a menu opened): the tick and the ring's pulse. */
function tookHold(press: Press): void {
  hapticTick();
  press.ring.settle("took");
}

export function installLongPressMenu(): () => void {
  let current: Press | null = null;
  /** The release of a press whose menu opened, until its click is eaten. */
  let eatClick: { readonly pointerId: number; readonly until: number } | null =
    null;
  /** Whether a handler took the browser's own menu, read once it went by. */
  let nativeCheck: ReturnType<typeof setTimeout> | undefined;
  /** The menu of a hold released in place, dispatched once the release went
   *  through (see onEnd). */
  let pendingMenu: ReturnType<typeof setTimeout> | undefined;
  /** The finger's release ended a press whose long-press was taken: its
   *  `touchend` is cancelled (see onTouchEnd). */
  let cancelTouchEnd = false;

  /** The press's held menu is over (let go, or it became a drag). */
  const endHeldMenu = (press: Press, closeIt: boolean): void => {
    if (press.pickUpMenu !== "held") return;
    heldMenu.end(closeIt);
  };

  /** The press `start` began is a drag's (a drag sensor claimed it): no menu
   *  on the long-press timer, its ring fills on the drag's timing, and the
   *  menu opens when the sensor picks the item up. */
  const takeForDrag = (press: Press, start: Event): void => {
    stop(press, "taken");
    press.drag = true;
    press.dragStart = start;
    press.ring.retime(DRAG_ACTIVATION.touch.delay);
    whenPickedUp(start, () => {
      press.ring.settle("took");
      if (current !== press || press.drifted || press.phase !== "taken") return;
      // The item's menu, now, under the held finger (the pick-up ticked).
      press.phase = "holding";
      // Held from the dispatch on: a handler may open its popup in it.
      heldMenu.begin();
      if (dispatchMenu(press, { tick: false, held: true }))
        press.pickUpMenu = "held";
      else {
        heldMenu.end(false);
        // Nobody took it: still the drag's; let go in place, it is
        // dispatched again (onEnd).
        press.pickUpMenu = "declined";
        press.phase = "taken";
      }
    });
  };

  // A touch's claim is on its `touchstart`, a later event than the press's
  // `pointerdown`: read as it bubbles to the window. (A pointerdown's claim is
  // read once that event went by — see onDown — and again at the timer.)
  const onPressStart = (e: Event): void => {
    if (claimed.has(e) && current?.phase === "holding") takeForDrag(current, e);
  };

  const onDown = (e: PointerEvent): void => {
    // A new press: whatever click the last release owed has not come, and a
    // held menu whose release went unseen (lifted outside the window) is over.
    eatClick = null;
    heldMenu.end(false);
    cancelTouchEnd = false;
    if (current) {
      // A second finger: a pinch or a two-finger scroll, never a long-press.
      stop(current, "taken");
      current.ring.settle("let-go");
      if (e.pointerId !== current.pointerId) return;
    }
    current = null;
    if (!isFingerPointer(e.pointerType)) return;
    // A mouse acting as a finger presses with its main button; a right-click
    // is its own contextmenu.
    if (!isPhysicalTouch(e.pointerType) && e.button !== 0) return;
    if (!e.isPrimary || !(e.target instanceof Element)) return;
    if (inTextEntry(e.target)) return;
    const start = { x: e.clientX, y: e.clientY };
    const ring = holdRing(start, LONG_PRESS_MS);
    const press: Press = {
      pointerId: e.pointerId,
      down: e,
      start,
      target: e.target,
      phase: "holding",
      timer: null,
      release: null,
      ring,
      drag: false,
      dragStart: null,
      drifted: false,
      menuTaken: false,
      pickUpMenu: "none",
    };
    press.timer = setTimeout(() => fire(press), LONG_PRESS_MS);
    current = press;
    // Read once the event went by (these listeners run after this capture
    // one): a custom gesture that owns the press stands the hold down at
    // once; for a mouse acting as a finger, a drag sensor claims this very
    // pointerdown as it bubbles through React, so the drag's ring fills on
    // the drag's timing.
    setTimeout(() => {
      if (press.phase !== "holding") return;
      if (yielded.has(e)) {
        stop(press, "taken");
        press.ring.settle("let-go");
      } else if (!isPhysicalTouch(e.pointerType) && claimed.has(e))
        takeForDrag(press, e);
    }, 0);
  };

  const onMove = (e: PointerEvent): void => {
    if (current?.pointerId !== e.pointerId) return;
    // A drag's hold drifting is the sensor's scroll too (same slop), and a
    // held menu's finger moving on is its drag.
    const watched =
      current.phase === "holding" ||
      (current.phase === "taken" && current.drag) ||
      (current.pickUpMenu === "held" && !current.drifted);
    if (!watched || !driftedPastSlop(current.start, e.clientX, e.clientY))
      return;
    current.drifted = true;
    current.ring.settle("let-go");
    if (current.phase === "holding") stop(current, "moved");
    // The menu gives way to the drag.
    endHeldMenu(current, true);
  };

  const onEnd = (e: PointerEvent): void => {
    if (current?.pointerId !== e.pointerId) return;
    // A hold that picked an item up and let go where it was pressed never
    // dragged it: it is the item's long-press (Android's launcher: hold an
    // icon, let go in place, its menu opens). Dispatched after the release
    // has gone through, so the drag sensor has ended its drag first; the
    // release's click is eaten either way (a pick-up is no tap).
    // A hold whose menu opened at its pick-up already has it open: the
    // release leaves it so (a cancelled one closes it — no drag, no menu).
    const pickedInPlace =
      e.type === "pointerup" &&
      current.drag &&
      !current.drifted &&
      current.dragStart !== null &&
      wasPickedUp(current.dragStart);
    endHeldMenu(current, e.type === "pointercancel");
    if (current.phase === "claimed" || current.menuTaken || pickedInPlace)
      cancelTouchEnd = isPhysicalTouch(e.pointerType);
    if (pickedInPlace && current.pickUpMenu !== "held") {
      const press = current;
      eatClick = {
        pointerId: e.pointerId,
        until: performance.now() + CLICK_AFTER_RELEASE_MS,
      };
      pendingMenu = setTimeout(() => {
        pendingMenu = undefined;
        press.phase = "holding";
        dispatchMenu(press, { tick: false });
        // The finger is up: nothing to hold selection off for.
        press.release?.();
        press.release = null;
      }, 0);
    }
    if (current.phase === "claimed" && e.type === "pointerup")
      eatClick = {
        pointerId: e.pointerId,
        until: performance.now() + CLICK_AFTER_RELEASE_MS,
      };
    // Released: the press is over (any phase but "claimed" puts the
    // target's selection style back).
    stop(current, current.phase === "claimed" ? "declined" : "moved");
    current.ring.settle("let-go");
    current = null;
  };

  const onContextMenu = (e: MouseEvent): void => {
    if (synthesized.has(e)) return;
    const press = current;
    if (press === null) return;
    if (press.phase === "holding") {
      // The browser's own long-press menu, before ours: it is the one.
      stop(press, "native");
      // Whether a handler took it is known once the event has gone through
      // them all (React's root listener runs after this one, and a handler
      // may stop it from reaching the window again).
      nativeCheck = setTimeout(() => {
        nativeCheck = undefined;
        if (e.defaultPrevented) {
          tookHold(press);
          // Its release must not dismiss the menu it opened (onTouchEnd).
          if (current === press) press.menuTaken = true;
        } else press.ring.settle("let-go");
      }, 0);
      return;
    }
    if (nativeMenuAction(press.phase) === "swallow") {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  // A finger's release fires compatibility mouse events after its
  // `touchend` (mousedown, mouseup — a long-press makes no click, but its
  // mousedown lands on whatever is under the finger: a menu's backdrop, the
  // row). That mousedown dismissed the menu the long-press had just opened
  // (an outside press). Cancelling the release's `touchend` is the platform's
  // one way to say "no mouse events for this touch".
  const onTouchEnd = (e: TouchEvent): void => {
    if (!cancelTouchEnd || e.touches.length > 0) return;
    cancelTouchEnd = false;
    if (e.cancelable) e.preventDefault();
  };

  const onClick = (e: MouseEvent): void => {
    const owed = eatClick;
    if (owed === null) return;
    eatClick = null;
    // Chrome's click is a PointerEvent naming its pointer: only that
    // release's click is eaten. Elsewhere, the first click right after it.
    const pointerId = e instanceof PointerEvent ? e.pointerId : owed.pointerId;
    if (pointerId !== owed.pointerId || performance.now() > owed.until) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  const capture = { capture: true } as const;
  window.addEventListener("pointerdown", onDown, capture);
  window.addEventListener("pointermove", onMove, capture);
  window.addEventListener("pointerup", onEnd, capture);
  window.addEventListener("pointercancel", onEnd, capture);
  window.addEventListener("contextmenu", onContextMenu, capture);
  window.addEventListener("click", onClick, capture);
  window.addEventListener("touchend", onTouchEnd, {
    capture: true,
    passive: false,
  });
  // Bubble, not capture: the drag sensor marks the event on its way up.
  window.addEventListener("touchstart", onPressStart, { passive: true });
  return () => {
    clearTimeout(nativeCheck);
    clearTimeout(pendingMenu);
    heldMenu.end(false);
    if (current) {
      stop(current, "taken");
      current.ring.settle("let-go");
    }
    current = null;
    eatClick = null;
    window.removeEventListener("pointerdown", onDown, capture);
    window.removeEventListener("pointermove", onMove, capture);
    window.removeEventListener("pointerup", onEnd, capture);
    window.removeEventListener("pointercancel", onEnd, capture);
    window.removeEventListener("contextmenu", onContextMenu, capture);
    window.removeEventListener("click", onClick, capture);
    window.removeEventListener("touchend", onTouchEnd, capture);
    window.removeEventListener("touchstart", onPressStart);
  };
}
