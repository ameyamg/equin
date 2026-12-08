import type { ReactNode } from "react";
import type { MasonryStage } from "./layout";

/** What a host's {@link MasonryViewOptions.renderTile} is told about the tile it draws. */
export interface MasonryTileContext {
  /** The view's zoom: the column width asked for, in px. */
  zoom: number;
  /** How tiles are drawn at that zoom (`full` / `dense` / `sheet`). */
  stage: MasonryStage;
  /** The tile's box, in px — already reserved; the picture fills it. */
  width: number;
  height: number;
}

/**
 * Per-view options of the masonry view (`viewOptions.masonry`, merged under
 * the view instance's own config options).
 */
export interface MasonryViewOptions {
  /**
   * The zoom: each column's width, in px, from 70 to 480 (default 230).
   * Written by the view itself (the Thumbnail size setting, ⌘-scroll, pinch)
   * into the view instance's config row, so every view keeps its own.
   */
  zoom?: number;
  /**
   * The fields holding each row's picture size — numbers, in any unit, read
   * through the fields' `value`. A tile's aspect ratio is `height / width`, so
   * it reserves its box before the picture loads. A row whose size is missing
   * (or a view declaring none) draws a square tile. Field ids, not
   * accessors, so a config-authored view can name them too.
   */
  size?: { width: string; height: string };
  /**
   * Draws a tile's picture in place of the default (the row's cover filling
   * the tile, its caption on hover). The tile around it stays the view's: its
   * box and place, activation, selection ring and item actions — a host
   * changes what a tile shows, never which affordances it has.
   */
  renderTile?: (row: unknown, ctx: MasonryTileContext) => ReactNode;
}
