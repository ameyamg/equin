import { useState, type ReactNode } from "react";
import {
  Sticky,
  type StickyProps,
} from "@plugins/primitives/plugins/css/plugins/sticky/web";
import { PIN_HEAD_ATTR } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { FoldMotion, type FoldMotionProps } from "./collapsible";

export interface PinnedFoldProps extends Omit<FoldMotionProps, "children"> {
  /**
   * The line the body hangs from (a message's header, an open row): pinned
   * to the scroller's edge while the body is open — its body scrolling under
   * it — AND while the body folds away, so the head stays where the reader
   * clicked it until the fold has landed.
   */
  head: ReactNode;
  /** How the head pins (`mask`, `layer`, an offset `style`…). Whether it
   *  pins is this fold's to say: no `active`. */
  pin?: Omit<StickyProps, "active" | "children">;
  /** The body, folding under the head. */
  children: ReactNode;
}

/**
 * A head pinned over the body it folds: `<Sticky>` then `<FoldMotion>`,
 * siblings in the caller's flow (no box of its own — the caller's box is the
 * head's sticky containing block).
 *
 * The head stays pinned until the fold-away has RUN (`FoldMotion.onClosed`),
 * never only while `open`. Un-pinned in the commit that starts the fold, a
 * head pinned over a long body jumped to its place in the flow — the top of
 * its body, far above the viewport — so the fold's hold found its anchor off
 * screen and let the browser's anchoring move the view through the fold
 * (Mail: folding a message from its pinned header scrolled the thread for
 * the length of the fold). Pinned through it, the head is the fold's anchor
 * (`FoldMotion` anchors on the element before its box): its section folds
 * away under it and the scroller follows it, so it lands in the flow where
 * it was pinned.
 */
export function PinnedFold({
  head,
  pin,
  open,
  onClosed,
  children,
  ...fold
}: PinnedFoldProps): ReactNode {
  // Pinned while open, and until the fold-away has run.
  const [pinned, setPinned] = useState(open);
  if (open && !pinned) setPinned(true);
  return (
    <>
      {/* Marked pinned or not: a press on a folded head partly above the
          scroller's top reveals it where it is about to pin, in one step
          (auto-scroll's scroll owner). */}
      <Sticky {...pin} active={pinned} {...{ [PIN_HEAD_ATTR]: "" }}>
        {head}
      </Sticky>
      <FoldMotion
        {...fold}
        open={open}
        onClosed={() => {
          setPinned(false);
          onClosed?.();
        }}
      >
        {children}
      </FoldMotion>
    </>
  );
}
