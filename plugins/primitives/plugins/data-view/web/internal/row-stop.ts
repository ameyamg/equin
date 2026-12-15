import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import {
  activationProps,
  type LinkGestureProps,
} from "@plugins/primitives/plugins/link-gesture/web";
import {
  useFocusStop,
  type FocusStopProps,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/web";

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
 * host's per-row answer (`DataViewRenderProps.rowActivation(row)`), handed
 * straight through — `undefined` and all. An item that activates is a stop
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
  activation: Activation | undefined,
): DataViewRowStop | null {
  const stop = useFocusStop(key, { activate: activation });
  if (activation === undefined) return null;
  return { stop, ...activationProps(activation) };
}
