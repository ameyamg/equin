import type { ElementDescriptor, UiContextInFrame } from "../../core";

/**
 * Frames whose document can pick for itself.
 *
 * The element picker hit-tests the page it runs in, and a frame on another
 * origin (a prototype on the content host) is a wall to it: it can only ever
 * pick the `<iframe>` element. A frame whose document cooperates — the frame
 * primitive's `ContentFrame`, over its agent's channel — registers here, and
 * while the picker is armed it starts a pick session in every registered
 * frame: the frame's document reports what is under the pointer, and the
 * picker draws it and builds the token. The picker never names a frame kind;
 * the frame never names the picker.
 *
 * Keyed by the frame ELEMENT (the thing on screen), so a frame that loads a
 * new document re-registers under the same key.
 */

/** Stamped on a registered frame: the picker leaves its pointer live (every
 *  other frame takes no pointer while picking, and is picked as an element). */
export const PICKABLE_FRAME_ATTR = "data-ui-pickable-frame";

/** What a frame under the pointer shows, in THIS page's viewport px. */
export interface FramePickHover {
  rect: DOMRect;
  target: ElementDescriptor;
}

export interface FramePickHandlers {
  /** The element under the pointer inside the frame — null when there is
   *  none, the pointer left the frame, or `mod` is held. */
  onHover(hover: FramePickHover | null): void;
  /** A click picked an element inside the frame. */
  onPick(inner: UiContextInFrame): void;
  /** Escape pressed while the frame held the keyboard. */
  onCancel(): void;
}

export interface PickableFrame {
  /** Start picking in the frame's document; the returned function stops it.
   *  `mod` is the modifier that passes a click through to the content. */
  start(handlers: FramePickHandlers, mod: "meta" | "ctrl"): () => void;
}

const frames = new Map<HTMLIFrameElement, PickableFrame>();
const watchers = new Set<() => void>();

function changed(): void {
  for (const w of watchers) w();
}

/** Register `frame` as pickable while its document can answer. Returns the
 *  unregister; a stale one (the frame re-registered since) does nothing. */
export function registerPickableFrame(
  frame: HTMLIFrameElement,
  pickable: PickableFrame,
): () => void {
  frames.set(frame, pickable);
  frame.setAttribute(PICKABLE_FRAME_ATTR, "");
  changed();
  return () => {
    if (frames.get(frame) !== pickable) return;
    frames.delete(frame);
    frame.removeAttribute(PICKABLE_FRAME_ATTR);
    changed();
  };
}

/** The frames registered now. */
export function pickableFrames(): ReadonlyMap<
  HTMLIFrameElement,
  PickableFrame
> {
  return frames;
}

/** Calls `onChange` whenever a frame registers or unregisters. */
export function watchPickableFrames(onChange: () => void): () => void {
  watchers.add(onChange);
  return () => watchers.delete(onChange);
}
