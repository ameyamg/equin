import { useCallback, useState, type ComponentProps } from "react";

import { useScrollOwner } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";

import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/lib/utils";

/**
 * A scroller for a dialog's list (version history, quick find, the
 * command palette, Ultimate Guitar's import): one box, sized by the caller's
 * `className` (`max-h-80`, `h-full`, `min-h-0 flex-1`), with the browser's
 * own scrollbar — and owned by the scroll owner, like every scroller ui-kit
 * draws: what the reader pressed in it does not move.
 *
 * It was base-ui's ScrollArea: a viewport with a scrollbar drawn beside it,
 * whose thumb wrote the viewport's offset from outside it — input the owner
 * cannot hear as the reader's, so an owned viewport put every thumb drag
 * back. A native scrollbar is pressed on the scroller itself
 * (task-1797538702-36e1fl).
 */
function ScrollArea({ className, ref, ...props }: ComponentProps<"div">) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  useScrollOwner(scroller);
  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      setScroller(el);
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );
  return (
    <div
      ref={setRefs}
      data-slot="scroll-area"
      className={cn(
        // Both axes, as base-ui's viewport did: a wide table or image in
        // version history's preview scrolls sideways.
        "relative part-reset overflow-auto",
        className,
      )}
      {...props}
    />
  );
}

export { ScrollArea };
