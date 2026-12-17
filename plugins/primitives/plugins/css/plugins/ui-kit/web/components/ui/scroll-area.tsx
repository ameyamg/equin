import { useCallback, useState, type ComponentProps } from "react";

import { useScrollOwner } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { useResizeObserver } from "@plugins/primitives/plugins/dom/plugins/element-size/web";

import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/lib/utils";

/**
 * A scroller for a dialog's list (version history, quick find, the
 * command palette, Ultimate Guitar's import): one box, sized by the caller's
 * `className` (`max-h-80`, `h-full`, `min-h-0 flex-1`), owned by the scroll
 * owner like every scroller ui-kit draws: what the reader pressed in it does
 * not move.
 *
 * Its scrollbar is the native one in the theme's look: the scrollbar token
 * group's `scrollbar-color`, inherited from the theme scope, as on every
 * `<Scroll>`. Nothing here draws a second look.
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
  const overflows = useOverflows(scroller);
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
      // A Tab stop while it has something to scroll, as base-ui's viewport
      // was: the only way a keyboard reaches a list of text (the arrows,
      // PageDown, Space, Home, End scroll the focused box). Chrome makes such
      // a scroller a Tab stop by itself; Safari never does. A caller's own
      // `tabIndex` (in `props`) wins.
      tabIndex={overflows ? 0 : undefined}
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

/**
 * Whether `el` has more content than its box, on either axis — re-read when
 * the box or any of its element children resizes, or one is added or
 * removed (content growing inside a child grows the child). Text placed
 * straight in the box is not watched: every caller passes elements.
 */
function useOverflows(el: HTMLElement | null): boolean {
  const [overflows, setOverflows] = useState(false);
  useResizeObserver(
    () => (el === null ? null : [el, ...el.children]),
    () => {
      if (el === null) return;
      const next =
        el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth;
      return () => setOverflows(next);
    },
    { deps: [el] },
  );
  return overflows;
}

export { ScrollArea };
