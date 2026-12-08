import type { CameraView } from "@plugins/map/core";
import { claimPress } from "@plugins/primitives/plugins/dom/plugins/gestures/web";
import { isFingerPointer } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import { flyCamera } from "./fly-camera";

/**
 * One-finger zoom, as on Google Maps' own apps: tap, then press again and
 * drag — down zooms in, up zooms out, around the point first tapped; let go
 * mid-drag, the zoom coasts on at the finger's speed and slows to a stop. The
 * second tap let go without a drag zooms in one level there. Google's JS map
 * has no such gesture (a finger only pans), so the map takes the second
 * press whole: none of its events reach Google, which would pan under it.
 */

/** Most time between the first tap's lift and the second press. */
const SECOND_TAP_MS = 300;
/** Most a first tap is held: longer is a press, not a tap. */
const TAP_MS = 300;
/** Most the finger moves during a tap, and between the two taps, in px. */
const TAP_SLOP = 24;
/** Drag past this many px before the zoom follows (a tap wobbles). */
const DRAG_SLOP = 6;
/** Vertical drag pixels per zoom level. */
const DRAG_PX_PER_LEVEL = 120;
/** The drag's speed at release is read over its last this many ms. */
const VELOCITY_WINDOW_MS = 80;
/** The coast's speed decays e-fold every this many ms. */
const COAST_TAU_MS = 300;
/** Slower than this at release (levels/ms), the zoom stops with the finger. */
const MIN_COAST_SPEED = 0.0008;
/** Fastest a coast starts (levels/ms): a flick's last sample can spike. */
const MAX_COAST_SPEED = 0.012;
/** A coast with less than this many levels left lands. */
const COAST_LANDED = 0.002;

export interface Tap {
  readonly at: number;
  readonly x: number;
  readonly y: number;
}

/** A press at `(x, y)` at `at` is the second tap of `prev`. */
export function isSecondTap(prev: Tap | null, next: Tap): boolean {
  return (
    prev !== null &&
    next.at - prev.at <= SECOND_TAP_MS &&
    Math.hypot(next.x - prev.x, next.y - prev.y) <= TAP_SLOP
  );
}

/**
 * The zoom change of a drag `dy` px down from the second press (positive =
 * in); 0 within the slop, so a tap's wobble does not zoom.
 */
export function dragZoomLevels(dy: number): number {
  if (Math.abs(dy) <= DRAG_SLOP) return 0;
  return (dy - Math.sign(dy) * DRAG_SLOP) / DRAG_PX_PER_LEVEL;
}

export interface ZoomSample {
  /** The event's `timeStamp`. */
  readonly at: number;
  readonly zoom: number;
}

/**
 * The zoom's speed (levels/ms) as the finger lifts at `now`: over the drag's
 * last {@link VELOCITY_WINDOW_MS}, so a finger held still before lifting
 * gives 0. Too slow to coast gives 0; a spike is capped.
 */
export function releaseVelocity(
  samples: readonly ZoomSample[],
  now: number,
): number {
  const recent = samples.filter((s) => now - s.at <= VELOCITY_WINDOW_MS);
  const first = recent[0];
  const last = recent.at(-1);
  if (first === undefined || last === undefined || last.at <= first.at) {
    return 0;
  }
  const v = (last.zoom - first.zoom) / (last.at - first.at);
  if (Math.abs(v) < MIN_COAST_SPEED) return 0;
  return Math.max(-MAX_COAST_SPEED, Math.min(MAX_COAST_SPEED, v));
}

/** How far a coast released at `v` levels/ms has gone after `t` ms. */
export function coastOffset(v: number, t: number): number {
  return v * COAST_TAU_MS * (1 - Math.exp(-t / COAST_TAU_MS));
}

/** How far a coast released at `v` still has to go after `t` ms. */
function coastLeft(v: number, t: number): number {
  return Math.abs(v) * COAST_TAU_MS * Math.exp(-t / COAST_TAU_MS);
}

/**
 * Takes one-finger zoom over `map`. Fingers only (`isFingerPointer`: a
 * touch, or a mouse while Touch mode makes it one — desktop Mobile view).
 * Returns the detach.
 */
export function attachDoubleTapZoom(map: google.maps.Map): () => void {
  const div = map.getDiv();
  /** The press that may become the first tap. */
  let press: (Tap & { id: number }) | null = null;
  /** The last tap's lift, waiting for a second press. */
  let lastTap: Tap | null = null;
  /** The second press, while the map owns it. */
  let gesture: {
    id: number;
    startY: number;
    startZoom: number;
    moved: boolean;
    wasFractional: boolean;
    /** The drag's recent zooms, for its speed at release. */
    samples: ZoomSample[];
  } | null = null;
  /**
   * What the zoom keeps still: the world point under the first tap, and its
   * offset from centre. Set by a second press; kept through its coast.
   */
  let anchor: { world: google.maps.Point; dx: number; dy: number } | null =
    null;
  let stopFlight: (() => void) | null = null;
  /** Stops a running coast where it is. */
  let stopCoast: (() => void) | null = null;
  /**
   * The last gesture's click and dblclick are still to come (a mouse acting
   * as a finger: the browser makes them from the pointer events). Cleared by
   * the next press.
   */
  let eatClicks = false;

  const bounds = () => ({
    min: (map.get("minZoom") as number | null | undefined) ?? 0,
    max: (map.get("maxZoom") as number | null | undefined) ?? 22,
  });

  const viewAt = (zoom: number): CameraView | null => {
    const projection = map.getProjection();
    if (anchor === null || projection == null) return null;
    const scale = 2 ** zoom;
    const center = projection.fromPointToLatLng(
      new google.maps.Point(
        anchor.world.x - anchor.dx / scale,
        anchor.world.y - anchor.dy / scale,
      ),
    );
    return center === null ? null : { center: center.toJSON(), zoom };
  };

  const local = (e: PointerEvent) => {
    const rect = div.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, rect };
  };

  const onDown = (e: PointerEvent) => {
    eatClicks = false;
    // Any press catches a coasting zoom where it is: the camera is the user's.
    stopCoast?.();
    if (!isFingerPointer(e.pointerType)) return;
    if (gesture !== null || !e.isPrimary) {
      // A second finger: a pinch is Google's, and ends ours.
      press = null;
      lastTap = null;
      if (gesture !== null && e.pointerId !== gesture.id) end(null);
      return;
    }
    const { x, y, rect } = local(e);
    const tap = { at: e.timeStamp, x, y };
    if (!isSecondTap(lastTap, tap)) {
      lastTap = null;
      press = { ...tap, id: e.pointerId };
      return;
    }
    const zoom = map.getZoom();
    const center = map.getCenter();
    const projection = map.getProjection();
    const c =
      center === undefined ? null : projection?.fromLatLngToPoint(center);
    if (zoom === undefined || c == null) return;
    // Zoom around the first tap, where the user aimed.
    const first = lastTap as Tap;
    const dx = first.x - rect.width / 2;
    const dy = first.y - rect.height / 2;
    const scale = 2 ** zoom;
    lastTap = null;
    press = null;
    stopFlight?.();
    stopFlight = null;
    const wasFractional =
      (map.get("isFractionalZoomEnabled") as boolean | null | undefined) ??
      map.getRenderingType() === "VECTOR";
    map.setOptions({ isFractionalZoomEnabled: true });
    anchor = {
      world: new google.maps.Point(c.x + dx / scale, c.y + dy / scale),
      dx,
      dy,
    };
    gesture = {
      id: e.pointerId,
      startY: y,
      startZoom: zoom,
      moved: false,
      wasFractional,
      samples: [{ at: e.timeStamp, zoom }],
    };
    eatClicks = true;
    e.stopPropagation();
    // A mouse acting as a finger has no touchstart: its press is claimed here.
    if (e.pointerType === "mouse") claimPress(e);
  };

  const onMove = (e: PointerEvent) => {
    if (gesture === null || e.pointerId !== gesture.id) {
      if (press !== null && e.pointerId === press.id) {
        const { x, y } = local(e);
        if (Math.hypot(x - press.x, y - press.y) > TAP_SLOP) press = null;
      }
      return;
    }
    e.stopPropagation();
    const levels = dragZoomLevels(local(e).y - gesture.startY);
    if (levels === 0 && !gesture.moved) return;
    gesture.moved = true;
    const { min, max } = bounds();
    const zoom = Math.min(max, Math.max(min, gesture.startZoom + levels));
    const { samples } = gesture;
    samples.push({ at: e.timeStamp, zoom });
    if (samples.length > 12) samples.shift();
    const view = viewAt(zoom);
    if (view !== null) map.moveCamera(view);
  };

  /**
   * The zoom comes to rest at `zoom`: the map's fractional setting put back,
   * and a raster map brought to a whole level — gliding there, or at once
   * when a press interrupted (a glide would run under the user's drag).
   */
  const settle = (zoom: number, wasFractional: boolean, glide: boolean) => {
    map.setOptions({ isFractionalZoomEnabled: wasFractional });
    const whole = Math.round(zoom);
    if (wasFractional || whole === zoom) return;
    const view = glide ? viewAt(whole) : null;
    if (view !== null) stopFlight = flyCamera(map, view);
    else map.setZoom(whole);
  };

  /** Coasts on from `from` at `v` levels/ms, slowing to a stop. */
  const coast = (from: number, v: number, wasFractional: boolean) => {
    const { min, max } = bounds();
    const start = performance.now();
    let frame = 0;
    let zoom = from;
    const finish = (glide: boolean) => {
      cancelAnimationFrame(frame);
      stopCoast = null;
      settle(zoom, wasFractional, glide);
    };
    const step = (now: number) => {
      const t = Math.max(0, now - start);
      const target = from + coastOffset(v, t);
      zoom = Math.min(max, Math.max(min, target));
      const view = viewAt(zoom);
      if (view !== null) map.moveCamera(view);
      if (zoom !== target || coastLeft(v, t) < COAST_LANDED) finish(true);
      else frame = requestAnimationFrame(step);
    };
    stopCoast = () => finish(false);
    frame = requestAnimationFrame(step);
  };

  /** The second press lifts (`at`, its timeStamp) or is cancelled (null). */
  const end = (at: number | null) => {
    if (gesture === null) return;
    const { moved, startZoom, wasFractional, samples } = gesture;
    gesture = null;
    const zoom = map.getZoom() ?? startZoom;
    if (!moved) {
      if (at === null) {
        settle(zoom, wasFractional, false);
        return;
      }
      // A double tap: one level in, gliding there.
      map.setOptions({ isFractionalZoomEnabled: wasFractional });
      const { max } = bounds();
      const target = (wasFractional ? zoom : Math.round(zoom)) + 1;
      const view = viewAt(Math.min(max, target));
      if (view !== null) stopFlight = flyCamera(map, view);
      return;
    }
    const v = at === null ? 0 : releaseVelocity(samples, at);
    if (v === 0) settle(zoom, wasFractional, at !== null);
    else coast(zoom, v, wasFractional);
  };

  const onUp = (e: PointerEvent) => {
    if (gesture !== null && e.pointerId === gesture.id) {
      e.stopPropagation();
      end(e.type === "pointerup" ? e.timeStamp : null);
      return;
    }
    if (press !== null && e.pointerId === press.id) {
      const tap = press;
      press = null;
      if (e.type === "pointerup" && e.timeStamp - tap.at <= TAP_MS) {
        lastTap = { ...local(e), at: e.timeStamp };
      }
    }
  };

  // The second press's touch events are the map's too: Google never sees
  // them, the browser emits no mouse events or click for them, and the
  // long-press menu stands down for a finger held still on the second tap.
  const onTouch = (e: TouchEvent) => {
    if (gesture === null) return;
    e.stopPropagation();
    if (e.type === "touchstart") claimPress(e);
    if (e.cancelable) e.preventDefault();
  };

  // A mouse acting as a finger: its mouse events, and the click and dblclick
  // that follow the release, are the map's too — or Google would pan on the
  // drag and zoom again on the dblclick.
  const onMouse = (e: MouseEvent) => {
    const after = e.type === "click" || e.type === "dblclick";
    if (gesture === null && !(after && eatClicks)) return;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
  };

  const touchTypes = ["touchstart", "touchmove", "touchend"] as const;
  const mouseTypes = [
    "mousedown",
    "mousemove",
    "mouseup",
    "click",
    "dblclick",
  ] as const;
  const onWheel = () => stopCoast?.();
  div.addEventListener("wheel", onWheel, { capture: true, passive: true });
  div.addEventListener("pointerdown", onDown, true);
  div.addEventListener("pointermove", onMove, true);
  div.addEventListener("pointerup", onUp, true);
  div.addEventListener("pointercancel", onUp, true);
  for (const type of touchTypes) {
    div.addEventListener(type, onTouch, { capture: true, passive: false });
  }
  for (const type of mouseTypes) div.addEventListener(type, onMouse, true);
  return () => {
    end(null);
    stopCoast?.();
    stopFlight?.();
    div.removeEventListener("wheel", onWheel, true);
    div.removeEventListener("pointerdown", onDown, true);
    div.removeEventListener("pointermove", onMove, true);
    div.removeEventListener("pointerup", onUp, true);
    div.removeEventListener("pointercancel", onUp, true);
    for (const type of touchTypes) {
      div.removeEventListener(type, onTouch, true);
    }
    for (const type of mouseTypes) div.removeEventListener(type, onMouse, true);
  };
}
