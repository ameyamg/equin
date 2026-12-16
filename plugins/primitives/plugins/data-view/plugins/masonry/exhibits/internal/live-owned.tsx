import type { ReactNode } from "react";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import MasonryLiveExhibit from "./live";

/**
 * The live gallery (`masonry/live`) in a scroller the scroll owner owns
 * (`<Scroll own>`), as a pane owning its scroller draws it: the band is the
 * owner's region and writes nothing itself — the owner keeps the reader's
 * tile, drawn or not (data-view plan task 8). Drives `e2e/live-inserts.ts
 * --exhibit masonry/live-owned`.
 */
export default function MasonryLiveOwnedExhibit(): ReactNode {
  return (
    <Scroll own className="h-dvh">
      <MasonryLiveExhibit />
    </Scroll>
  );
}
