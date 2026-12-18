import type { ReactNode } from "react";

export interface OwnerAnchoredProps {
  /** Receives the region's box — for a caller that measures what it holds. */
  hostRef?: (el: HTMLDivElement | null) => void;
  /**
   * `true`: the box takes its parent's full height, so content sized to fill
   * (`h-full` — a full-bleed map) has a definite height to resolve against.
   * Default: the box is as tall as its content.
   */
  fill?: boolean;
  children: ReactNode;
}

/**
 * A region of an owned scroller where only the scroll owner anchors: a plain
 * block box with the browser's scroll anchoring off (`overflow-anchor:
 * none`), so the browser never picks an anchor inside it. For content the
 * browser anchors on wrongly — a windowed list's spacers, placeholders and
 * recycled rows (it scrolled by a released page's whole height), or a paging
 * footer (anchored on it, a page landing at the list's end pushed the reader
 * down by its height and loaded the next one). The owner keeps the reader's
 * row there (its anchor walk reads keyed rows inside).
 *
 * The one way to write `overflow-anchor` outside the scroll owner (the
 * `scroll-safety/no-adhoc-overflow-anchor` lint): a block box, since a
 * `display: contents` box draws nothing for the property to apply to.
 * Replaces `KeepAnchorAcross` (stage 3, task-1797538775-gp8lt5), which on an
 * owned scroller already only drew this box.
 */
export function OwnerAnchored({
  hostRef,
  fill,
  children,
}: OwnerAnchoredProps): ReactNode {
  return (
    <div
      ref={hostRef}
      className={fill ? "h-full" : undefined}
      style={{ overflowAnchor: "none" }}
    >
      {children}
    </div>
  );
}
