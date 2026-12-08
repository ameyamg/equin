import { useState } from "react";
import type { MouseEvent } from "react";
import {
  closeWhenHoldDrags,
  isFingerContextMenu,
} from "@plugins/primitives/plugins/dom/plugins/gestures/web";

/**
 * Long-press opens a ui-kit `Tooltip`. Nothing hovers on touch, so a tooltip
 * would otherwise never show there; a long-press is a `contextmenu` from a
 * finger (`primitives/dom/gestures`), and on a tooltipped control it shows
 * the control's name instead — claimed (`preventDefault`, so the release's
 * click is eaten and the control is not pressed) and kept from a menu
 * further up (`stopPropagation`). A handler of the element's own that took
 * the press first (`defaultPrevented`) keeps it.
 *
 * The open state is controlled and mirrors base-ui's own (hover, focus, its
 * dismissals), so a mouse sees no change. A tap elsewhere (base-ui's
 * outside press) closes a long-press tooltip, and so does a draggable
 * control's hold moving on into its drag (gestures' `closeWhenHoldDrags`). Spread `root` on the `Tooltip`
 * and `trigger` on its `TooltipTrigger`.
 */
export function useLongPressOpen() {
  const [open, setOpen] = useState(false);
  const [pressed, setPressed] = useState(false);
  return {
    root: {
      open: open || pressed,
      onOpenChange: (next: boolean) => {
        setOpen(next);
        if (!next) setPressed(false);
      },
    },
    trigger: {
      onContextMenu: (e: MouseEvent) => {
        if (e.defaultPrevented || !isFingerContextMenu(e.nativeEvent)) return;
        e.preventDefault();
        e.stopPropagation();
        setPressed(true);
        // On a draggable control (a tab chip) the hold's pick-up shows it;
        // moving on into the drag hides it again.
        closeWhenHoldDrags(() => setPressed(false));
      },
    },
  };
}
