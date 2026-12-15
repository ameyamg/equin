import * as React from "react";
import { FocusBoundary } from "@plugins/primitives/plugins/dom/plugins/focus-group/plugins/boundary/web";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useHoldDragDismiss } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/components/hold-drag-dismiss";
import { MenuSurfaceProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/theme/menu-surface";
import { usePortalForwardedAttrs } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/components/portal-forward";
import { usePopupOpenMirror } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/components/popup-open-mirror";
import {
  OverlayPanel,
  type OverlayPanelSurface,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web/components/overlay-panel";
import {
  SHEET_SCRIM,
  SheetHostProvider,
  closeVia,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web/components/sheet-form";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/lib/utils";
import { useElementSize } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { useReserveBottom } from "@plugins/primitives/plugins/dom/plugins/viewport-insets/web";
import { usePortalContainer } from "@plugins/primitives/plugins/overlay/plugins/portal-host/web";

/** How a `BottomSheet`'s body meets its edges (see its `layout`). */
export type BottomSheetLayout = "flow" | "fill" | "dialog";

const SHEET_LAYOUT_SURFACE = {
  flow: "popover",
  fill: "bare",
  dialog: "dialog",
} as const satisfies Record<BottomSheetLayout, OverlayPanelSurface>;

/**
 * A sheet risen from the bottom edge — the phone's panel. The same sheet
 * every popover, menu, listbox and dialog turns into on a phone (they do it
 * by themselves, see `sheet-form.tsx`); use this one directly for a panel
 * that is part of the app and has no anchor: the ⋯ button's actions, a
 * side panel's phone form (Sonata's Song sections, the Places card).
 *
 * - **Chrome:** the whole width, its top corners rounded, a grabber strip
 *   on top (the drag that dismisses it, by finger), at most 85% of the room
 *   above the on-screen keyboard, its bottom clear of the home bar. The body
 *   scrolls (`OverlayPanel`); a `header` / `footer` stays pinned.
 * - **`modal` (default):** a scrim under it; a tap there, Escape or the
 *   drag closes it, and focus is held inside. `modal={false}` is a panel
 *   the page stays live behind: no scrim, a press outside does not close
 *   it, focus is free — only the drag, Escape or the content's own Close.
 */
export function BottomSheet({
  open,
  onOpenChange,
  title,
  modal = true,
  finalFocus,
  header,
  footer,
  layout = "flow",
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sheet's accessible name (a visible title goes in `header`). */
  title: string;
  modal?: boolean;
  /** Where focus goes when the sheet closes. */
  finalFocus?: DialogPrimitive.Popup.Props["finalFocus"];
  /** Pinned under the grabber, its rule running the sheet's width. */
  header?: React.ReactNode;
  /** Pinned at the foot. */
  footer?: React.ReactNode;
  /**
   * How the body meets the sheet's edges, by what the content is; default
   * `flow`.
   *
   * - `flow`: loose content on the theme's popover inset.
   * - `fill`: one child that is a complete surface or runs edge to edge (a
   *   list with its own gutter, a pane): no inset.
   * - `dialog`: the sheet stands in for a dialog (a list of actions, a
   *   form): the dialog's inset.
   */
  layout?: BottomSheetLayout;
  /** Plain override class landing LAST on the sheet. */
  className?: string;
  children: React.ReactNode;
}) {
  const { onOpenChange: handleOpenChange, isOpen } = usePopupOpenMirror({
    open,
    onOpenChange,
  });
  const actionsRef = React.useRef<DialogPrimitive.Root.Actions | null>(null);
  // A long-press menu gives way when its hold becomes a drag.
  useHoldDragDismiss(isOpen, () => closeVia(actionsRef));
  const sheetHost = React.useMemo(
    () => ({ open: isOpen, close: () => closeVia(actionsRef) }),
    [isOpen],
  );
  // A panel the page stays live behind stands on the bottom edge like part of
  // the page: it reserves its height there, so a control floating over the
  // edge (the phone action button) rests above it rather than over its top.
  // A modal sheet covers the page (and the button) with its scrim instead.
  const [measureRef, height] = useElementSize((s) => s.height);
  useReserveBottom("surface", !modal && open ? Math.ceil(height) : 0);
  const forwarded = usePortalForwardedAttrs();
  const container = usePortalContainer();
  return (
    <SheetHostProvider value={sheetHost}>
      <DialogPrimitive.Root
        data-slot="bottom-sheet"
        open={open}
        onOpenChange={handleOpenChange}
        actionsRef={actionsRef}
        modal={modal}
        disablePointerDismissal={!modal}
      >
        <MenuSurfaceProvider value={false}>
          <DialogPrimitive.Portal container={container}>
            <FocusBoundary>
            {modal && (
              <DialogPrimitive.Backdrop
                {...forwarded}
                className={SHEET_SCRIM}
              />
            )}
            <DialogPrimitive.Popup
              ref={measureRef}
              data-slot="bottom-sheet-content"
              {...forwarded}
              {...(finalFocus === undefined ? {} : { finalFocus })}
              // A panel the page stays live behind does not take the focus
              // when it opens (a tapped pin opens the Places card: its first
              // field must not raise the keyboard).
              {...(modal ? {} : { initialFocus: false })}
              render={
                <OverlayPanel
                  sheet="popup"
                  surface={SHEET_LAYOUT_SURFACE[layout]}
                  header={header}
                  footer={footer}
                  className={cn(
                    "fixed inset-x-0 bottom-(--keyboard-inset)",
                    className,
                  )}
                >
                  <DialogPrimitive.Title className="sr-only">
                    {title}
                  </DialogPrimitive.Title>
                  {children}
                </OverlayPanel>
              }
            />
            </FocusBoundary>
          </DialogPrimitive.Portal>
        </MenuSurfaceProvider>
      </DialogPrimitive.Root>
    </SheetHostProvider>
  );
}
