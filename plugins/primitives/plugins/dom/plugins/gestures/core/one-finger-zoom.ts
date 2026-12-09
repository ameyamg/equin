/**
 * The pure half of the one-finger zoom (`onOneFingerZoom` in gestures/web):
 * tap, then press again and drag — down zooms in, up zooms out; let go
 * mid-drag and the zoom coasts on at the finger's speed. Zoom is in levels
 * (log2 of the scale), the unit a map and a canvas camera share.
 */

/** Most time between the first tap's lift and the second press. */
export const SECOND_TAP_MS = 300;
/** Most a first tap is held: longer is a press, not a tap. */
export const TAP_MS = 300;
/** Most the finger moves during a tap, and between the two taps, in px. */
export const TAP_SLOP = 24;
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
export const COAST_LANDED = 0.002;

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
export function coastLeft(v: number, t: number): number {
  return Math.abs(v) * COAST_TAU_MS * Math.exp(-t / COAST_TAU_MS);
}
