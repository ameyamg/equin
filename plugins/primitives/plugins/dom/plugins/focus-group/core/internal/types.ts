/** What names a stop inside its group: a row id, a tile key, a line key. */
export type FocusKey = string;

/** A box in one coordinate space (client px, or a layout's own numbers). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Which arrow keys step through a list: ↑/↓, ←/→, or both pairs. */
export type Axis = "vertical" | "horizontal" | "both";

/** A direction an arrow key points. */
export type Direction = "up" | "down" | "left" | "right";

/**
 * How the arrow keys move between a segment's stops.
 *
 * - `list`: in order, along `axis` (Home / End to the ends).
 * - `grid`: ↑/↓ to the nearest stop in that direction
 *   ({@link nearestInDirection}). `rect` gives each stop's box from the
 *   layout's own numbers (a masonry knows where every tile is, mounted or
 *   not), and then ←/→ go by geometry too (its order is not its page);
 *   absent, boxes are measured from the mounted stops and ←/→ go in order.
 */
export type Movement =
  | { kind: "list"; axis: Axis }
  | { kind: "grid"; rect?: (key: FocusKey) => Rect | undefined };

/**
 * What a segment's own key handler did with a key:
 * - `focus`: move focus to `key` (a stop of the same group);
 * - `handled`: it acted (expanded a row, extended a selection) — nothing more;
 * - `pass`: not its key — the walk and Enter / Space see it next.
 */
export type KeyResult =
  { kind: "focus"; key: FocusKey } | { kind: "handled" } | { kind: "pass" };
