/**
 * The masonry's geometry and placement, pure: what the view draws is a
 * function of the band's width, the zoom and each tile's aspect ratio — no
 * tile is ever measured, so every tile reserves its box before its picture
 * loads and a window of tiles can be cut from the numbers alone.
 */

/** The zoom is a column width, in px, between these bounds. */
export const MASONRY_ZOOM_MIN = 70;
export const MASONRY_ZOOM_MAX = 480;
/** The zoom a view shows before anyone set one. */
export const MASONRY_ZOOM_DEFAULT = 230;

/** Below this zoom the tiles are square crops with small gaps. */
export const DENSE_BELOW = 150;
/** Below this zoom the view is a contact sheet: square, hairline, no chrome. */
export const SHEET_BELOW = 100;

/** A tile is never taller than this many times its width, nor flatter than
 *  its inverse: a full-page screenshot stays a tile, not a column. */
const MAX_ASPECT = 3;

/**
 * How the tiles are drawn at a zoom — a closed set the zoom alone decides:
 *
 * - `full` — each tile in its own aspect ratio, with its chrome (caption and
 *   actions on hover);
 * - `dense` — square crops, small gaps, only the actions on hover;
 * - `sheet` — the contact sheet: square crops, hairline gaps, no chrome.
 */
export type MasonryStage = "full" | "dense" | "sheet";

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MASONRY_ZOOM_DEFAULT;
  return Math.min(MASONRY_ZOOM_MAX, Math.max(MASONRY_ZOOM_MIN, zoom));
}

export function stageOf(zoom: number): MasonryStage {
  if (zoom < SHEET_BELOW) return "sheet";
  if (zoom < DENSE_BELOW) return "dense";
  return "full";
}

/** The gap between tiles at a zoom: a hairline on a contact sheet, a few px
 *  when dense, growing with the tiles above that (6 px at 150, 14 at 480). */
export function gapOf(zoom: number): number {
  const stage = stageOf(zoom);
  if (stage === "sheet") return 1;
  if (stage === "dense") return 3;
  return Math.round(6 + (clampZoom(zoom) - DENSE_BELOW) / 40);
}

/** A tile's corner radius at a zoom: square on a contact sheet. */
export function radiusOf(zoom: number): number {
  const stage = stageOf(zoom);
  if (stage === "sheet") return 0;
  if (stage === "dense") return 3;
  return gapOf(zoom);
}

/** The columns of one masonry band. */
export interface MasonryGeometry {
  /** How many columns fit. At least 1. */
  columns: number;
  /** Each column's width, in px: the band's width shared out, so the columns
   *  fill it edge to edge. */
  columnWidth: number;
  gap: number;
  stage: MasonryStage;
}

/**
 * The columns a band `width` px wide holds at `zoom`: as many columns at
 * least `zoom` px wide as fit with their gaps (never fewer than one), then
 * stretched to fill the band — the CSS `columns: <zoom> auto` rule.
 */
export function masonryGeometry(width: number, zoom: number): MasonryGeometry {
  const z = clampZoom(zoom);
  const gap = gapOf(z);
  const room = Math.max(0, width);
  const columns = Math.max(1, Math.floor((room + gap) / (z + gap)));
  const columnWidth = Math.max(0, (room - gap * (columns - 1)) / columns);
  return { columns, columnWidth, gap, stage: stageOf(z) };
}

/** Whether two geometries place tiles the same way. */
export function sameGeometry(a: MasonryGeometry, b: MasonryGeometry): boolean {
  return (
    a.columns === b.columns &&
    a.columnWidth === b.columnWidth &&
    a.gap === b.gap &&
    a.stage === b.stage
  );
}

/** Where every tile of a band sits, by index (the band's tile order). */
export interface MasonryLayout {
  geometry: MasonryGeometry;
  column: Uint16Array;
  /** Each tile's top, in px from the band's top (its highest tile's top). */
  top: Float64Array;
  height: Float64Array;
  /**
   * The tile indices ordered by top (a tie in tile order): what a window is
   * cut along. A band laid out from scratch has its tops in tile order; one
   * that took rows at its head or lost rows on the reader's far side
   * ({@link placeMasonry}) does not.
   */
  byTop: Uint32Array;
  /** The band's height, in px: its tallest column, without a trailing gap. */
  totalHeight: number;
  /** The tallest tile: how far above a window a tile may start and still
   *  reach into it. */
  maxTileHeight: number;
}

/** A tile's height over its width, clamped to what a masonry draws. */
export function clampAspect(aspect: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0) return 1;
  return Math.min(MAX_ASPECT, Math.max(1 / MAX_ASPECT, aspect));
}

/**
 * Each tile's height at a geometry: its aspect times the column width, square
 * in the `dense` and `sheet` stages — in whole px, so every top is an exact
 * sum and a tile kept in place across placements never drifts by a rounding
 * step.
 */
function tileHeights(
  aspects: readonly number[],
  geometry: MasonryGeometry,
): Float64Array {
  const { columnWidth, stage } = geometry;
  const square = stage !== "full";
  const out = new Float64Array(aspects.length);
  for (let i = 0; i < aspects.length; i++) {
    out[i] = Math.round(
      square ? columnWidth : columnWidth * clampAspect(aspects[i]!),
    );
  }
  return out;
}

/**
 * Shortest-column placement: each tile in turn goes to the column whose
 * bottom is highest (the leftmost of a tie), so the columns stay as even as
 * the tiles allow. Every tile's top is the lowest column bottom at its turn,
 * which only ever grows, so a band laid out this way has its tops in tile
 * order — which a paged read's placeholders rest on (the released tiles'
 * advances sum to the first survivor's top).
 *
 * `aspects` are each tile's height over width ({@link clampAspect}); in the
 * `dense` and `sheet` stages every tile is square. A band that already shows
 * tiles takes changes through {@link placeMasonry} instead, which moves none
 * of them.
 */
export function layoutMasonry(
  aspects: readonly number[],
  geometry: MasonryGeometry,
): MasonryLayout {
  const heights = tileHeights(aspects, geometry);
  const { column, at } = shortestColumn(heights, geometry);
  return bandLayout(geometry, column, at, heights, 0);
}

function shortestColumn(
  heights: Float64Array,
  geometry: MasonryGeometry,
): { column: Uint16Array; at: Float64Array } {
  const { columns, gap } = geometry;
  const n = heights.length;
  const bottoms = new Array<number>(columns).fill(0);
  const column = new Uint16Array(n);
  const at = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let k = 1; k < columns; k++) if (bottoms[k]! < bottoms[c]!) c = k;
    column[i] = c;
    at[i] = bottoms[c]!;
    bottoms[c] = bottoms[c]! + heights[i]! + gap;
  }
  return { column, at };
}

/** The band drawn from placement tops `at`, its top at `origin`. */
function bandLayout(
  geometry: MasonryGeometry,
  column: Uint16Array,
  at: Float64Array,
  height: Float64Array,
  origin: number,
): MasonryLayout {
  const n = at.length;
  const top = new Float64Array(n);
  let totalHeight = 0;
  let maxTileHeight = 0;
  let ordered = true;
  for (let i = 0; i < n; i++) {
    top[i] = at[i]! - origin;
    const bottom = top[i]! + height[i]!;
    if (bottom > totalHeight) totalHeight = bottom;
    if (height[i]! > maxTileHeight) maxTileHeight = height[i]!;
    if (i > 0 && top[i]! < top[i - 1]!) ordered = false;
  }
  const byTop = new Uint32Array(n);
  for (let i = 0; i < n; i++) byTop[i] = i;
  if (!ordered) byTop.sort((a, b) => top[a]! - top[b]! || a - b);
  return { geometry, column, top, height, byTop, totalHeight, maxTileHeight };
}

/**
 * A tile's horizontal span, in px from the band's start: its column's edges
 * snapped to whole px, so every gap is drawn exactly `gap` px wide — a 1px
 * hairline between fractional columns would fall between pixels and vanish.
 */
export function tileSpan(
  layout: MasonryLayout,
  index: number,
): { left: number; width: number } {
  const { columnWidth, gap } = layout.geometry;
  const start = layout.column[index]! * (columnWidth + gap);
  const left = Math.round(start);
  return { left, width: Math.round(start + columnWidth) - left };
}

/**
 * The tiles a window `[from, to)` (px from the band's top) must draw, as a
 * range `[start, end)` of {@link MasonryLayout.byTop}: every tile that may
 * reach into it. Two binary searches along the tops — the first tile starting
 * at or after `from` less the tallest tile, the first starting at or after
 * `to` — never a walk over the band.
 */
export function masonryWindow(
  layout: MasonryLayout,
  from: number,
  to: number,
): { start: number; end: number } {
  const n = layout.byTop.length;
  const start = lowerBound(layout, from - layout.maxTileHeight);
  let end = lowerBound(layout, to);
  // Clamp for an inverted window.
  if (end < start) end = start;
  return { start: Math.min(start, n), end: Math.min(end, n) };
}

/** The first position in `byTop` whose top is >= `value` (`n` when none is). */
function lowerBound(layout: MasonryLayout, value: number): number {
  const { top, byTop } = layout;
  let lo = 0;
  let hi = byTop.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (top[byTop[mid]!]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** A tile's place in a placement's own coordinates ({@link MasonryPlacement.at}). */
export interface PlacedTile {
  column: number;
  top: number;
  height: number;
}

/**
 * A band's tiles placed so that a change to its rows moves none of the tiles
 * the reader sees ({@link placeMasonry}). Tops are kept in the placement's
 * own coordinates, which never re-base: the band is drawn from its highest
 * tile (`origin`), so a row taken at the head grows the band upward instead
 * of pushing every tile down.
 */
export interface MasonryPlacement {
  keys: readonly string[];
  geometry: MasonryGeometry;
  /** Each tile's top in placement coordinates (`layout.top` plus `origin`). */
  at: Float64Array;
  /** The band's top in placement coordinates: its highest tile's top. */
  origin: number;
  layout: MasonryLayout;
  /**
   * The tiles released at the head of a paged read, where they were, kept
   * while pages stand above the band — so a page landing back puts its tiles
   * where they were: exactly, unless an edit in between moved the held tile
   * they stack against (then against it, gapless).
   */
  released: ReadonlyMap<string, PlacedTile>;
  /**
   * How far this placement's edits moved the tiles under the reader, in px
   * (positive: down) — rows taken or lost above the reader's line, which grow
   * or shrink the band above it (with the reader past the band's bottom, a
   * later section: the band's whole change of height). A page released or
   * landing is not counted:
   * the placeholder above the band stands for its room. The band scrolls by
   * it, so the reader stays on what they were looking at. Always 0 when the
   * band's top is on screen: the new rows are shown there instead.
   */
  moved: number;
}

export interface PlaceMasonryOptions {
  /**
   * The reader's line: the scroller's top edge, in px from the band's top as
   * it was last drawn. `<= 0` means the band's top is on screen. `null`:
   * nothing is drawn to read it from (the band not mounted, the page not
   * laid out yet) — so nothing seen to keep; placed as with the top on
   * screen.
   */
  reader: number | null;
  /** Whether pages of the band's read stand released above it. */
  releasedAbove: boolean;
  /**
   * Whether this change released a page above the band (the rows its
   * placeholders above stand for grew): its rows leaving at the head were
   * released, not removed. A row leaving the head otherwise was removed.
   */
  releasing: boolean;
}

/**
 * Places `keys` (the band's rows, in order, with their `aspects`) where
 * `prev` drew the band, moving no tile the reader sees. A tile keeps its
 * column for as long as the band shows it; each column is a stack of its
 * tiles in row order, with no gap inside. On a change:
 *
 * - **Rows at the head** (before every row the band held) are stacked UP
 *   from the columns' tops — each, newest first, onto the column whose top
 *   is lowest, so a gap left at the top fills before any column grows. The
 *   band grows upward; nothing below moves.
 * - **Rows at the tail** go to the shortest column, as a band laid out from
 *   scratch places them.
 * - **A row removed** closes its hole on the side away from the reader: the
 *   column's tiles above it slide down when it was above the reader's line
 *   (entirely), its tiles below it slide up otherwise. Either way no tile at
 *   or below the reader's line moves except those in the removed tile's own
 *   column under it.
 * - **A row new between held rows** goes to the column shortest at its turn,
 *   pushing that column's tiles up when it lands above the reader's line,
 *   down otherwise.
 * - **A page released** above the band (`releasing`, rows leaving before
 *   the first row held) moves nothing: its tiles are remembered where they
 *   were ({@link MasonryPlacement.released}) while pages stand above
 *   (`releasedAbove`) and put back there when it lands.
 * - **Rows reordered** among the held ones (a row whose sort value changed):
 *   the held rows in their longest run of unchanged order stay; each other
 *   one is a row removed from its old place and new at its new one. Rows
 *   reordered as a whole (fewer than half of the held rows keep their
 *   order: a new sort) are laid out from scratch.
 *
 * With the band's top on screen (`reader` <= 0) every tile is under the
 * reader's line, who watches the change: rows at the head show at the top,
 * each into the shortest column, and every column then closes up to the
 * band's top — a column slides down by the rows it took, up into room an
 * earlier change left at its top — so the top is flush (no gap a stack
 * upward would leave). Any other change with the top on screen moves no
 * column but its own. Not while a page lands back or pages stand above:
 * their tiles return exactly where they were. A new geometry (zoom, width)
 * moves every tile anyway: the band is laid out from scratch.
 */
export function placeMasonry(
  prev: MasonryPlacement | null,
  keys: readonly string[],
  aspects: readonly number[],
  geometry: MasonryGeometry,
  { reader, releasedAbove, releasing }: PlaceMasonryOptions,
): MasonryPlacement {
  const heights = tileHeights(aspects, geometry);
  if (prev === null || !sameGeometry(prev.geometry, geometry)) {
    return fresh(keys, heights, geometry);
  }
  const { columns, gap } = geometry;
  const n = keys.length;
  const listed = new Set(keys);
  // The rows that stay where they were: those held in an unchanged order.
  const prevIndex = new Map<string, number>();
  prev.keys.forEach((k, i) => prevIndex.set(k, i));
  const order: number[] = [];
  for (const k of keys) {
    const i = prevIndex.get(k);
    if (i !== undefined) order.push(i);
  }
  const inOrder = longestIncreasing(order);
  if (inOrder.size * 2 < order.length) return fresh(keys, heights, geometry);
  const held = new Set<string>();
  for (const i of inOrder) held.add(prev.keys[i]!);

  let firstHeld = prev.keys.length;
  for (let i = 0; i < prev.keys.length; i++) {
    if (held.has(prev.keys[i]!)) {
      firstHeld = i;
      break;
    }
  }
  const released = new Map<string, PlacedTile>();
  if (releasedAbove) {
    for (const [k, t] of prev.released) if (!listed.has(k)) released.set(k, t);
  }
  // Where each row's tile was, and the room each column's tiles took before
  // this placement: tiles held and removed (a removed tile's room is the hole
  // that closes), and tiles of a page landing back. A page released leaves
  // no room behind: nothing closes over it.
  const before = new Map<string, PlacedTile>();
  const room: PlacedTile[][] = Array.from({ length: columns }, () => []);
  let landed = false;
  // A page landing back is not drawn yet: it is put back against the tiles
  // that are, never the reverse.
  const landing = new Set<PlacedTile>();
  for (let i = 0; i < prev.keys.length; i++) {
    const k = prev.keys[i]!;
    const t: PlacedTile = {
      column: prev.layout.column[i]!,
      top: prev.at[i]!,
      height: prev.layout.height[i]!,
    };
    if (held.has(k)) {
      before.set(k, t);
      room[t.column]!.push(t);
    } else if (releasing && i < firstHeld && !listed.has(k)) {
      released.set(k, t);
    } else {
      room[t.column]!.push(t);
    }
  }
  // A page lands only before every held row (pages of a read are released
  // and land at its head); a released row met further on (its sort value
  // changed) is a row new there, placed as any other.
  for (const k of keys) {
    if (before.has(k)) break;
    const t = prev.released.get(k);
    if (t === undefined) continue;
    landed = true;
    landing.add(t);
    before.set(k, t);
    room[t.column]!.push(t);
  }

  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (!before.has(keys[i]!)) continue;
    if (first < 0) first = i;
    last = i;
  }
  // Nothing held: a new set of rows, laid out from scratch.
  if (first < 0) return fresh(keys, heights, geometry);

  // The band's top had only pages been released or landed: what the
  // placeholder above it accounts for.
  let base = Infinity;
  for (const col of room) {
    col.sort((a, b) => a.top - b.top);
    if (col.length > 0 && col[0]!.top < base) base = col[0]!.top;
  }
  const line =
    reader === null || reader <= 0 ? -Infinity : prev.origin + reader;
  const below = (t: PlacedTile) => t.top + t.height > line;

  const column = new Uint16Array(n);
  const at = new Float64Array(n);

  // The rows from the first held to the last: a held tile keeps its column,
  // a new one goes to the column shortest at its turn.
  const turn = new Array<number>(columns).fill(Infinity);
  for (let i = first; i <= last; i++) {
    const t = before.get(keys[i]!);
    if (t !== undefined && t.top < turn[t.column]!) turn[t.column] = t.top;
  }
  for (let c = 0; c < columns; c++) if (turn[c] === Infinity) turn[c] = base;
  const stacks: number[][] = Array.from({ length: columns }, () => []);
  for (let i = first; i <= last; i++) {
    const t = before.get(keys[i]!);
    let c: number;
    if (t !== undefined) {
      c = t.column;
      turn[c] = t.top + t.height + gap;
    } else {
      c = 0;
      for (let k = 1; k < columns; k++) if (turn[k]! < turn[c]!) c = k;
      turn[c] = turn[c]! + heights[i]! + gap;
    }
    column[i] = c;
    stacks[c]!.push(i);
  }

  // Each column stacked from where the reader's line crossed it: the first
  // drawn tile (held or removed) reaching below the line keeps its top, the
  // tiles after it stack down from there and those before it stack up — a
  // page landing back always among those before (it comes before every held
  // row), against the drawn tiles. A column holding only a landing page puts
  // it back where it was.
  const colTop = new Array<number>(columns);
  const colEnd = new Array<number>(columns);
  for (let c = 0; c < columns; c++) {
    const r = room[c]!;
    const stack = stacks[c]!;
    const drawn = r.filter((t) => !landing.has(t));
    const cross = drawn.find(below);
    const lastRoom =
      drawn.length > 0 ? drawn[drawn.length - 1] : r[r.length - 1];
    const start =
      cross !== undefined
        ? cross.top
        : lastRoom !== undefined
          ? lastRoom.top + lastRoom.height + gap
          : base;
    let lastAbove = -1;
    let firstBelow = -1;
    for (let j = 0; j < stack.length; j++) {
      const t = before.get(keys[stack[j]!]!);
      if (t === undefined) continue;
      if (below(t) && !landing.has(t)) {
        if (firstBelow < 0) firstBelow = j;
      } else lastAbove = j;
    }
    // Above the line: up to the last held tile above it, and the new tiles
    // between it and the first held tile below (they push up, unseen) — or,
    // with no held tile above, the new tiles before a held tile the line
    // crosses (it is on screen: they push up, not it down).
    const crossing =
      firstBelow >= 0 && before.get(keys[stack[firstBelow]!]!)!.top < line;
    const split =
      lastAbove >= 0
        ? firstBelow > lastAbove
          ? firstBelow
          : lastAbove + 1
        : crossing
          ? firstBelow
          : 0;
    let y = start;
    for (let j = split; j < stack.length; j++) {
      const i = stack[j]!;
      at[i] = y;
      y += heights[i]! + gap;
    }
    colEnd[c] = y;
    y = start;
    for (let j = split - 1; j >= 0; j--) {
      const i = stack[j]!;
      at[i] = y - gap - heights[i]!;
      y = at[i]!;
    }
    colTop[c] = y;
  }

  // The band's top on screen and rows new at its head: the reader watches
  // them arrive there, so every column closes up to the band's top under
  // them — a column taking rows slides down by them, one with room at its
  // top (left by edits made while the reader was below) slides up into it —
  // instead of the new rows stacking above the band with gaps beside them.
  // Any other change with the top on screen moves no other column. Not while
  // a page lands back or pages stand above: those tiles go back exactly where
  // they were.
  const flush = first > 0 && line === -Infinity && !releasedAbove && !landed;

  // Rows at the head, newest first. Flushed, each goes to the shortest
  // column (it will start at the top), so the columns stay even; else to the
  // column with the most room above (the lowest top), so a gap left at the
  // top fills before any column grows. The leftmost of a tie; then each
  // column's are stacked up from its top.
  const heads: number[][] = Array.from({ length: columns }, () => []);
  const score = flush
    ? colEnd.map((end, c) => end - colTop[c]!)
    : colTop.map((t) => -t);
  for (let i = 0; i < first; i++) {
    let c = 0;
    for (let k = 1; k < columns; k++) if (score[k]! < score[c]!) c = k;
    heads[c]!.push(i);
    score[c] = score[c]! + heights[i]! + gap;
  }
  for (let c = 0; c < columns; c++) {
    const head = heads[c]!;
    let y = colTop[c]!;
    for (let j = head.length - 1; j >= 0; j--) {
      const i = head[j]!;
      column[i] = c;
      at[i] = y - gap - heights[i]!;
      y = at[i]!;
    }
  }

  if (flush) {
    const head = new Array<number>(columns).fill(Infinity);
    for (let i = 0; i <= last; i++) {
      if (at[i]! < head[column[i]!]!) head[column[i]!] = at[i]!;
    }
    const top = Math.min(...head);
    for (let i = 0; i <= last; i++) at[i] = at[i]! - (head[column[i]!]! - top);
    for (let c = 0; c < columns; c++) {
      colEnd[c] = head[c] === Infinity ? top : colEnd[c]! - (head[c]! - top);
    }
  }

  // Rows at the tail, each to the shortest column.
  for (let i = last + 1; i < n; i++) {
    let c = 0;
    for (let k = 1; k < columns; k++) if (colEnd[k]! < colEnd[c]!) c = k;
    column[i] = c;
    at[i] = colEnd[c]!;
    colEnd[c] = colEnd[c]! + heights[i]! + gap;
  }

  let origin = Infinity;
  for (let i = 0; i < n; i++) if (at[i]! < origin) origin = at[i]!;
  const layout = bandLayout(geometry, column, at, heights, origin);
  // How far the tiles under the reader moved: what the band grew by above
  // its held tiles — and, with the reader past the band's bottom (a later
  // section), what it grew by at its bottom too.
  const prevBottom = prev.origin + prev.layout.totalHeight;
  const moved =
    line === -Infinity
      ? 0
      : base -
        origin +
        (line >= prevBottom ? origin + layout.totalHeight - prevBottom : 0);
  return {
    keys,
    geometry,
    at,
    origin,
    layout,
    released,
    moved,
  };
}

/**
 * The values of the longest strictly increasing subsequence of `xs` (the
 * first such one met), in O(n log n).
 */
function longestIncreasing(xs: readonly number[]): Set<number> {
  const tails: number[] = []; // index into xs of the smallest tail per length
  const parent = new Int32Array(xs.length).fill(-1);
  for (let i = 0; i < xs.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (xs[tails[mid]!]! < xs[i]!) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) parent[i] = tails[lo - 1]!;
    tails[lo] = i;
  }
  const out = new Set<number>();
  for (let i = tails[tails.length - 1] ?? -1; i >= 0; i = parent[i]!) {
    out.add(xs[i]!);
  }
  return out;
}

/** A band laid out from scratch: shortest-column placement from its top. */
function fresh(
  keys: readonly string[],
  heights: Float64Array,
  geometry: MasonryGeometry,
): MasonryPlacement {
  const { column, at } = shortestColumn(heights, geometry);
  return {
    keys,
    geometry,
    at,
    origin: 0,
    layout: bandLayout(geometry, column, at, heights, 0),
    released: new Map(),
    moved: 0,
  };
}
