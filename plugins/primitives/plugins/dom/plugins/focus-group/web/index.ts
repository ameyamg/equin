import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  FocusFallback,
  FocusGroup,
  useFocusField,
  useFocusReveal,
  useFocusSequence,
  useFocusStop,
  OutsideFocusGroup,
  useTabStopKey,
  useActivationStop,
  type ActivationStop,
  type FocusGroupProps,
  type FocusSequenceOptions,
  type FocusStopOptions,
  type FocusStopProps,
} from "./internal/focus-group";
export { useJoinedRef } from "./internal/use-joined-ref";
export {
  runStopActivation,
  stopActivation,
  stopActivationHref,
} from "./internal/stop-activation";

export default {
  description:
    "Arrow-key movement between focusable items, owned once: <FocusGroup movement? preferred?> (no element of its own; a group inside another joins it as a segment — one walk, one tab stop) and useFocusStop(key, { activate?, open? }) → the props that make an element focusable AND carry its keys (roving tabIndex, arrows / Home / End along the walk, Enter / Space; keys from a control inside the stop left alone; Escape never handled; outside a group, a group of one). useFocusSequence({ keys, movement?, onKey?, onFocusMove? }) gives a segment's model order (unmounted stops reachable), useFocusReveal({ has, reveal, element }) lets a window mount a stop a key moves to (VirtualRows registers it and keeps the tab stop's row mounted), useFocusField() lets ↓ enter from a search field and ↑ return, useTabStopKey() reads the tab stop without re-rendering. When the focused stop leaves (unmounts, hidden, inert) and focus falls to the page, the group puts it back: where the segment says the stop now is (useFocusSequence lostTo — a tree row under a folded parent), else the nearest <FocusFallback focus> (a section header), else the neighbouring stop. stopActivation(activation) seals an activation a host hands its items, so they draw it only as a stop (useActivationStop: the stop and the click's link gestures together) or run it from a path that draws nothing (runStopActivation, stopActivationHref). A focus move re-renders two stops.",
  contributions: [],
} satisfies PluginDefinition;
