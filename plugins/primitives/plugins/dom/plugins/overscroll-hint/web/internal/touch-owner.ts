/**
 * Whose a touch is, for the pull to refresh: decided ONCE, at the touch's
 * first movement past the slop, and kept until every finger lifts — the way
 * the phone decides its own pull. A touch that began as a scroll stays a
 * scroll when its list reaches the top mid-gesture, and a touch something
 * else held from its start (a swipe, a sheet, a canvas — the gestures'
 * `preventDefault` on its start or its first moves) is never a pull.
 *
 * The DOM half — whether the touch's chain lets a pull start — is the
 * caller's `canPullFrom`, read once, at the decision.
 */

/** Finger travel (px) from the touch's start before its owner is decided. */
export const PULL_SLOP = 8;

export type TouchOwner = "undecided" | "pull" | "other";

export interface TouchOwnership {
  readonly owner: TouchOwner;
  /** The first finger went down; `prevented`: something cancelled its start. */
  start(x: number, y: number, prevented: boolean): void;
  /** A second finger joined: the touch is a pinch, never a pull. */
  multi(): void;
  /**
   * The finger moved to (x, y); `prevented`: something cancelled this move.
   * `canPullFrom()` is asked once, when a downward first movement decides.
   */
  move(
    x: number,
    y: number,
    prevented: boolean,
    canPullFrom: () => boolean,
  ): TouchOwner;
  /** Every finger lifted. */
  end(): void;
}

export function createTouchOwnership(): TouchOwnership {
  let owner: TouchOwner = "other"; // no touch on
  let x0 = 0;
  let y0 = 0;
  return {
    get owner() {
      return owner;
    },
    start(x, y, prevented) {
      owner = prevented ? "other" : "undecided";
      x0 = x;
      y0 = y;
    },
    multi() {
      owner = "other";
    },
    move(x, y, prevented, canPullFrom) {
      if (owner !== "undecided") return owner;
      if (prevented) return (owner = "other");
      const dx = x - x0;
      const dy = y - y0;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < PULL_SLOP) return owner;
      // Finger down along the dominant axis: content would come down from
      // above — the pull's direction. Anything else is a scroll or a drag.
      owner = dy > 0 && dy > Math.abs(dx) && canPullFrom() ? "pull" : "other";
      return owner;
    },
    end() {
      owner = "other";
    },
  };
}
