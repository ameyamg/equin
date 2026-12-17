import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  announceFrameInput,
  createReaderWindow,
  DRAG_PX,
  inputUnheardIn,
  listenForFrameInput,
  listenForReaderInput,
  pressCanScroll,
  READER_SETTLE_MS,
  type FrameInput,
  type ReaderInput,
  type ReaderWindow,
} from "./reader-input";

export default {
  description:
    "The one definition of \"the reader acted on this scroller\": listenForReaderInput(scope, onInput) reports a gesture (wheel, touchstart, touchmove — or input inside a frame of the scope, which only the frame's document hears: announceFrameInput(frame, input), called by the frame primitive with the wheel's deltas or the touch's place, and heard as itself through listenForFrameInput (the wasted-scroll bounce); inputUnheardIn(scope) says a frame in the scope is under the pointer or focused, so a scroll now may be the reader's with no input seen), a press (pointerdown — the scrollbar's target is the scroller itself; pressCanScroll says whether it scrolls before it drags), its drag (the held pointer past DRAG_PX) and its release, a scroll key not typed into an editable (focus in scope or on the body), find (⌘F / Ctrl+F, page-wide) and, beside them, an edit (a key or beforeinput on an editable inside the scope — the reader working there, not a scroll, which only a pending reload restore acts on); createReaderWindow is whether a scroll now is the reader's: open from input (or their scroll) until READER_SETTLE_MS has passed AND a rendering update has run after it — a frame boundary, never a wall-clock bound between an input and its own scroll event (WebKit delivers that event at the next rendering update, however late). A leaf with no imports, so auto-scroll and its resize-anchor child (imported by ui-kit) share it without the cycle auto-scroll → ui-kit.",
  contributions: [],
} satisfies PluginDefinition;
