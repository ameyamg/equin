import type { ReactElement } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Halo } from "@plugins/primitives/plugins/css/plugins/halo/web";

/**
 * The swipe divider's line, the whole content of its `Placed` (both surfaces —
 * the fitted and the zoomed compare — draw the same one): the `Placed` takes
 * the halo's width (the 2px line plus its 1px edge each side) and is centred
 * on the split by its own `-50%` shift. Over the full-size images the
 * line is white with a dark hairline on its two long sides, so it reads on any
 * picture; that hairline is a halo the line owns, never a ring overflowing it.
 * Fixed white / black, not theme tokens: it sits over an arbitrary picture.
 */
export function DividerLine({
  full,
  dragging,
}: {
  full: boolean;
  dragging: boolean;
}): ReactElement {
  return (
    <Halo
      spread={1}
      shape="vertical-line"
      ringClassName={cn(full ? "outline-black/25" : "outline-transparent")}
    >
      <span
        className={cn(
          "w-0.5",
          full ? "bg-white" : dragging ? "bg-primary" : "bg-foreground",
        )}
      />
    </Halo>
  );
}
