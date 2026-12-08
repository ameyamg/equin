import {
  isFingerPointer,
  isPhysicalTouch,
} from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import { CLICK_AFTER_RELEASE_MS, yieldPress } from "./long-press-menu";

/**
 * A custom gesture's finger presses, classified and owned for it. A finger is
 * a real touch or a mouse acting as one (Touch mode — desktop Mobile view),
 * and taking a press over means swallowing a different event stream for
 * each: the touch events for a touch, the mouse events and the click /
 * dblclick the browser derives for a mouse — plus standing the long-press
 * menu down. A gesture written on raw pointer events gets one half wrong (the
 * map's one-finger zoom first ignored the mouse in Mobile view), so it is
 * written here once.
 */

export interface FingerPressHandlers {
  /** The press's pointer moved (anywhere on the page). */
  readonly onMove?: (e: PointerEvent) => void;
  /** The press ended: `e.type` is `pointerup` (lifted) or `pointercancel`. */
  readonly onEnd?: (e: PointerEvent) => void;
}

/** An owned press: {@link OwnedFingerPress.release} hands it back. */
export interface OwnedFingerPress {
  /**
   * Stop owning the press (a second finger turned it into the platform's
   * pinch): its later events reach the page again, and its handlers are
   * dropped. Idempotent.
   */
  release(): void;
}

/** One finger's press on the element, as its `pointerdown` arrives. */
export interface FingerPress {
  /** The press's `pointerdown`. */
  readonly down: PointerEvent;
  /**
   * Follow the press without taking it: every event still reaches the
   * element's other listeners. Call inside the `onPress` callback.
   */
  watch(handlers: FingerPressHandlers): void;
  /**
   * Take the press whole: none of its pointer, touch or mouse events reach
   * anything past this element's capture listener (nor the click and
   * dblclick its release makes, for a short while), the browser does not
   * scroll or pan for it, and the long-press menu and its ring stand down. Call inside the `onPress` callback.
   */
  own(handlers: FingerPressHandlers): OwnedFingerPress;
}

interface Tracked {
  readonly handlers: FingerPressHandlers;
  owned: boolean;
  readonly physical: boolean;
}

const TOUCH_TYPES = [
  "touchstart",
  "touchmove",
  "touchend",
  "touchcancel",
] as const;
const MOUSE_TYPES = [
  "mousedown",
  "mousemove",
  "mouseup",
  "click",
  "dblclick",
] as const;

/**
 * Hands `onPress` every finger press that starts on `el` — a touch, or a
 * mouse acting as a finger pressing its main button — to watch or own. A
 * pen, and a mouse that is a mouse, never reach it. Returns the detach.
 */
export function onFingerPress(
  el: HTMLElement,
  onPress: (press: FingerPress) => void,
): () => void {
  const tracked = new Map<number, Tracked>();
  /** The touches of owned physical presses, by `Touch.identifier`. */
  const ownedTouches = new Set<number>();
  /**
   * An owned physical press whose `touchstart` has not come yet (a touch's
   * `pointerdown` comes first, in Chrome and Safari): that touchstart's
   * touch is the press's.
   */
  let touchToOwn = false;
  /**
   * A mouse acting as a finger whose press was owned: its mouse events are
   * eaten while it is down, and the mouseup / click / dblclick its release
   * makes — until the next press, for {@link CLICK_AFTER_RELEASE_MS} at most.
   */
  let ownedMouse:
    | { id: number; phase: "down" }
    | { id: number; phase: "released"; until: number }
    | null = null;

  const stopFollowing = (): void => {
    if (tracked.size > 0) return;
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onEnd, true);
    window.removeEventListener("pointercancel", onEnd, true);
  };

  const onDown = (e: PointerEvent): void => {
    if (!isFingerPointer(e.pointerType)) return;
    const physical = isPhysicalTouch(e.pointerType);
    // A mouse acting as a finger presses with its main button; a right-click
    // is its own contextmenu.
    if (!physical && e.button !== 0) return;
    let decided: "open" | "done" = "open";
    const decide = (handlers: FingerPressHandlers, owned: boolean): Tracked => {
      if (decided !== "open")
        throw new Error(
          "onFingerPress: watch() / own() is called once, inside onPress",
        );
      decided = "done";
      const entry: Tracked = { handlers, owned, physical };
      tracked.set(e.pointerId, entry);
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onEnd, true);
      window.addEventListener("pointercancel", onEnd, true);
      return entry;
    };
    onPress({
      down: e,
      watch: (handlers) => {
        decide(handlers, false);
      },
      own: (handlers) => {
        const entry = decide(handlers, true);
        e.stopPropagation();
        // No long-press menu or hold ring under it.
        yieldPress(e);
        if (physical) touchToOwn = true;
        else ownedMouse = { id: e.pointerId, phase: "down" };
        return {
          release: () => {
            if (tracked.get(e.pointerId) !== entry) return;
            tracked.delete(e.pointerId);
            stopFollowing();
            if (ownedMouse?.id === e.pointerId) ownedMouse = null;
            // Its touches are the page's again (touches are not tied to a
            // pointer id: dropped once no owned touch press is left).
            if (!ownsAPhysicalPress()) {
              ownedTouches.clear();
              touchToOwn = false;
            }
          },
        };
      },
    });
    decided = "done";
  };

  const onMove = (e: PointerEvent): void => {
    const entry = tracked.get(e.pointerId);
    if (entry === undefined) return;
    if (entry.owned) e.stopPropagation();
    entry.handlers.onMove?.(e);
  };

  const onEnd = (e: PointerEvent): void => {
    const entry = tracked.get(e.pointerId);
    if (entry === undefined) return;
    tracked.delete(e.pointerId);
    stopFollowing();
    if (entry.owned) e.stopPropagation();
    if (ownedMouse?.id === e.pointerId)
      ownedMouse = {
        id: e.pointerId,
        phase: "released",
        until: e.timeStamp + CLICK_AFTER_RELEASE_MS,
      };
    entry.handlers.onEnd?.(e);
  };

  const ownsAPhysicalPress = (): boolean => {
    for (const t of tracked.values()) if (t.owned && t.physical) return true;
    return false;
  };
  const onTouch = (e: TouchEvent): void => {
    let ours = false;
    if (e.type === "touchstart" && touchToOwn) {
      // The touch the owned press's pointerdown announced.
      touchToOwn = false;
      const first = e.changedTouches[0];
      if (first !== undefined) ownedTouches.add(first.identifier);
    }
    for (const t of e.changedTouches) {
      if (ownedTouches.has(t.identifier)) ours = true;
      if (e.type === "touchend" || e.type === "touchcancel")
        ownedTouches.delete(t.identifier);
    }
    if (!ours) return;
    e.stopPropagation();
    // No scroll or pan, no compatibility mouse events, no click.
    if (e.cancelable) e.preventDefault();
  };

  const onMouse = (e: MouseEvent): void => {
    if (ownedMouse === null) return;
    // Once released, only what the release makes: a later hover is the page's.
    if (ownedMouse.phase === "released") {
      if (e.type === "mousedown" || e.type === "mousemove") return;
      // A click with no press before it (a key on a focused button, a
      // script's click()) long after the release is not the release's.
      if (e.timeStamp > ownedMouse.until) {
        ownedMouse = null;
        return;
      }
    }
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
  };
  // Any new press is past what the last owned one owed.
  const onAnyDown = (): void => {
    ownedMouse = null;
  };

  window.addEventListener("pointerdown", onAnyDown, true);
  el.addEventListener("pointerdown", onDown, true);
  for (const type of TOUCH_TYPES)
    el.addEventListener(type, onTouch, {
      capture: true,
      passive: false,
    });
  for (const type of MOUSE_TYPES) window.addEventListener(type, onMouse, true);
  return () => {
    tracked.clear();
    stopFollowing();
    window.removeEventListener("pointerdown", onAnyDown, true);
    el.removeEventListener("pointerdown", onDown, true);
    for (const type of TOUCH_TYPES) el.removeEventListener(type, onTouch, true);
    for (const type of MOUSE_TYPES)
      window.removeEventListener(type, onMouse, true);
  };
}
