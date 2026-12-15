import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import type { LinkGestureProps } from "@plugins/primitives/plugins/link-gesture/web";
import {
  useActivationStop,
  useFocusSequence,
  type FocusStopProps,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/web";
import type {
  Movement,
  StopActivation,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import { useState } from "react";

/**
 * An activating item's element half, spread on the `Row` that draws it (or
 * handed to whichever element is the item's control): the focus stop
 * (`stop`: one tab stop for the whole DataView, the arrows, Home / End,
 * Enter / Space) and the click's link gestures, from the ONE activation.
 */
export interface DataViewRowStop extends Partial<LinkGestureProps> {
  stop: FocusStopProps;
}

/**
 * The one way a DataView view makes an item activatable: `activation` is the
 * host's per-row answer (`DataViewRenderProps.rowActivation(row)`, a sealed
 * `StopActivation` — a view has no `Activation` of the row's to spread
 * itself), handed straight through — `undefined` and all — or an activation
 * of the view's own (a fold row's toggle). An item that activates is a stop
 * of the DataView's focus group (the host's `FocusGroup`, around band and
 * body) and takes the click's gestures; one that does not gets `null`: no
 * stop, no click, so a `Row` stays a plain element that may hold controls.
 *
 * The stop and the click cannot come apart: a view can no longer draw a
 * clickable item the arrow keys skip, nor a focusable one Enter does
 * nothing on. `key` is the item's row key — the key its section's sequence
 * and its window name it by.
 */
export function useDataViewRowStop(
  key: string,
  activation: StopActivation | Activation | undefined,
): DataViewRowStop | null {
  const { stop, gestures } = useActivationStop(key, { activate: activation });
  if (activation === undefined) return null;
  return { stop, ...gestures };
}

/**
 * The props an item's own element takes from its `useDataViewRowStop` — the
 * stop, the click's gestures and `role="button"` — for a view drawing a plain
 * element (a card, a tile) rather than a `Row`. Nothing for an item that does
 * not activate: a plain container, not a button that does nothing.
 */
export function rowStopElementProps(
  rowStop: DataViewRowStop | null,
): Partial<FocusStopProps & LinkGestureProps> & { role?: "button" } {
  if (rowStop === null) return {};
  const { stop, ...gestures } = rowStop;
  return { role: "button", ...gestures, ...stop };
}

/**
 * A section's item stops as ONE run of the DataView's focus walk, in the order
 * the view draws them — items its window has not mounted included (the
 * window's reveal mounts them). `keys` keep their identity while unchanged,
 * so a view re-render (a selection, a hover) re-reads no walk. `movement`:
 * the run's own (a masonry's layout rects), else its group's.
 */
export function useDataViewSectionStops(
  keys: readonly string[],
  movement?: Movement,
): void {
  const [held, setHeld] = useState(keys);
  const same = held === keys || sameKeys(held, keys);
  if (!same) setHeld(keys);
  useFocusSequence({ keys: same ? held : keys, movement });
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
