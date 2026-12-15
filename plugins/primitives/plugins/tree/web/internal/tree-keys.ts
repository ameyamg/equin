import type { KeyResult } from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import type { KeyboardEvent } from "react";
import {
  extendTarget,
  isMoreLineId,
  nextRowSelection,
  treeKeyMove,
  type ExpandChange,
  type FlatTreeLine,
  type LazyChildren,
  type RowSelectionGesture,
  type RowSelectionState,
} from "../../core";
import type { TreeItem } from "./types";

/** A Finder-style row selection over the painted rows (`TreeModelArgs.rowSelection`). */
export type TreeRowSelection = {
  state: RowSelectionState;
  onChange: (next: RowSelectionState) => void;
};

/** What the tree's keys read, as they are when a key lands. */
export type TreeKeyContext<T extends TreeItem> = {
  flat: readonly FlatTreeLine<T>[];
  orderedIds: readonly string[];
  lazyChildren: LazyChildren<T> | undefined;
  setExpanded: (changes: readonly ExpandChange[]) => void | Promise<void>;
  selectionFollowsFocus: boolean;
  rowSelection: TreeRowSelection | undefined;
  /** The row's select, as a move by key makes it (`selectByKey`). */
  selectByKey: (id: string) => void;
  onOpen: ((id: string) => void) | undefined;
};

/** Apply one gesture to the row selection, writing only a change. */
export function reselect(
  selection: TreeRowSelection | undefined,
  gesture: RowSelectionGesture,
  orderedIds: readonly string[],
): void {
  if (!selection) return;
  const next = nextRowSelection(selection.state, gesture, orderedIds);
  if (next !== selection.state) selection.onChange(next);
}

function plain(e: KeyboardEvent): boolean {
  return !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey;
}

/**
 * A key on one of the tree's stops, before the focus group's walk sees it
 * (`useFocusSequence`'s `onKey`): ← / → open, close and step in or out
 * (`treeKeyMove`), F2 opens; with a row selection, Shift+↑/↓ extends it from
 * the focused row, ⌘/Ctrl+A selects every painted row and Escape clears it
 * (never prevented — the group ignores Escape's answer). ↑/↓/Home/End are the
 * walk's; Enter / Space the stop's own.
 */
export function treeOnKey<T extends TreeItem>(
  e: KeyboardEvent<HTMLElement>,
  at: string,
  ctx: TreeKeyContext<T>,
): KeyResult {
  const row = !isMoreLineId(at);
  const selection = ctx.rowSelection;
  if (selection) {
    if (e.key === "Escape") {
      if (selection.state.selected.size > 0)
        reselect(selection, { kind: "clear" }, ctx.orderedIds);
      return { kind: "pass" };
    }
    if (e.key === "a" && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
      reselect(selection, { kind: "all" }, ctx.orderedIds);
      return { kind: "handled" };
    }
    if (
      row &&
      e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      (e.key === "ArrowDown" || e.key === "ArrowUp")
    ) {
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const target = extendTarget(ctx.orderedIds, at, delta);
      if (target === null) return { kind: "handled" };
      // Focus moves, `onSelect` does not run: the anchor stays the primary row.
      reselect(selection, { kind: "extend", from: at, delta }, ctx.orderedIds);
      return { kind: "focus", key: target };
    }
  }
  if (!plain(e)) return { kind: "pass" };
  if (e.key === "F2") {
    if (!row || ctx.onOpen === undefined) return { kind: "pass" };
    ctx.onOpen(at);
    return { kind: "handled" };
  }
  const move = treeKeyMove(e.key, at, ctx.flat, ctx.lazyChildren);
  if (move.kind === "none") return { kind: "pass" };
  if (move.kind === "expand") {
    void ctx.setExpanded([{ id: move.id, expanded: move.expanded }]);
    return { kind: "handled" };
  }
  // A "Load more" line takes focus, never the selection: it is no row.
  if (ctx.selectionFollowsFocus && move.line === "node")
    ctx.selectByKey(move.id);
  return { kind: "focus", key: move.id };
}
