import type { ReactNode } from "react";
import type { Gesture } from "@plugins/primitives/plugins/link-gesture/core";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";

/**
 * One result of a {@link TopSearchResults} section: a row of the panel.
 * `onPick` runs on a click or ↵ on the row; the panel then closes and the
 * field lets go of focus, unless `keepsOpen` (a recent search, which only
 * fills the field).
 */
export interface TopSearchItem {
  /** Stable within the panel (React key, the row's option id). */
  key: string;
  /** What leads the row: a thumbnail, an avatar, a glyph. */
  lead: ReactNode;
  /** The row's name, with its matched text marked (`Highlight`). */
  title: ReactNode;
  /** One quiet line under the title. */
  meta?: ReactNode;
  /** Controls shown on the active row only, before its hint (Play next…). */
  actions?: ReactNode;
  /** What ↵ does, shown on the active row with the ↵ key ("Play", "Open"). */
  hint: string;
  /** `gesture`: how it was picked (⌥ keeps what is on screen), for a
   *  `LinkTarget`'s `open`. */
  onPick: (gesture: Gesture) => void;
  keepsOpen?: boolean;
  /**
   * `compact`: a one-line row with a small glyph (a recent search, Show all).
   * `current`: the row's thing is the one playing / open (its title in the
   * accent). `faded`: a row whose thing is broken (dimmed, struck through).
   */
  look?: "compact" | "current" | "faded";
}

/** A run of rows under one heading (`label`, its `count` when more than one),
 *  or, `ruled`, under a hairline (the closing Show all). */
export interface TopSearchSection {
  key: string;
  label?: string;
  count?: number;
  ruled?: boolean;
  items: readonly TopSearchItem[];
}

/** The panel's answer once known: its sections; with no row at all, `empty`
 *  stands in their place. */
export interface TopSearchFound {
  sections: readonly TopSearchSection[];
  empty?: ReactNode;
}

/**
 * What the panel holds, as a read: not known yet (the panel says so, never
 * an empty list), failed (the panel draws the failure), or found.
 */
export type TopSearchResults = ResourceResult<TopSearchFound>;
