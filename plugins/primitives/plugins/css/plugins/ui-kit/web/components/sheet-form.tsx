import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";
import { useIsPhone } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import {
  useSwipe,
  type UseSwipeOptions,
} from "@plugins/primitives/plugins/dom/plugins/gestures/web";
import { useClaimBack } from "@plugins/primitives/plugins/pane/plugins/back-claim/web";
import { VIEWPORT_INSETS_CLASS } from "@plugins/primitives/plugins/dom/plugins/viewport-insets/core";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/lib/utils";

/**
 * How a floating surface draws on a phone (`useIsPhone`: a real phone's
 * window, or a tab in Mobile view):
 *
 * - `sheet` (the default) — a bottom sheet: full width, risen from the bottom
 *   edge over a scrim, a grabber on top that a finger drags down to dismiss,
 *   clear of the home bar and lifted by the on-screen keyboard.
 * - `anchored` — beside its anchor, as on a desktop. Only for a panel that
 *   must stay attached to what the user is doing: suggestions under a field
 *   that keeps the focus (a sheet's scrim would cover the field being typed
 *   in).
 *
 * The form is the primitive's decision, not the caller's: `PopoverContent`,
 * `DropdownMenuContent`, `SelectContent` and `DialogContent` turn into a
 * sheet by themselves, so no app branches on the phone.
 */
export type PhoneForm = "sheet" | "anchored";

/**
 * What the grabber of a sheet-form surface needs from the root that owns the
 * popup's state: whether it is open (a reopened sheet starts where it rests,
 * whatever the last drag left) and how to close it (a drag past the
 * threshold). Provided by `Popover`, `DropdownMenu`, `Select`, `Dialog` and
 * `BottomSheet` around their content.
 */
interface SheetHost {
  readonly open: boolean;
  close(): void;
}

/** A surface's host, and the host of the surface it was opened from. */
interface SheetHostChain {
  readonly host: SheetHost;
  readonly parent: SheetHostChain | null;
}

const SheetHostContext = createContext<SheetHostChain | null>(null);

/**
 * Provides `value` as the host of the surface rendered inside — linked to the
 * surface around it (React context crosses the portal), so
 * `useCloseFloatingStack` closes the whole stack.
 */
export function SheetHostProvider({
  value,
  children,
}: {
  value: SheetHost;
  children?: ReactNode;
}) {
  const parent = useContext(SheetHostContext);
  const chain = useMemo(() => ({ host: value, parent }), [value, parent]);
  return (
    <SheetHostContext.Provider value={chain}>
      {children}
    </SheetHostContext.Provider>
  );
}

/**
 * Closes every floating surface the caller sits in: the innermost popover,
 * menu, select, dialog or sheet, and each one it was opened from. For an
 * action that starts something the surfaces would sit over — a tour, a
 * dialog of its own — wherever it is drawn: the ? menu's "Replay the tour" is
 * a popover on the desktop toolbar and, on a phone, a sheet over the ⋯'s
 * More sheet, and both must go. Nothing to close outside any surface.
 */
export function useCloseFloatingStack(): () => void {
  const chain = useContext(SheetHostContext);
  return useCallback(() => {
    for (let at = chain; at !== null; at = at.parent) at.host.close();
  }, [chain]);
}

/** Whether a surface asking for `phone` draws as a sheet here. */
export function useSheetForm(phone: PhoneForm = "sheet"): boolean {
  const isPhone = useIsPhone();
  return isPhone && phone === "sheet";
}

/**
 * The scrim under a sheet-form popup: a tap on it is an outside press, which
 * closes the popup. The same fade as `Sheet`'s and `Dialog`'s, in the phone
 * sheet's own deeper backdrop (`sheet-scrim`, not a desktop dialog's faint
 * `scrim`), so every sheet on a phone dims the page alike.
 */
export const SHEET_SCRIM =
  "fixed inset-0 z-popover bg-sheet-scrim transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0";

/**
 * A base-ui positioner pinned to the bottom edge, its full width, sitting on
 * the on-screen keyboard's top edge. Floating UI writes the positioner's
 * coordinates as inline styles (`top` / `left`, or `right` / `bottom` with an
 * adaptive origin), so the pin is `!important`: the positioner keeps running
 * (base-ui's popups need it) and its answer is overruled.
 */
export const SHEET_POSITIONER = cn(
  VIEWPORT_INSETS_CLASS,
  "fixed! inset-x-0! top-auto! bottom-(--keyboard-inset)! transform-none!",
);

/**
 * The element a drag moves: the sheet itself (its popup, or its panel).
 * Named for the move, not "sheet", so no other sheet-like box claims it.
 */
const SHEET_ATTR = "data-sheet-mover";

/** Stamps the element a sheet's drag moves. */
export const sheetMover = { [SHEET_ATTR]: "" } as const;

/**
 * Where the finger holds the sheet (a whole `translate`, `0 <px>`), written
 * per touch move on the sheet itself and read by its own `sheet-motion`
 * (app.css) — so it reaches nothing below: a write restyles the sheet box,
 * not the list inside it.
 */
const sheetDrag = defineScriptVar({ name: "--sheet-drag", reach: "self" });

function sheetOf(el: Element | null): HTMLElement | null {
  return el?.closest<HTMLElement>(`[${SHEET_ATTR}]`) ?? null;
}

/** Back to rest: no drag offset, no leftover transition. */
function clearDrag(sheet: HTMLElement | null): void {
  if (!sheet) return;
  sheetDrag.clear(sheet);
  sheet.style.removeProperty("transition");
}

/** Springs a dragged sheet back to its place. */
function settle(sheet: HTMLElement | null): void {
  if (!sheet) return;
  sheet.style.setProperty("transition", "translate 200ms ease-out");
  sheetDrag.clear(sheet);
}

/**
 * The sticky top strip of a sheet-form surface: the grabber (a 38×5 pill),
 * then the surface's header when it has one — ONE sticky box, so the header
 * never slides under the grabber. It bleeds up through the panel's block
 * padding and across its inline padding (`rail-band`; on the menu part
 * `part-at-edge-text`), so the strip is the
 * sheet's whole top edge.
 *
 * The whole strip drags the sheet down (`useSwipe`, measured against the
 * sheet: it closes past 30% of the sheet's height or on a flick); the body
 * below keeps its own vertical scroll, and drags the sheet down too where
 * what is under the finger is scrolled to its top (`afterScroll`). Released short, the sheet springs
 * back; past the threshold it closes from where the finger let go
 * (`sheet-exit` starts from the resting `--sheet-drag`) — and springs back
 * if its root refuses the close (a held popover). A touch gesture: a mouse
 * closes a sheet by its scrim, Escape or a close button. Back (Android's
 * system Back, the browser's) closes the open sheet too (`back-claim`).
 */
export function SheetTop({
  header,
  surface,
  className,
}: {
  header?: ReactNode;
  /** The panel is the menu part (`OverlayPanel surface`): the strip reads the
   *  edge protocol, not the rail. */
  surface?: "menu" | "listbox";
  className?: string;
}) {
  const host = useContext(SheetHostContext)?.host ?? null;
  if (host === null)
    throw new Error(
      "SheetTop: a sheet's top strip outside a SheetHostProvider — its root (Popover, DropdownMenu, DropdownMenuSub, Select, Dialog, BottomSheet) provides the host its drag closes",
    );
  const ref = useRef<HTMLDivElement>(null);
  const { open } = host;
  // An open sheet takes the next Back (Android's, the browser's): it closes
  // rather than the page navigating away under it. Every sheet-form surface
  // draws this strip, so every one claims it.
  useClaimBack(open, () => host.close());
  // A sheet reopened (a kept-mounted popover) rests in place, whatever the
  // drag that closed it left on it.
  useLayoutEffect(() => {
    if (open) clearDrag(sheetOf(ref.current));
  }, [open]);
  // The panel below the strip drags it too, once what is under the finger
  // is scrolled to its top (a list scrolled down scrolls back up first).
  const panelRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    panelRef.current =
      ref.current?.closest<HTMLElement>("[data-overlay-panel]") ?? null;
    if (panelRef.current === null)
      throw new Error("SheetTop: a sheet's top strip outside an OverlayPanel");
  }, []);
  const drag: UseSwipeOptions = {
    axis: "y",
    measure: () => sheetOf(ref.current),
    onMove(offset) {
      const sheet = sheetOf(ref.current);
      if (!sheet) return;
      sheet.style.removeProperty("transition");
      // Up is not a direction a sheet goes: it holds at its place.
      sheetDrag.set(sheet, `0 ${Math.max(0, offset)}px`);
    },
    onSwipe(direction) {
      const sheet = sheetOf(ref.current);
      if (direction !== "down") {
        settle(sheet);
        return;
      }
      host.close();
      // A close the root refused (a held popover, an owner keeping it open)
      // leaves the sheet open: it springs back rather than stay half down.
      requestAnimationFrame(() => {
        if (sheet?.hasAttribute("data-open")) settle(sheet);
      });
    },
    onCancel: () => settle(sheetOf(ref.current)),
  };
  useSwipe(ref, drag);
  useSwipe(panelRef, { ...drag, afterScroll: true });
  return (
    <div
      ref={ref}
      data-slot="sheet-top"
      className={cn(
        // Pinned at the panel's true top edge, through its block padding
        // (`pin-overlay-top`), and bled up through it (`mt-overlay-edge`).
        "sticky z-raised touch-none pin-overlay-top mt-overlay-edge bg-popover",
        surface !== undefined ? "part-at-edge-text" : "rail-band",
        // The header's room below it (`my-overlay-header`; its top half is
        // the strip's own bleed, said again).
        header != null && "my-overlay-header border-b pb-sm",
        className,
      )}
    >
      <div aria-hidden className="grid h-6 place-items-center">
        <div className="h-[5px] w-[38px] rounded-full bg-border" />
      </div>
      {header != null && (
        <div className={surface !== undefined ? undefined : "rail-band-region"}>
          {header}
        </div>
      )}
    </div>
  );
}

/**
 * A root's imperative close, loudly: a sheet's drag that reaches a root not
 * mounted yet is a wiring bug, never a no-op.
 */
export function closeVia(actionsRef: {
  readonly current: { close(): void } | null;
}): void {
  const actions = actionsRef.current;
  if (actions === null)
    throw new Error("sheet close: the root's actionsRef is not attached");
  actions.close();
}
