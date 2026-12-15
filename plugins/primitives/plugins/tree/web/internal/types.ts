import type { KeyResult } from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import type { KeyboardEvent } from "react";
import type { Rank } from "@plugins/primitives/plugins/rank/core";

export type TreeItem = {
  id: string;
  parentId: string | null;
  rank: Rank;
  expanded: boolean;
};

/**
 * The tree as a segment of a focus group (`useFocusSequence`): its stops in
 * paint order (every row, every "Load more" line), the row Tab lands on, and
 * its own keys before the walk's.
 */
export type TreeFocus = {
  keys: readonly string[];
  preferred: string | undefined;
  /**
   * `drawn`: the line keys the renderer draws, in its order (`TreeProvider
   * drawn`) — a selection extended or selected whole by key follows it, and
   * focus is never sent to a line left out.
   */
  onKey: (
    e: KeyboardEvent<HTMLElement>,
    at: string,
    drawn: readonly string[] | undefined,
  ) => KeyResult;
  onFocusMove: (key: string) => void;
  /** The rows a row that left is now behind, nearest first: its ancestors
   *  (`useFocusSequence`'s `lostTo`). */
  lostTo: (key: string) => readonly string[];
};
