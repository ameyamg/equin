import type { Axis, Direction } from "./types";

/**
 * Where a key moves in an ordered walk of `length` stops from index `at`:
 * - `to`: the index to focus;
 * - `edge`: a move key with nowhere to go (↓ on the last stop) — still the
 *   walk's key, so the caller swallows it rather than let the page scroll;
 * - `pass`: not a move key for this axis.
 */
export type Step =
  | { kind: "to"; index: number }
  | { kind: "edge"; direction: Direction | "home" | "end" }
  | { kind: "pass" };

/** The direction an arrow key points, or `null` for any other key. */
export function arrowDirection(key: string): Direction | null {
  switch (key) {
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    default:
      return null;
  }
}

/** Whether `axis` steps on an arrow pointing `direction`. */
export function axisTakes(axis: Axis, direction: Direction): boolean {
  if (axis === "both") return true;
  const vertical = direction === "up" || direction === "down";
  return axis === "vertical" ? vertical : !vertical;
}

/**
 * One step through an ordered walk: the axis' arrows to the previous / next
 * stop, Home / End to the ends. No wrapping: an arrow past an end is an
 * `edge`, so a list inside a larger surface does not jump from its last row
 * to its first.
 */
export function stepInOrder(
  length: number,
  at: number,
  key: string,
  axis: Axis,
): Step {
  if (length === 0) return { kind: "pass" };
  if (key === "Home")
    return at === 0
      ? { kind: "edge", direction: "home" }
      : { kind: "to", index: 0 };
  if (key === "End")
    return at === length - 1
      ? { kind: "edge", direction: "end" }
      : { kind: "to", index: length - 1 };
  const direction = arrowDirection(key);
  if (direction === null || !axisTakes(axis, direction))
    return { kind: "pass" };
  const forward = direction === "down" || direction === "right";
  const index = forward ? at + 1 : at - 1;
  if (index < 0 || index >= length) return { kind: "edge", direction };
  return { kind: "to", index };
}
