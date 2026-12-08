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
  top: Float64Array;
  height: Float64Array;
  /** The band's height, in px: its tallest column, without a trailing gap. */
  totalHeight: number;
  /** The tallest tile: how far above a window a tile may start and still
   *  reach into it. */
  maxTileHeight: number;
  /** Each column's bottom before the first tile (the gap included), as handed
   *  in — `null` for a band starting flush. */
  seed: readonly number[] | null;
}

/** A tile's height over its width, clamped to what a masonry draws. */
export function clampAspect(aspect: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0) return 1;
  return Math.min(MAX_ASPECT, Math.max(1 / MAX_ASPECT, aspect));
}

/**
 * Shortest-column placement: each tile in turn goes to the column whose
 * bottom is highest (the leftmost of a tie), so the columns stay as even as
 * the tiles allow. Every tile's top is therefore the lowest column bottom at
 * its turn, which only ever grows: **tops never decrease in tile order**. The
 * window cut ({@link masonryWindow}) and a paged read's placeholders (the sum
 * of the released tiles' advances is exactly the first survivor's top) both
 * rest on that.
 *
 * `aspects` are each tile's height over width ({@link clampAspect}); in the
 * `dense` and `sheet` stages every tile is square. `seed` is each column's
 * starting bottom (a band continuing a layout whose head was released,
 * {@link seedAfter}); of another column count it is ignored.
 */
export function layoutMasonry(
  aspects: readonly number[],
  geometry: MasonryGeometry,
  seed: readonly number[] | null = null,
): MasonryLayout {
  const n = aspects.length;
  const { columns, columnWidth, gap, stage } = geometry;
  const usable = seed !== null && seed.length === columns ? seed : null;
  const bottoms = usable ? [...usable] : new Array<number>(columns).fill(0);
  const column = new Uint16Array(n);
  const top = new Float64Array(n);
  const height = new Float64Array(n);
  let maxTileHeight = 0;
  const square = stage !== "full";
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let k = 1; k < columns; k++) if (bottoms[k]! < bottoms[c]!) c = k;
    // Whole px: every top is then an exact sum, so a layout continued from
    // released tiles' bottoms (`seedAfter`) puts each survivor exactly where
    // it was — a fractional height drifts by a rounding step.
    const h = Math.round(
      square ? columnWidth : columnWidth * clampAspect(aspects[i]!),
    );
    column[i] = c;
    top[i] = bottoms[c]!;
    height[i] = h;
    bottoms[c] = bottoms[c]! + h + gap;
    if (h > maxTileHeight) maxTileHeight = h;
  }
  let tallest = 0;
  for (const b of bottoms) if (b > tallest) tallest = b;
  return {
    geometry,
    column,
    top,
    height,
    totalHeight: n === 0 && usable === null ? 0 : Math.max(0, tallest - gap),
    maxTileHeight,
    seed: usable,
  };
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
 * The tiles a window `[from, to)` (px from the band's top) must draw, as an
 * index range `[start, end)` in tile order: every tile that may reach into
 * it. Since tops never decrease, it is two binary searches — the first tile
 * starting at or after `from` less the tallest tile, the first starting
 * after `to` — never a walk over the band.
 */
export function masonryWindow(
  layout: MasonryLayout,
  from: number,
  to: number,
): { start: number; end: number } {
  const { top } = layout;
  const n = top.length;
  const start = lowerBound(top, from - layout.maxTileHeight);
  let end = lowerBound(top, to);
  // Tiles starting exactly at `to` are outside; `lowerBound` stops before
  // them already. Clamp for an inverted window.
  if (end < start) end = start;
  return { start: Math.min(start, n), end: Math.min(end, n) };
}

/** The first index whose top is >= `value` (`n` when none is). */
function lowerBound(top: Float64Array, value: number): number {
  let lo = 0;
  let hi = top.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (top[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The seed a band continues with once the tiles before `first` were released
 * from its head: each column's bottom after the released tiles, measured from
 * the first survivor's top — so every survivor keeps its column and its
 * place, under a placeholder exactly as tall as that top (the released tiles'
 * advances sum to it, tops never decreasing). Every value is >= 0 for the
 * same reason. `null` when `first` is the band's head (nothing released).
 */
export function seedAfter(
  layout: MasonryLayout,
  first: number,
): number[] | null {
  if (first <= 0 || first >= layout.top.length) return null;
  return seedsAt(layout, [first]).get(first)!;
}

/**
 * {@link seedAfter} for several heads in one pass: for each index, the seed a
 * band starting at that tile continues with. Kept for tiles being released,
 * so a page landing back while an earlier one is still released continues
 * the same layout (its head is no longer in the band).
 */
export function seedsAt(
  layout: MasonryLayout,
  indices: readonly number[],
): Map<number, number[]> {
  const wanted = new Set(indices);
  const out = new Map<number, number[]>();
  if (wanted.size === 0) return out;
  const last = Math.max(...wanted);
  const { columns, gap } = layout.geometry;
  const bottoms = layout.seed
    ? [...layout.seed]
    : new Array<number>(columns).fill(0);
  for (let i = 0; i <= last && i < layout.top.length; i++) {
    if (wanted.has(i)) {
      const shift = layout.top[i]!;
      out.set(
        i,
        bottoms.map((b) => Math.max(0, b - shift)),
      );
    }
    const c = layout.column[i]!;
    bottoms[c] = layout.top[i]! + layout.height[i]! + gap;
  }
  return out;
}
