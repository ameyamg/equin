import {
  COAST_LANDED,
  coastLeft,
  coastOffset,
  dragZoomLevels,
  isSecondTap,
  releaseVelocity,
  TAP_MS,
  TAP_SLOP,
  type Tap,
  type ZoomSample,
} from "../../core";
import { onFingerPress, type FingerPress } from "./finger-press";

/** A point in client (viewport) px. */
export interface ZoomAnchor {
  readonly clientX: number;
  readonly clientY: number;
}

/**
 * The camera a one-finger zoom drives, in zoom levels (log2 of the scale). The
 * recogniser owns the gesture — the taps, the drag, the coast — and the
 * camera only says where it is and moves.
 */
export interface OneFingerZoomTarget {
  /**
   * A second press lands: the zoom will keep `anchor` (the first tap, where
   * the user aimed) still. Answers the current zoom and its bounds, or null
   * to leave the press alone (the camera is busy, or not ready).
   */
  begin(anchor: ZoomAnchor): {
    readonly zoom: number;
    readonly min: number;
    readonly max: number;
  } | null;
  /** Show `zoom` (within the bounds `begin` gave), `anchor` kept still. */
  zoomTo(zoom: number): void;
  /**
   * The zoom came to rest at `zoom` after a drag (and its coast). `glide`:
   * a snap it makes (to a whole level, say) may animate — false when a press
   * interrupted, since a glide would run under the user's drag.
   */
  settle(zoom: number, glide: boolean): void;
  /** The second tap lifted without a drag: a double tap at `anchor`. */
  doubleTap(anchor: ZoomAnchor): void;
}

/**
 * One-finger zoom, as on the phone map apps: tap, then press again and drag —
 * down zooms in, up zooms out, around the point first tapped; let go mid-drag
 * and the zoom coasts on at the finger's speed and slows to a stop. A second
 * tap let go without a drag is the target's `doubleTap`. Fingers only
 * (`onFingerPress`: a touch, or a mouse while Touch mode makes it one); the
 * second press is owned whole, so none of its events reach `el`'s content
 * (which would pan under it, or see a dblclick). A second finger ends it (a
 * pinch is the content's). Any press or wheel on `el` stops a coast where it
 * is. Returns the detach.
 */
export function onOneFingerZoom(
  el: HTMLElement,
  target: OneFingerZoomTarget,
): () => void {
  /** The press that may become the first tap. */
  let press: Tap | null = null;
  /** The last tap's lift, waiting for a second press. */
  let lastTap: Tap | null = null;
  /** The second press, while it is owned. */
  let gesture: {
    startY: number;
    startZoom: number;
    zoom: number;
    min: number;
    max: number;
    moved: boolean;
    anchor: ZoomAnchor;
    /** The drag's recent zooms, for its speed at release. */
    samples: ZoomSample[];
    release: () => void;
  } | null = null;
  /** Stops a running coast where it is. */
  let stopCoast: (() => void) | null = null;

  const tapOf = (e: PointerEvent): Tap => ({
    at: e.timeStamp,
    x: e.clientX,
    y: e.clientY,
  });

  const onPress = (p: FingerPress) => {
    const e = p.down;
    if (gesture !== null || !e.isPrimary) {
      // A second finger: a pinch is the content's, and ends ours.
      press = null;
      lastTap = null;
      end(null);
      return;
    }
    const tap = tapOf(e);
    const first = lastTap;
    const started =
      first !== null && isSecondTap(first, tap)
        ? target.begin({ clientX: first.x, clientY: first.y })
        : null;
    lastTap = null;
    if (first === null || started === null) {
      const mine = tap;
      press = mine;
      p.watch({
        onMove: (m) => {
          if (press !== mine) return;
          if (Math.hypot(m.clientX - mine.x, m.clientY - mine.y) > TAP_SLOP)
            press = null;
        },
        onEnd: (u) => {
          if (press !== mine) return;
          press = null;
          if (u.type === "pointerup" && u.timeStamp - mine.at <= TAP_MS)
            lastTap = tapOf(u);
        },
      });
      return;
    }
    press = null;
    const owned = p.own({
      onMove,
      onEnd: (u) => end(u.type === "pointerup" ? u.timeStamp : null),
    });
    gesture = {
      startY: e.clientY,
      startZoom: started.zoom,
      zoom: started.zoom,
      min: started.min,
      max: started.max,
      moved: false,
      anchor: { clientX: first.x, clientY: first.y },
      samples: [{ at: e.timeStamp, zoom: started.zoom }],
      release: () => owned.release(),
    };
  };

  const onMove = (e: PointerEvent) => {
    const g = gesture;
    if (g === null) return;
    const levels = dragZoomLevels(e.clientY - g.startY);
    if (levels === 0 && !g.moved) return;
    g.moved = true;
    g.zoom = Math.min(g.max, Math.max(g.min, g.startZoom + levels));
    g.samples.push({ at: e.timeStamp, zoom: g.zoom });
    if (g.samples.length > 12) g.samples.shift();
    target.zoomTo(g.zoom);
  };

  /** Coasts on from `from` at `v` levels/ms, slowing to a stop. */
  const coast = (from: number, v: number, min: number, max: number) => {
    const start = performance.now();
    let frame = 0;
    let zoom = from;
    const finish = (glide: boolean) => {
      cancelAnimationFrame(frame);
      stopCoast = null;
      target.settle(zoom, glide);
    };
    const step = (now: number) => {
      const t = Math.max(0, now - start);
      const to = from + coastOffset(v, t);
      zoom = Math.min(max, Math.max(min, to));
      target.zoomTo(zoom);
      if (zoom !== to || coastLeft(v, t) < COAST_LANDED) finish(true);
      else frame = requestAnimationFrame(step);
    };
    stopCoast = () => finish(false);
    frame = requestAnimationFrame(step);
  };

  /** The second press lifts (`at`, its timeStamp) or is cancelled (null). */
  const end = (at: number | null) => {
    const g = gesture;
    if (g === null) return;
    gesture = null;
    g.release();
    if (!g.moved) {
      if (at === null) target.settle(g.zoom, false);
      else target.doubleTap(g.anchor);
      return;
    }
    const v = at === null ? 0 : releaseVelocity(g.samples, at);
    if (v === 0) target.settle(g.zoom, at !== null);
    else coast(g.zoom, v, g.min, g.max);
  };

  const onWheel = () => stopCoast?.();
  // Any press, a finger's or not, catches a coasting zoom where it is: the
  // camera is the user's.
  const onAnyDown = () => stopCoast?.();
  el.addEventListener("wheel", onWheel, { capture: true, passive: true });
  el.addEventListener("pointerdown", onAnyDown, true);
  const detachPresses = onFingerPress(el, onPress);
  return () => {
    end(null);
    stopCoast?.();
    detachPresses();
    el.removeEventListener("wheel", onWheel, true);
    el.removeEventListener("pointerdown", onAnyDown, true);
  };
}
