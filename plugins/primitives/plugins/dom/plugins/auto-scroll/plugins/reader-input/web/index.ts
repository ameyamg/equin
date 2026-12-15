import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  listenForReaderInput,
  READER_SETTLE_MS,
  type ReaderInput,
} from "./reader-input";

export default {
  description:
    "The one definition of \"the reader acted on this scroller\": listenForReaderInput(scope, onInput) reports a gesture (wheel, touchstart, touchmove), a press (pointerdown — the scrollbar's target is the scroller itself) and its release, a scroll key not typed into an editable (focus in scope or on the body), find (⌘F / Ctrl+F, page-wide) and, beside them, an edit (a key or beforeinput on an editable inside the scope — the reader working there, not a scroll, which only a pending reload restore acts on); READER_SETTLE_MS is how long after input a scroll is still the reader's. A leaf with no imports, so auto-scroll and its resize-anchor child (imported by ui-kit) share it without the cycle auto-scroll → ui-kit.",
  contributions: [],
} satisfies PluginDefinition;
