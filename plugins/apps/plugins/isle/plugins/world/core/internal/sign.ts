// A building's signpost: where its foot stands, where its board hangs, and how
// far its post grows so the board clears the buildings standing in front of it.
// A building in front hides the post (it stands behind it) but never the board:
// the post grows until the board shows above that building's top under it.
// The ink is the caller's: the layout reads declared footprints (pure), the renderer
// the drawn shape once it has read it.

import type {
  Box,
  Footprint,
} from "@plugins/apps/plugins/isle/plugins/buildings/core";

/** A signpost's foot stands this far in front of its building's door ground, px. */
export const SIGN_FOOT = 12;

/** Its board's top and bottom (frame and drop shadow included), foot-relative, before any lift. */
export const SIGN_BOARD_Y = [-74, -33] as const;

/** Room kept between a lifted board's foot and the top of what it rises above, px. */
export const SIGN_CLEAR = 12;

/** The board's box, world px: `signHalf` is half its width (placement's `signHalfWidth`). */
export function signBoard(
  sx: number,
  sy: number,
  signHalf: number,
  lift: number,
): Box {
  return [
    sx - signHalf,
    sy + SIGN_BOARD_Y[0] - lift,
    sx + signHalf,
    sy + SIGN_BOARD_Y[1] - lift,
  ];
}

/** A building as the sign lift reads it, world px. */
export interface SignStand {
  readonly x: number;
  readonly y: number;
  readonly signX: number;
  readonly signHalf: number;
  /** The top of its ink over the columns x0 … x1 (the highest y it covers), or null when it covers none of them. */
  readonly top: (x0: number, x1: number) => number | null;
  /** The bottom of its ink. */
  readonly bottom: number;
}

/** A building's ink as its declared footprint says: each box (ground, upper) over the whole width it spans. */
export function footprintTop(
  x: number,
  y: number,
  footprint: Footprint,
): SignStand["top"] {
  const boxes = footprint.upper
    ? [footprint.ground, footprint.upper]
    : [footprint.ground];
  return (x0, x1) => {
    let top: number | null = null;
    for (const B of boxes)
      if (x + B[0] < x1 && x + B[2] > x0)
        top = Math.min(top ?? Infinity, y + B[1]);
    return top;
  };
}

/**
 * How far each building's signpost grows, px: enough that its board clears
 * every building standing in front of the post (further down the map) whose
 * ink, over the board's own width, the board would otherwise overlap. 0 when
 * nothing is in the way.
 */
export function signLifts(stands: readonly SignStand[]): number[] {
  return stands.map((b) => {
    const sx = b.x + b.signX;
    const sy = b.y + SIGN_FOOT;
    const front: { top: number; bottom: number }[] = [];
    for (const o of stands) {
      if (o === b || o.y <= sy) continue;
      const top = o.top(sx - b.signHalf, sx + b.signHalf);
      if (top !== null) front.push({ top, bottom: o.bottom });
    }
    // lifting the board past one building may bring it over a taller one: lift until it overlaps none
    let lift = 0;
    for (;;) {
      const [, top, , bottom] = signBoard(sx, sy, b.signHalf, lift);
      let need = lift;
      for (const B of front)
        if (B.top < bottom && B.bottom > top)
          need = Math.max(need, bottom + lift - B.top + SIGN_CLEAR);
      if (need === lift) return lift;
      lift = need;
    }
  });
}
