import { useContext, type MouseEvent } from "react";
import { useIsTouch } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import {
  holdOwnerProps,
  isFingerContextMenu,
  isHeldPickUp,
  type HoldOwnerProps,
} from "@plugins/primitives/plugins/dom/plugins/gestures/web";
import { MultiSelectContext } from "./multi-select-context";

/** The handlers an item's own element wears for {@link useTouchSelection}. */
export type TouchSelectionProps = HoldOwnerProps & {
  onContextMenu?: (e: MouseEvent) => void;
  onClickCapture?: (e: MouseEvent) => void;
  /** Present while the item is selected on touch: the host paints its
   *  highlight off it (`data-touch-selected:` — no box is drawn on touch). */
  "data-touch-selected"?: "";
};

/** Whether the event happened in the element's own DOM — not in a portal
 *  (a popover, the selection bar's relayed actions) opened from inside it,
 *  whose React events still bubble through the item. */
function inOwnDom(e: MouseEvent): boolean {
  return (
    e.target instanceof Node &&
    e.currentTarget instanceof Node &&
    e.currentTarget.contains(e.target)
  );
}

/**
 * Selection mode on touch, for one item of a `MultiSelectProvider`: there is
 * no hover to reveal a checkbox, so a finger enters the selection by holding
 * an item (a long-press — gestures' contextmenu), and while anything is
 * selected a tap toggles the item it lands on instead of opening it. Clearing
 * the selection (the bar's ✕, Escape) leaves the mode.
 *
 * Spread the result on the item's own element — the whole row, so the press
 * and the tap land anywhere on it. Off touch it is `{}`: a mouse selects
 * through the hover-revealed box.
 *
 * A long-press another handler inside the item already claimed (a cell's own
 * context menu, `preventDefault`) is left to it.
 *
 * **The hold is the selection's at rest, the drag's in selection mode.** Out
 * of selection mode the item owns its hold (gestures' `holdOwnerProps`), so a
 * draggable item (manual order, a tree's reorder) does not start its 250ms
 * touch drag under the 450ms long-press. In selection mode a tap selects, the
 * hold is free, and the same hold picks the item up to reorder it — a hold
 * let go in place still selects (on the release, not at the pick-up).
 *
 * `id: null` — the item is not selectable (a list drawn without a selection):
 * `{}`, and no provider is needed. Otherwise one must be above.
 */
export function useTouchSelection(id: string | null): TouchSelectionProps {
  const touch = useIsTouch();
  const ctx = useContext(MultiSelectContext);
  if (id === null) return {};
  if (ctx === null)
    throw new Error(
      "useTouchSelection(id) must be used inside <MultiSelectProvider>",
    );
  if (!touch) return {};
  const { state, dispatch } = ctx;
  const active = state.isActive;
  const selected = state.selectedIds.has(id);
  return {
    ...holdOwnerProps(!active),
    "data-touch-selected": selected ? "" : undefined,
    onContextMenu: (e) => {
      if (
        e.defaultPrevented ||
        !isFingerContextMenu(e.nativeEvent) ||
        !inOwnDom(e)
      )
        return;
      // A draggable row's hold in selection mode, the finger still down: it
      // may yet become a drag, which must not leave the row selected. Not
      // taken (and kept from the row's menu): the same hold let go in place
      // brings its contextmenu again, and that one selects.
      if (isHeldPickUp(e.nativeEvent)) {
        e.stopPropagation();
        return;
      }
      // Claimed: the gestures primitive then eats the release's click.
      e.preventDefault();
      e.stopPropagation();
      if (!selected) dispatch({ type: "TOGGLE", id, shiftKey: false });
    },
    onClickCapture: active
      ? (e) => {
          if (!inOwnDom(e)) return;
          e.preventDefault();
          e.stopPropagation();
          dispatch({ type: "TOGGLE", id, shiftKey: false });
        }
      : undefined,
  };
}

/**
 * Whether an item's selection box is drawn: off touch only (revealed by
 * hover there). On touch a row is selected the Android way — a long-press
 * ({@link useTouchSelection}), the selected rows highlighted
 * (`data-touch-selected`), no box at all.
 */
export function useSelectionBoxShown(): boolean {
  return !useIsTouch();
}
