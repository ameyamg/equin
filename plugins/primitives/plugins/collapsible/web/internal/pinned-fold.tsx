import { useState, type ReactNode } from "react";
import {
  Sticky,
  type StickyProps,
} from "@plugins/primitives/plugins/css/plugins/sticky/web";
import { PIN_HEAD_ATTR } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { FoldMotion, type FoldMotionProps } from "./collapsible";
import { FoldSwap, type FoldSwapProps } from "./fold-swap";

/**
 * The body folds away under the head (a `FoldMotion`), or — given `closed`,
 * what stands for it folded (a folded message's files row) — swaps with it
 * on one clock (a `FoldSwap`).
 */
type PinnedBody =
  | (Omit<FoldMotionProps, "children"> & { closed?: undefined })
  | (Omit<FoldSwapProps, "children" | "closed"> & {
      closed: NonNullable<ReactNode> | null;
    });

export type PinnedFoldProps = PinnedBody & PinnedFoldOwn;

interface PinnedFoldOwn {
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
 * Its job is layout only. The head stays pinned until the fold-away has RUN
 * (`FoldMotion.onClosed`), never only while `open`: un-pinned in the commit
 * that starts the fold, a head pinned over a long body jumped to its place
 * in the flow — the top of its body, far above the viewport. It keeps
 * nothing on screen itself: on an owned scroller what the reader pressed
 * (this head) does not move, by the scroll owner's rule; the head is marked
 * `PIN_HEAD_ATTR` so a press on it partly above the scroller's top lands
 * where it is about to pin. On a scroller not owned yet, the old hold hangs
 * from it (rollout, `startFold`'s `unownedHold`, task-1797374169-4kx109).
 */
export function PinnedFold(props: PinnedFoldProps): ReactNode {
  const { head, pin, open, onClosed } = props;
  // Pinned while open, and until the fold-away has run.
  const [pinned, setPinned] = useState(open);
  if (open && !pinned) setPinned(true);
  const closedRan = () => {
    setPinned(false);
    onClosed?.();
  };
  let body: ReactNode;
  if (props.closed === undefined) {
    const { head: _h, pin: _p, onClosed: _c, children, ...fold } = props;
    body = (
      <FoldMotion {...fold} onClosed={closedRan}>
        {children}
      </FoldMotion>
    );
  } else {
    const { head: _h, pin: _p, onClosed: _c, children, ...swap } = props;
    body = (
      <FoldSwap {...swap} onClosed={closedRan}>
        {children}
      </FoldSwap>
    );
  }
  return (
    <>
      {/* Marked pinned or not: a press on a folded head partly above the
          scroller's top reveals it where it is about to pin, in one step
          (auto-scroll's scroll owner). */}
      <Sticky {...pin} active={pinned} {...{ [PIN_HEAD_ATTR]: "" }}>
        {head}
      </Sticky>
      {body}
    </>
  );
}
