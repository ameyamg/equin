import type { ReactNode } from "react";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";

/** The drawing's height: several screens at any window height. */
const DRAWING_PX = 4000;
/** One label every BAND_PX, so a screenshot shows where the offset is. */
const BAND_PX = 250;

/**
 * An owned scroller whose content gives its owner nothing to anchor on: the
 * one child is out of the flow (absolutely positioned, a drawing laid over a
 * page), so the anchor walk passes it over. Scrolled and settled, the owner
 * holds the offset it has (`held`, the scroller marked
 * `data-scroll-unanchored`) — it never falls back to the top and writes 0.
 * Drives `dom/auto-scroll/e2e/anchor-invariant.ts`'s `unanchored-settle`.
 *
 * The scroller is `[data-unanchored-scroller]`.
 */
export default function UnanchoredExhibit(): ReactNode {
  return (
    <Scroll own className="relative h-dvh" data-unanchored-scroller="">
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: DRAWING_PX,
          background:
            "repeating-linear-gradient(var(--muted) 0 1px, transparent 1px 250px)",
        }}
      >
        {Array.from({ length: DRAWING_PX / BAND_PX }, (_, i) => (
          <div
            key={i}
            style={{ position: "absolute", top: i * BAND_PX + 8, left: 16 }}
          >
            <Text variant="label">{i * BAND_PX} px</Text>
          </div>
        ))}
      </div>
    </Scroll>
  );
}
