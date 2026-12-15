import type { Direction, Rect } from "./types";

/** Within this many px, two edges count as the same line (sub-pixel layout). */
const SAME_LINE_PX = 1;

interface Projected {
  /** Start and end along the direction of travel, sign-flipped for up / left
   *  so "further" is always larger. */
  start: number;
  end: number;
  /** Start, end and centre across it. */
  crossStart: number;
  crossEnd: number;
  crossCenter: number;
}

function project(r: Rect, direction: Direction): Projected {
  const vertical = direction === "up" || direction === "down";
  const sign = direction === "down" || direction === "right" ? 1 : -1;
  const a = vertical ? r.y : r.x;
  const b = vertical ? r.y + r.h : r.x + r.w;
  const crossStart = vertical ? r.x : r.y;
  const crossEnd = vertical ? r.x + r.w : r.y + r.h;
  return {
    start: sign > 0 ? a : -b,
    end: sign > 0 ? b : -a,
    crossStart,
    crossEnd,
    crossCenter: (crossStart + crossEnd) / 2,
  };
}

/**
 * The stop an arrow pointing `direction` reaches from `from`, read from boxes:
 *
 * A stop is past `from` once it starts beyond `from`'s far edge: a tile
 * beside a tall one (a masonry's next column, starting halfway down it) is
 * not below it — it is ←/→ of it.
 *
 * 1. The nearest stop past `from` that
 *    OVERLAPS it across the direction, if it starts before the nearest line
 *    past `from` ends. In a uniform grid that is the tile right below; in a
 *    masonry, the next tile of the same column, whatever the heights.
 * 2. Else the nearest LINE past it (the smallest leading edge beyond), and on
 *    it the stop whose centre is closest across — the short last row of a
 *    grid (never the same column of the section after it).
 *
 * `null` when nothing lies that way. Pure: the caller decides where the boxes
 * come from (measured elements, or a layout's numbers).
 */
export function nearestInDirection<K>(
  rects: ReadonlyMap<K, Rect>,
  from: K,
  direction: Direction,
): K | null {
  const origin = rects.get(from);
  if (origin === undefined) return null;
  const o = project(origin, direction);
  const past: { key: K; p: Projected }[] = [];
  for (const [key, rect] of rects) {
    if (key === from) continue;
    const p = project(rect, direction);
    if (p.start >= o.end - SAME_LINE_PX) past.push({ key, p });
  }
  if (past.length === 0) return null;

  let line = Infinity;
  for (const c of past) line = Math.min(line, c.p.start);
  // Where the nearest line ends: an overlapping stop further than that is
  // past a whole line, which the line rule below owns.
  let lineEnd = Infinity;
  for (const c of past)
    if (Math.abs(c.p.start - line) <= SAME_LINE_PX)
      lineEnd = Math.min(lineEnd, c.p.end);

  let overlapping: { key: K; p: Projected } | null = null;
  for (const c of past) {
    if (c.p.start >= lineEnd) continue;
    const overlaps =
      c.p.crossStart < o.crossEnd - SAME_LINE_PX &&
      c.p.crossEnd > o.crossStart + SAME_LINE_PX;
    if (!overlaps) continue;
    if (overlapping === null || c.p.start < overlapping.p.start)
      overlapping = c;
  }
  if (overlapping !== null) return overlapping.key;

  let best: K | null = null;
  let bestCross = Infinity;
  for (const c of past) {
    if (Math.abs(c.p.start - line) > SAME_LINE_PX) continue;
    const cross = Math.abs(c.p.crossCenter - o.crossCenter);
    if (cross < bestCross) {
      best = c.key;
      bestCross = cross;
    }
  }
  return best;
}
