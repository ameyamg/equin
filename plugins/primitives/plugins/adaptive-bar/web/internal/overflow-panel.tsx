import { useEffect, useState, type ReactElement } from "react";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  useFloating,
} from "@floating-ui/react-dom";
import { OverlayPanel } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { ViewportOverlay } from "@plugins/primitives/plugins/css/plugins/viewport-overlay/web";
import type { PortalForwardedAttrs } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { useResizeObserver } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { useScrollOwner } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import "./overflow-sheet.css";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/** The sheet's measured top: `.adaptive-bar-sheet` caps its own height with it. */
const sheetTopVar = defineScriptVar({ name: "--sheet-top", reach: "self" });

export interface OverflowPanelProps {
  open: boolean;
  /**
   * Set when the panel is a sheet (a site's menu): the row it hangs from — its
   * bottom edge is the sheet's top, its content edges the rows' inline inset —
   * or `null` while that row has not mounted (the sheet then stays shut).
   * `undefined`: the panel hangs off the trigger, as wide as its contents.
   */
  sheet: HTMLElement | null | undefined;
  /** The `⋯` trigger the panel positions against. */
  anchor: HTMLElement | null;
  /** Accessible name for the panel — the bar's own label. */
  label: string;
  /** Receives the dock: the one element relocated containers are moved into. */
  dockRef: (el: HTMLElement | null) => void;
  /**
   * The bar's REGION attributes (theme scope, sub-theme included). The panel is
   * body-portaled and its overlay would carry only the popup bag, but a parked
   * occupant is still part of the bar's region — and it stamps only what
   * differs from these, so the panel must carry the rest.
   *
   * Stamped on the overlay ROOT, outside the panel — never on the dock inside
   * it. A theme-scope root resets every surface colour role to the canvas's,
   * so a scope stamped inside the panel undid the panel's own: in Mist every
   * parked row hovered to `--muted`, which IS the popover's colour. Scope
   * outside, surface inside — the order every other popup has.
   */
  regionAttrs: PortalForwardedAttrs;
  /**
   * The bar's POPUP attributes — what a popover opened from the bar would wear:
   * the enclosing APP theme scope, without a region-only sub-theme. Stamped on
   * the overlay root, with the region's on a box inside it, so the two nest as
   * they do on the page: the app scope's colours, then the sub-theme's sizes
   * over them. A sub-theme sets no colours, so the region attributes alone (a
   * sub-theme scope standing where the app scope should be) left the panel in
   * the default palette — grey rows on a grey panel under a blue site.
   */
  popupAttrs: PortalForwardedAttrs;
  /**
   * Whether an occupant parked in the panel has a popup of its own open (a
   * popover its button opened). That popup is the innermost layer: it owns Esc
   * and outside presses until it closes, so the panel never dismisses under it
   * — dismissing would hide the popup's trigger and strand it unanchored.
   */
  hasOpenChildPopup: () => boolean;
  onDismiss: () => void;
}

/**
 * The overflow panel — **always mounted, never unmounted, closed only in CSS**.
 *
 * This is the constraint everything else in the file bends to. The panel holds
 * the LIVE DOM of relocated widgets: a Web Audio volume control, a jog wheel
 * mid-fling, a slider whose `aria-valuenow` is the user's actual setting.
 * `Popover` and `DropdownMenu` both unmount their content on close, which would
 * destroy the dock and orphan every container hanging off it — the single
 * instance this primitive exists to preserve would die every time the panel
 * closed. So "closed" is `display: none` + `inert` + `aria-hidden`, and the
 * dock's identity outlives every open/close cycle.
 *
 * `inert` is not decoration either: without it a parked `role="slider"` stays
 * focusable and Tab drops the user into an invisible control.
 *
 * The surface is a plain **dialog** and nothing about it is derived from its
 * occupants. A `role="menu"` was the obvious-looking alternative and is wrong
 * twice over: menu content unmounts on close (above), and inside a menu the
 * roving tabindex and typeahead own the arrow keys a relocated slider needs.
 * Here Tab reaches the widget, arrows reach the slider, Esc closes — and
 * because it is the same instance, the drag physics come along untouched. The
 * honest cost is that the panel has no typeahead and no arrow-key roving.
 *
 * It composes the same three pieces `floating-surface` does — `ViewportOverlay`
 * + `OverlayPanel` + Floating UI — rather than reusing `FloatingSurface`
 * itself, which returns `null` when closed and would therefore reintroduce
 * exactly the unmount this design cannot have.
 */
export function OverflowPanel(props: OverflowPanelProps): ReactElement {
  return props.sheet === undefined ? (
    <FitPanel {...props} />
  ) : (
    <SheetPanel {...props} sheet={props.sheet} />
  );
}

function FitPanel({
  open,
  anchor,
  label,
  dockRef,
  regionAttrs,
  popupAttrs,
  hasOpenChildPopup,
  onDismiss,
}: OverflowPanelProps): ReactElement {
  const [floatingEl, setFloatingEl] = useState<HTMLElement | null>(null);

  const { floatingStyles, isPositioned } = useFloating({
    open,
    strategy: "fixed",
    placement: "bottom-end",
    // `autoUpdate` keeps the panel on its trigger through scroll and resize.
    // A resize NEVER closes the panel — the user opened it, and the bar
    // re-fitting underneath is not a reason to take it away.
    //
    // Only while OPEN: the panel is always mounted (above), so an unconditional
    // `autoUpdate` would watch the anchor and reposition a `display: none`
    // panel on every layout shift of the page for as long as the bar lives.
    // Opening flips this on, which re-runs Floating UI's mount effect and
    // `autoUpdate` positions the panel at once.
    whileElementsMounted: open ? autoUpdate : undefined,
    // The anchor is handed over only while open, for the same reason: with
    // both elements set and no `whileElementsMounted`, Floating UI still
    // positions once on mount — one async state update, so one commit, per
    // closed panel. A sidebar of collapsed rows is one panel per row.
    elements: {
      reference: open ? anchor : null,
      floating: floatingEl,
    },
    middleware: [offset(4), flip({ padding: 9 }), shift({ padding: 8 })],
  });

  useDismiss({
    open,
    inside: (target) =>
      floatingEl?.contains(target) === true ||
      anchor?.contains(target) === true,
    hasOpenChildPopup,
    onDismiss,
  });

  return (
    <ViewportOverlay
      layer="popover"
      // The overlay itself is always painted and always click-through; only the
      // panel inside it takes pointers, and only while open.
      className="pointer-events-none"
      aria-hidden={!open}
      {...popupAttrs}
    >
      {/* The region's scope inside the app's, outside the panel surface — see
          `popupAttrs`. A `display: contents` box: it scopes, it lays nothing
          out. It stamps only what DIFFERS from the overlay root's: a repeated
          `data-color-scheme` beside a sub-theme scope would re-root the
          scheme's default palette there (a sub-theme defines no colours), the
          very thing the nesting is for. */}
      <div className="contents" {...attrsBeyond(regionAttrs, popupAttrs)}>
      <OverlayPanel
        ref={setFloatingEl}
        role="dialog"
        aria-label={label}
        // Positioning is an inline style, so it is the only `fixed` in the tree
        // and invisible to `layout/no-adhoc-layout` (which scans classNames).
        // `display: none` rides along for the same reason — and because a
        // className toggle would be a second thing that could disagree with
        // `inert`.
        style={{ ...floatingStyles, display: open ? undefined : "none" }}
        inert={!open}
        aria-hidden={!open}
          // The menu part's inset around the relocated widgets, which are no
          // menu rows: no text indent, no rail.
          surface="listbox"
        // Invisible until placed. Closed, the panel has no reference, so its
        // styles sit at the viewport origin; opening shows it in that same
        // commit, and Floating UI's first measurement lands a commit later —
        // the panel would flash top-left for a frame. Same guard as
        // `floating-surface`: hidden until positioned, and it fades in.
        data-positioned={isPositioned ? "" : undefined}
        className="pointer-events-auto transition-opacity not-data-[positioned]:opacity-0"
      >
        <Stack ref={dockRef} gap="2xs" align="stretch" />
      </OverlayPanel>
      </div>
    </ViewportOverlay>
  );
}

/** Where a sheet sits: under its row, its rows inset to the row's content edges. */
interface SheetPlace {
  top: number;
  insetStart: number;
  insetEnd: number;
}

/**
 * The sheet form: a site's menu. It hangs from the bottom edge of its row
 * across the whole window, over a scrim that dims the rest of the page — a
 * press on it closes the sheet and goes no further, so a tap meant to close
 * the menu never lands on a link under it. The scrim also takes the wheel and
 * the touch scroll, so the page under an open menu stays where it is.
 *
 * Its rows line up with the row's own content: the sheet spans the window but
 * pads by the row's content edges, so a page name sits under the wordmark.
 * Both are measured from the row while open (and again whenever it or the
 * window resizes), never assumed.
 *
 * Always mounted like the fit panel (the dock holds live occupants); closed
 * is `display: none` + `inert`, which also restarts the way-in animations of
 * whatever the dock holds each time it opens.
 */
function SheetPanel({
  open,
  sheet,
  anchor,
  label,
  dockRef,
  regionAttrs,
  popupAttrs,
  hasOpenChildPopup,
  onDismiss,
}: OverflowPanelProps & { sheet: HTMLElement | null }): ReactElement {
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  // The sheet scrolls its rows (a capped height): owned by the scroll owner,
  // as every popup body is.
  useScrollOwner(panelEl);
  const [place, setPlace] = useState<SheetPlace | null>(null);
  const shown = open && sheet !== null;

  // Measured while open, and again whenever the row resizes (the window's
  // width is the row's): before paint, so the sheet never shows a frame at
  // the old place.
  useResizeObserver(
    () => (shown ? sheet : null),
    () => {
      if (!shown || sheet === null) return;
      const box = sheet.getBoundingClientRect();
      const style = getComputedStyle(sheet);
      // The layout viewport's width (scrollbar excluded): one box nothing in
      // the page resizes, and it has no fractional read.
      // eslint-disable-next-line element-size/no-rounded-width-in-measure -- the viewport, not a box this measure's decision moves
      const viewport = document.documentElement.clientWidth;
      setPlace({
        top: box.bottom,
        insetStart: box.left + parseFloat(style.paddingLeft),
        insetEnd: viewport - box.right + parseFloat(style.paddingRight),
      });
    },
    { deps: [shown, sheet], beforePaint: true },
  );

  useDismiss({
    open: shown,
    // The scrim is not "inside", but a press on it is the scrim's own to
    // handle (its click closes): dismissing on the press would take the scrim
    // away under the finger, and the click would land on the page below.
    inside: (target) =>
      panelEl?.contains(target) === true ||
      anchor?.contains(target) === true ||
      (target instanceof Element &&
        target.closest("[data-adaptive-bar-sheet-scrim]") !== null),
    hasOpenChildPopup,
    onDismiss,
  });

  return (
    <ViewportOverlay
      layer="popover"
      className="pointer-events-none"
      aria-hidden={!shown}
      {...popupAttrs}
    >
      <div className="contents" {...attrsBeyond(regionAttrs, popupAttrs)}>
        {shown && place !== null && (
          <div
            data-adaptive-bar-sheet-scrim=""
            aria-hidden
            className="adaptive-bar-sheet-scrim"
            style={{ top: place.top }}
            onClick={() => {
              if (!hasOpenChildPopup()) onDismiss();
            }}
          />
        )}
        <div
          ref={setPanelEl}
          role="dialog"
          aria-label={label}
          inert={!shown}
          aria-hidden={!shown}
          className="adaptive-bar-sheet"
          // Measured geometry, inline; `display: none` rides with it for the
          // same reason as the fit panel's (one switch, agreeing with `inert`).
          style={{
            display: shown && place !== null ? undefined : "none",
            top: place?.top,
            paddingInlineStart: place?.insetStart,
            paddingInlineEnd: place?.insetEnd,
            ...sheetTopVar.style(`${place?.top ?? 0}px`),
          }}
        >
          <div ref={dockRef} className="adaptive-bar-sheet-dock" />
        </div>
      </div>
    </ViewportOverlay>
  );
}

/**
 * Esc and outside-press close, for both forms of the panel.
 */
function useDismiss({
  open,
  inside,
  hasOpenChildPopup,
  onDismiss,
}: {
  open: boolean;
  inside: (target: Node) => boolean;
  hasOpenChildPopup: () => boolean;
  onDismiss: () => void;
}): void {
  const insideRef = useLatestRef(inside);
  // Esc and outside-press close. Both are document-level and capture-phase so
  // they still fire for a press that lands inside a relocated widget's own
  // popover, which lives in the top layer above everything — and that is why
  // both first defer to an open child popup: it is the innermost layer, so the
  // press or Esc is its to handle (it closes itself), and the panel only
  // dismisses on the NEXT one. Read at event time: the popup's open state lives
  // in the bar's ledger, not in React state this effect could depend on.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === "Escape" && !hasOpenChildPopup()) onDismiss();
    }
    function onPointerDown(e: PointerEvent): void {
      const target = e.target as Node | null;
      if (target === null) return;
      if (hasOpenChildPopup()) return;
      if (insideRef.current(target)) return;
      onDismiss();
    }
    // eslint-disable-next-line shortcuts/no-window-key-listener -- listens only while this panel is open; capture-phase on the document so Escape still reaches it from a relocated widget's own top-layer popover, and any outside press closes it.
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open, onDismiss, hasOpenChildPopup, insideRef]);
}

/** The attributes of `inner` that `outer` does not already carry, as is. */
function attrsBeyond(
  inner: PortalForwardedAttrs,
  outer: PortalForwardedAttrs,
): PortalForwardedAttrs {
  return Object.fromEntries(
    Object.entries(inner).filter(([name, value]) => outer[name] !== value),
  );
}
