import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  FocusGroup,
  useFocusField,
  useFocusReveal,
  useFocusSequence,
  useFocusStop,
  OutsideFocusGroup,
  useTabStopKey,
  type FocusGroupProps,
  type FocusSequenceOptions,
  type FocusStopOptions,
  type FocusStopProps,
} from "./internal/focus-group";
export { useJoinedRef } from "./internal/use-joined-ref";

export default {
  description:
    "Arrow-key movement between focusable items, owned once: <FocusGroup movement? preferred?> (no element of its own; a group inside another joins it as a segment — one walk, one tab stop) and useFocusStop(key, { activate?, open? }) → the props that make an element focusable AND carry its keys (roving tabIndex, arrows / Home / End along the walk, Enter / Space; keys from a control inside the stop left alone; Escape never handled; outside a group, a group of one). useFocusSequence({ keys, movement?, onKey?, onFocusMove? }) gives a segment's model order (unmounted stops reachable), useFocusReveal({ has, reveal, element }) lets a window mount a stop a key moves to (VirtualRows registers it and keeps the tab stop's row mounted), useFocusField() lets ↓ enter from a search field and ↑ return, useTabStopKey() reads the tab stop without re-rendering. A focus move re-renders two stops.",
  contributions: [],
} satisfies PluginDefinition;
