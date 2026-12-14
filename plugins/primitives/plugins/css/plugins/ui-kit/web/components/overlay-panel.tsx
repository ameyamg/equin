import { useCallback, useRef } from "react";
import type * as React from "react";

import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/lib/utils";
import { SURFACE_LEVELS } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/theme/surface";
import {
  POPOVER_WIDTH,
  POPOVER_PADDING,
  POPOVER_MAX_HEIGHT,
  type PopoverWidth,
  type PopoverPadding,
  type PopoverMaxHeight,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web/theme/popover-width";
import { SingleLineProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/theme/single-line";
import { SidewaysScrollProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/theme/sideways-scroll";
import { scopeSelectAllKeyDown } from "@plugins/primitives/plugins/select-scope/web";
import { useRailGuard } from "@plugins/primitives/plugins/css/plugins/rail/web";
import { OverlayBoundary } from "@plugins/primitives/plugins/overlay/plugins/overlay-boundary/web";
import { PopupSurface } from "@plugins/primitives/plugins/overlay/plugins/popup-open/web";
import { ActionFormShield } from "@plugins/primitives/plugins/action-presentation/plugins/action-form/web";
import { useScrollFade } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/components/use-scroll-fade";
import type { Passthrough } from "@plugins/primitives/plugins/passthrough/core";
import { IconScopeProvider } from "@plugins/ui/plugins/icons/web";
import { usePortalThemeScope } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/components/portal-theme-scope";
import { useSizeMotion } from "@plugins/primitives/plugins/css/plugins/motion/web";
import { VIEWPORT_INSETS_CLASS } from "@plugins/primitives/plugins/dom/plugins/viewport-insets/core";
import {
  SheetTop,
  sheetMover,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web/components/sheet-form";

/**
 * The floating panel an element sits in, or null when it is in none — for
 * something hung off a row INSIDE a panel that places itself against the
 * panel's edge rather than the row's (a hover card beside its menu).
 */
export function closestOverlayPanel(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>("[data-overlay-panel]");
}

/**
 * THE floating panel — the one definition of the box every overlay surface
 * contains.
 *
 * A popover, a menu, a listbox, a caret surface and a dialog are five different
 * *state machines* (base-ui's listbox / menu / dialog, plus one deliberately
 * focus-less Floating-UI surface). They are ONE panel: the same overlay paint,
 * the same open/close animation, the same width / padding / max-height ramp, the
 * same viewport fit, the same content-context resets. Re-deriving that panel per
 * component is what let `PopoverContent` ship with no height clamp at all while
 * its four siblings each had a different one.
 *
 * Composed into a state machine through base-ui's `render` prop, which
 * `cloneElement`s this element with the popup's merged props — so the ROOT here
 * must be a real host element that spreads `{...rest}`; a root that emits no DOM
 * node would silently swallow the popup's `ref`, handlers and aria wiring. Those
 * merged props ARE this panel's passthrough ({@link Passthrough}), `ref`
 * included: the panel composes the popup's ref with its own measurement and rail
 * refs onto the one root, rather than picking one of them.
 *
 * Two things are INVARIANTS, not props — a call site cannot forget them:
 *
 *  - **Fit the viewport, and scroll** — unless the caller declares the panel
 *    is no scroller (`scroll={false}`, below), or its content is a surface
 *    part that brings the scroller and the fades itself (`scroll="content"`:
 *    the clamp stays the panel's). `maxHeight` is only a comfort cap layered
 *    on top (see `POPOVER_MAX_HEIGHT`); the clamp-to-`--available-height` and the
 *    scroller are unconditional. X is hidden rather than scrolled because CSS
 *    cannot pair `overflow-y: auto` with `overflow-x: visible` — asking for one
 *    axis forces a value on both. A panel holding content of unbounded natural
 *    width wants `width="fit"`, not a fixed width it would clip.
 *  - **The clamp announces itself.** A panel clamped to the viewport is only
 *    honest if the user can tell there is more below: with macOS overlay
 *    scrollbars invisible at rest, eight items ending in clean padding read as a
 *    complete list of eight. The `scroll-edge-fade` utility paints a sticky gradient at
 *    an edge that has content beyond it — bottom until the end is reached, top
 *    once scrolled — measured by {@link useScrollFade} and never merely assumed.
 *    Additive only: no scrollbar chrome is touched, so the native transient
 *    scrollbar still appears during a gesture.
 *  - **Ctrl+A scopes to the panel.** Bound on the root rather than through a
 *    `<ContentScope>` wrapper: an intervening auto-height div would break the
 *    `height: 100%` / `max-height: 100%` percentage chain base-ui's `SelectPopup`
 *    installs for `alignItemWithTrigger`. No `tabIndex` either — base-ui already
 *    stamps one on every popup, and focus is inside the panel already, so the
 *    keydown reaches the root by bubbling.
 */
interface OverlayPanelBaseProps extends Passthrough<HTMLDivElement> {
  /** Closed width role; default size-to-content. */
  width?: PopoverWidth;
  /** Comfort cap on top of the unconditional viewport fit; default `viewport`. */
  maxHeight?: PopoverMaxHeight;
  /**
   * `true` (default): the panel fits the viewport and scrolls, with edge fades.
   * `false`: the panel is not a scroller and owns its overflow — for a small
   * panel whose natural size always fits (a toolbar, a disclosure morphing open
   * out of its trigger), holding content that may legitimately draw past its
   * box. It gives up the viewport clamp, the scroller and the fades;
   * `maxHeight` does not apply.
   * `"content"`: the panel still fits the viewport (and `maxHeight` applies),
   * but its content brings the scroller: a surface part (`Part.Panel`), whose
   * bars stay and whose body scrolls and fades. The panel is then a clamped
   * column that pays no inset and draws no strip of its own: `surface`,
   * `padding`, `rows`, `header` and `footer` do not apply (the part owns
   * them).
   * Written by a host that draws the part (`InlinePopover layout`), never by
   * feature code.
   */
  scroll?: boolean | "content";
  /**
   * Optional sticky header rendered above the content: its rule runs full-bleed
   * through the padding, its text sits on the panel's text rail. The panel's top
   * edge strip — never a hand-rolled `border-b px-* py-*` first child.
   */
  header?: React.ReactNode;
  /**
   * Optional sticky footer pinned under the content — the mirror of `header`
   * (`border-t`, full-bleed rule, text on the text rail). The panel's bottom
   * edge strip — never a hand-rolled `border-t px-* py-*` last child.
   */
  footer?: React.ReactNode;
  /**
   * Whether the panel tweens its own size when its content changes it — a
   * control panel pushing a wider page (Filter → the filter builder), a menu
   * filtering down, a list growing (`useSizeMotion`, the motion `Surface`'s
   * floating levels have). Default `true`; `false` for a panel whose geometry
   * something else already animates (`FloatingAction`'s morph).
   */
  motion?: boolean;
  /**
   * The panel's phone form (`sheet-form.tsx`), decided by the surface that
   * contains it — never by an app:
   *
   * - `popup` — the panel IS the sheet (a popover, a menu, a listbox): full
   *   width, its top corners rounded, a grabber strip on top, rising from the
   *   bottom edge and dragged down by the grabber, at most 85% of the screen
   *   above the keyboard, its bottom clear of the home bar.
   * - `body` — the panel is the body of a sheet whose popup moves and sizes
   *   itself (a dialog): the same chrome, the popup's motion and height.
   *
   * Omitted: the floating panel. The width role does not apply to a sheet.
   */
  sheet?: "popup" | "body";
  /** Landing spot for a consumer override — always the LAST `cn()` argument. */
  className?: string;
  children?: React.ReactNode;
  /** Composed with the baked-in select-scope handler (consumer runs first). */
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  /** Composed with the baked-in scroll-edge-fade measurement (consumer runs first). */
  onScroll?: React.UIEventHandler<HTMLDivElement>;
}

/**
 * The part a floating panel stands on, by what its content IS (app.css,
 * "THE MENU BODY" and "THE POPOVER BODIES"). None takes a step:
 *
 * - `menu`: rows (a menu, a popover whose content is a list of rows). The
 *   body stands on the fill edge, `xs` from the panel's; rows bring their own
 *   text in, and the header, the footer and loose text line up with it.
 * - `listbox`: `menu` with no text indent (`SelectContent`, and the `snug`
 *   popover layout: the `xs` inset around content that is not menu rows).
 * - `popover`: loose content (a form, text, a picker). The body stands on the
 *   text edge, the theme's popover inset from the panel's on every side.
 * - `bare`: one child that is a complete surface or runs edge to edge (a
 *   control panel, a colour picker, a surface part). The body pays nothing.
 * - `capsule`: a pill around one line of controls (the floating action bar).
 */
export type OverlayPanelSurface =
  "menu" | "listbox" | "popover" | "bare" | "capsule";

const SURFACE_PART: Record<OverlayPanelSurface, string> = {
  menu: "part-menu",
  listbox: "part-menu part-listbox",
  popover: "part-popover",
  bare: "part-bare",
  capsule: "part-capsule",
};

/**
 * Who states the panel's inset. Two arms, one per spacing system, for as long
 * as both exist (research/2026-12-07-global-one-spacing-system-rail-deletion.md):
 *
 * - `surface`: the panel is a PART ({@link OverlayPanelSurface}). Its body
 *   says where its edges are through the surface parts' edge protocol; rows,
 *   separators, the header and footer strips and loose children find their
 *   edge through it, and the panel publishes no rail. It takes no `padding`
 *   and no `rows`: the inset is the part's. Written by a host
 *   (`DropdownMenuContent`, `SelectContent`, `PopoverContent`,
 *   `FloatingSurface`, `FloatingAction`), never by feature code.
 * - otherwise the panel is a rail region: `padding` picks its step and `rows`
 *   says its content is padded rows. The dialog and sheet hosts, the tooltip
 *   card, and the popovers whose step is not a part's (held: moving each onto
 *   a part moves its pixels), until each stands on a part.
 */
type OverlayPanelInsetProps =
  | { surface: OverlayPanelSurface; padding?: never; rows?: never }
  | {
      surface?: undefined;
      /** Padding role; default `panel` — the theme's popover inset (`md` unless a theme sets `popoverPad`). */
      padding?: PopoverPadding;
      /**
       * The panel's content is padded ROWS (menu rows, `Row` pills): publish
       * the text rail one row pad in from the rail (`rail-rows`), so the
       * header, the footer and every `Band` inside put their text where the
       * rows' text is. Default false: the text rail is the rail.
       */
      rows?: boolean;
    };

export type OverlayPanelProps = OverlayPanelBaseProps & OverlayPanelInsetProps;

export function OverlayPanel({
  width = "content",
  padding = "panel",
  maxHeight = "viewport",
  scroll = true,
  header,
  footer,
  rows = false,
  surface: surfacePart,
  motion = true,
  sheet,
  className,
  children,
  ref,
  onKeyDown,
  onScroll,
  ...rest
}: OverlayPanelProps) {
  // The panel IS the scroller, so it is also what the edge fades measure. The
  // node takes one `ref`, so the fade's measurement ref and the caller's compose
  // here (base-ui merges the popup's own ref into `ref`, so dropping it would
  // silently break every floating surface).
  const {
    measureRef,
    onScroll: measureScroll,
    top,
    bottom,
  } = useScrollFade<HTMLDivElement>();
  // The `padding` role IS this panel's rail region (`POPOVER_PADDING` maps each
  // role to one `rail-<step>`), so the panel is the publisher and the guard
  // belongs on its own box — the rail is measured from the publisher's PADDING
  // box, which for this bordered surface is one pixel inside its border box.
  // On a part the panel publishes no rail and the guard stands down by
  // itself (it returns before measuring where no rail is published).
  const railRef = useRailGuard<HTMLDivElement>("OverlayPanel");
  // The node, for the size watch, beside the fade's, the rail's and the
  // caller's refs.
  const node = useRef<HTMLDivElement | null>(null);
  useSizeMotion(node, motion);
  const panelRef = useCallback(
    (el: HTMLDivElement | null) => {
      // The fades measure the scroller: with a part as content that is the
      // part's body, not this box, so nothing is measured here.
      if (scroll !== "content") measureRef(el);
      railRef.current = el;
      node.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [measureRef, railRef, ref, scroll],
  );
  // Consumer first, then the scope — and the merged handler applied AFTER
  // `{...rest}` so nothing in the popup's merged props can clobber it. Safe in
  // either order: the scope handler only acts on Ctrl/Cmd+"a", which nothing in
  // the base-ui stack reads (typeahead bails on modifiers, dismiss reads Escape).
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    scopeSelectAllKeyDown(e);
  };
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScroll?.(e);
    measureScroll();
  };
  // The theme scope this panel's portal re-stamps (the popup bag): the icons
  // inside draw in THAT scope's style, so a popup that wears a different theme
  // from its trigger (a `PopupTheme`, e.g. the app launcher's chrome grid)
  // draws its icons in that theme's family too.
  const popupScope = usePortalThemeScope();
  // A surface part as the content: it owns the inset, the strips and the
  // scroller (see `scroll`).
  const part = scroll === "content";
  return (
    <div
      ref={panelRef}
      {...rest}
      onKeyDown={handleKeyDown}
      onScroll={handleScroll}
      // Presence-only: the CSS gates each gradient on its attribute existing, so
      // an absent attribute is "no content that way", never "unknown".
      // Names the box as a floating panel, so something hung off a row INSIDE
      // it can find the panel's edge (a hover card placed beside its menu).
      data-overlay-panel=""
      {...(sheet === "popup" ? sheetMover : {})}
      data-fade-top={top ? "" : undefined}
      data-fade-bottom={bottom ? "" : undefined}
      className={cn(
        SURFACE_LEVELS.overlay,
        // The entry and exit are the theme's (`overlay-enter` /
        // `overlay-exit`, app.css: the overlay token group's duration /
        // easing / offset / scale, off under reduced motion). base-ui marks
        // a closing popup `data-ending-style` and waits for its animations
        // before it unmounts or hides it. `data-closed:overflow-hidden`
        // suppresses a scrollbar flash while it goes. A size change is
        // `useSizeMotion`'s (above), never a timing class: nothing
        // transitions unless it names what (`motion/no-dead-timing`).
        "z-popover origin-(--transform-origin) outline-none data-closed:overflow-hidden",
        sheet === undefined
          ? [
              "data-open:overlay-enter data-ending-style:overlay-exit",
              POPOVER_WIDTH[width],
            ]
          : [
              // The sheet's chrome: the whole width (whatever width a caller's
              // class asks of the floating panel), its top corners rounded,
              // its bottom edge running under the home bar (a transparent
              // border the panel's fill paints through, outside the scroller,
              // so the last row never sits behind the bar).
              VIEWPORT_INSETS_CLASS,
              "w-full! max-w-none! rounded-t-3xl rounded-b-none border-b-[length:var(--dock-bottom)] border-b-transparent",
              // A popup sheet moves itself: up from the bottom edge, down
              // with the grabber, and down again when it closes; it is at
              // most 85% of the room above the keyboard.
              sheet === "popup" &&
                "sheet-motion data-open:sheet-enter data-ending-style:sheet-exit [--available-height:calc(0.85*(100dvh-var(--keyboard-inset)))]",
            ],
        // A surface part as the content pays its own inset: the panel around
        // it pays nothing and is no rail region either.
        part
          ? SURFACE_PART.bare
          : surfacePart !== undefined
            ? SURFACE_PART[surfacePart]
            : [POPOVER_PADDING[padding], rows && "rail-rows"],
        scroll &&
          POPOVER_MAX_HEIGHT[sheet === undefined ? maxHeight : "viewport"],
        scroll === true &&
          "scroll-edge-fade overflow-x-hidden overflow-y-auto part-reset",
        // The part's bars and body share the clamped height: a column whose
        // one flexible cell is the part's body.
        part && "flex flex-col overflow-hidden",
        className,
      )}
    >
      {/* A floating panel is a fresh flow root: reset the ambient single-line
          contract so content opened from a line container (Bar/Row) wraps /
          pretty-prints instead of collapsing onto one line. Line containers
          inside re-assert `true` locally. Outside the boundary so the crash
          fallback gets the reset too. */}
      <SingleLineProvider value={false}>
        {/* A drawn box: a table inside squeezes rather than spilling past the
            panel's edge (see `sideways-scroll.tsx`). */}
        <SidewaysScrollProvider value={false}>
          {/* Nor does a form region reach in (`action-form`): the trigger may
              be an action drawn as a labelled row (a touch `⋯`, a bar's
              overflow), but what its popup holds — a calendar's month
              arrows, a picker's buttons — is drawn as itself. A region that
              wants rows inside a panel says so inside it (`PanelRowsForm`). */}
          <ActionFormShield>
            <OverlayBoundary>
              {sheet !== undefined && (
                // A sheet's top strip: the grabber, then the header.
                <SheetTop
                  header={part ? undefined : header}
                  surface={surfacePart !== undefined}
                />
              )}
              {sheet === undefined && !part && header != null && (
                // `rail-band` for the inline half: it cancels whatever rail the
                // panel is ACTUALLY on and re-applies the panel's TEXT rail, so
                // the rule spans the panel while the title lines up with the
                // rows' text (the rail itself unless the panel holds `rows`).
                // `my-overlay-header` is the block half: it bleeds up through the
                // panel's block padding by the published `--rail-block-start` (the
                // contract's escape is inline-only, so the role reads the var) and
                // spaces the first item off the header's border.
                // The pin offset is that published block rail, negated: a sticky
                // box pins at its scroller's PADDING edge, so `top: 0` here left a
                // strip of the panel's block padding above the pinned header where
                // the scrolled items showed through.
                // `py-sm`: the strip's own breathing room — it has just bled up
                // through the panel's block padding, so this IS the room above
                // its title. The inner `rail-band-region` republishes the strip's
                // padding as the rail, so a child can bleed to the panel edge (a
                // sideways-scrolling chip strip).
                // On a part the strip reads the edge protocol alone
                // (`part-at-edge-text`: out to the edge, back in to `text`);
                // its content box is a region on the strip's own padding.
                <div
                  className={cn(
                    "sticky z-raised my-overlay-header pin-overlay-top border-b bg-popover py-sm",
                    surfacePart !== undefined
                      ? "part-at-edge-text"
                      : "rail-band",
                  )}
                >
                  <div
                    className={
                      surfacePart !== undefined ? undefined : "rail-band-region"
                    }
                  >
                    {header}
                  </div>
                </div>
              )}
              <IconScopeProvider scope={popupScope}>
                {/* A popup's content: a reload never reopens it, so its
                  scrollers keep nothing by default (css/scroll). */}
                <PopupSurface>{children}</PopupSurface>
              </IconScopeProvider>
              {!part && footer != null && (
                // The header's mirror: `my-overlay-footer` bleeds DOWN through
                // the panel's block padding (`--rail-block-end`) and spaces the
                // last item off the rule; the pin offset keeps the panel's bottom
                // padding from showing scrolled rows under the pinned strip.
                <div
                  className={cn(
                    "sticky z-raised my-overlay-footer pin-overlay-bottom border-t bg-popover py-sm",
                    surfacePart !== undefined
                      ? "part-at-edge-text"
                      : "rail-band",
                  )}
                >
                  <div
                    className={
                      surfacePart !== undefined ? undefined : "rail-band-region"
                    }
                  >
                    {footer}
                  </div>
                </div>
              )}
            </OverlayBoundary>
          </ActionFormShield>
        </SidewaysScrollProvider>
      </SingleLineProvider>
    </div>
  );
}
