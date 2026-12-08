import { isFingerPointer } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import * as React from "react";

import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";

import { isPointerModality } from "../theme/input-modality";

/**
 * What a desktop sidebar is drawn as:
 * - `panel` — the full sidebar beside the content (its toggle hides it);
 * - `rail` — an icon rail: a strip one glyph wide, the full sidebar peeking
 *   open OVER the content (never pushing it) on hover, on keyboard focus
 *   inside it, or on its toggle.
 *
 * Chosen by the room the sidebar's own surface has, never by the viewport: a
 * desktop-mode window or a split pane is narrow on a wide screen. A phone is
 * neither: it draws the drawer. The resting geometry is CSS (a container query
 * on the provider's box, `sidebar.tsx`), so it is right from the first frame;
 * this measured form drives only the behaviour — the peek and the toggle.
 */
export type SidebarForm = "panel" | "rail";

/** Below this width of its surface (px) a desktop sidebar is a rail. */
export const SIDEBAR_RAIL_BELOW_PX = 800;

/** The form for a measured surface width (`0` = not measured yet: the panel, as before). */
export function sidebarFormFor(width: number): SidebarForm {
  return width > 0 && width < SIDEBAR_RAIL_BELOW_PX ? "rail" : "panel";
}

/** Hover intent: a pointer crossing the rail on its way elsewhere does not open it. */
const OPEN_DELAY_MS = 120;
/** A pointer slipping off the edge for a moment does not close it. */
const CLOSE_DELAY_MS = 280;

export interface RailPeek {
  /** Whether the full sidebar is peeking open over the content. */
  open: boolean;
  /** The toggle (button, mod+b): open it until toggled again, or close it. */
  toggle: () => void;
  /**
   * Open it until closed, as the toggle does: a rail glyph that was clicked or
   * tapped (a finger has no hover to release it).
   */
  peekNow: () => void;
  /** Close it, whatever held it open (a link followed in it). */
  close: () => void;
  /** A popup opened from inside it is open: it stays open meanwhile. */
  setPopupHeld: (held: boolean) => void;
  /** Merged into the container's own props (`mergeProps`). */
  containerProps: {
    onPointerEnter: (e: React.PointerEvent) => void;
    onPointerLeave: (e: React.PointerEvent) => void;
    onPointerDownCapture: () => void;
    onFocus: (e: React.FocusEvent) => void;
    onBlur: () => void;
    onKeyDown: (e: React.KeyboardEvent) => void;
  };
  /**
   * The toggle's: it sits outside the sidebar (in the content's header) yet is
   * part of it — its press is no outside press (which would unpin the peek
   * just before its click toggles it back open), and Escape on it closes.
   */
  triggerProps: {
    onPointerDownCapture: () => void;
    onKeyDown: (e: React.KeyboardEvent) => void;
  };
}

/**
 * The rail's peek state. Everything that holds it open is its own reason, and
 * it is open while any holds:
 *
 * - **hover** — the pointer over it (a mouse or a pen; a finger taps the toggle
 *   or a glyph instead), after {@link OPEN_DELAY_MS}, released
 *   {@link CLOSE_DELAY_MS} after it leaves;
 * - **focus** — keyboard focus inside it, or focus in a popup opened from it.
 *   React's focus and pointer events bubble through portals, so a menu opened
 *   from a row is "inside" the sidebar: the pointer moving onto it is no
 *   leave, and its focus holds the peek. Focus left by a CLICK on a row does
 *   not hold it (pointer modality), or the sidebar would stay open over the
 *   content once the pointer left;
 * - **popup** — a popup opened from inside it is open (`PopupOpenScope`);
 * - **pinned** — the toggle (or a click on a rail glyph) opened it: until the
 *   toggle again, Escape, a press outside it, or a link followed in it.
 *
 * `active` false (the panel form, a phone) drops every reason.
 */
export function useRailPeek(active: boolean): RailPeek {
  const [hovered, setHovered] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const [popupHeld, setPopupHeld] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  const hoverTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const blurTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressInside = React.useRef(false);

  const clearTimer = (
    t: React.RefObject<ReturnType<typeof setTimeout> | null>,
  ) => {
    if (t.current !== null) clearTimeout(t.current);
    t.current = null;
  };

  const close = React.useCallback(() => {
    clearTimer(hoverTimer);
    clearTimer(blurTimer);
    setHovered(false);
    setFocused(false);
    setPinned(false);
  }, []);

  // Leaving the rail form drops whatever held the peek, so the next time the
  // surface narrows the rail starts at rest (adjusted during render: the
  // states are this hook's own).
  const [wasActive, setWasActive] = React.useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) {
      setHovered(false);
      setFocused(false);
      setPinned(false);
    }
  }

  // A timer armed before the rail form was left must not land after it.
  React.useEffect(() => {
    if (active) return;
    clearTimer(hoverTimer);
    clearTimer(blurTimer);
  }, [active]);
  React.useEffect(
    () => () => {
      clearTimer(hoverTimer);
      clearTimer(blurTimer);
    },
    [],
  );

  // Pinned open, a press anywhere outside the sidebar closes it — "outside"
  // in React's tree, so a press in a menu opened from it is inside (the
  // container's capture handler marks it before this bubble listener runs).
  // Installed for the whole rail form, not only while pinned, so the mark of
  // every press is consumed by that press and never read by a later one.
  const pinnedRef = useLatestRef(pinned);
  React.useEffect(() => {
    if (!active) return;
    const onDown = () => {
      if (pinnedRef.current && !pressInside.current) setPinned(false);
      pressInside.current = false;
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [active, pinnedRef]);

  const open = active && (hovered || focused || popupHeld || pinned);
  const openRef = useLatestRef(open);

  const toggle = React.useCallback(() => {
    if (openRef.current) close();
    else setPinned(true);
  }, [close, openRef]);

  const peekNow = React.useCallback(() => {
    clearTimer(hoverTimer);
    setPinned(true);
  }, []);

  const markPressInside = React.useCallback(() => {
    pressInside.current = true;
  }, []);

  const containerProps = React.useMemo<RailPeek["containerProps"]>(
    () => ({
      // A finger (a mouse in Touch mode is one) never hovers: it peeks by press.
      onPointerEnter: (e) => {
        if (isFingerPointer(e.pointerType)) return;
        clearTimer(hoverTimer);
        hoverTimer.current = setTimeout(() => setHovered(true), OPEN_DELAY_MS);
      },
      onPointerLeave: (e) => {
        if (isFingerPointer(e.pointerType)) return;
        clearTimer(hoverTimer);
        hoverTimer.current = setTimeout(
          () => setHovered(false),
          CLOSE_DELAY_MS,
        );
      },
      onPointerDownCapture: markPressInside,
      onFocus: (e) => {
        clearTimer(blurTimer);
        // `currentTarget` is the container even for an event bubbling up
        // from a portal: a target outside its DOM is in a popup opened from it.
        const inPortal = !e.currentTarget.contains(e.target as Node);
        // A focus that does not hold it (a menu handing focus back to its
        // trigger after a click) releases what an earlier one held.
        setFocused(inPortal || !isPointerModality(e.target.ownerDocument));
      },
      onBlur: () => {
        // Focus moving between two places inside (a row to its menu) is a
        // blur then a focus: clear after the close delay, which the focus
        // cancels, so the peek never shuts for one frame in between.
        clearTimer(blurTimer);
        blurTimer.current = setTimeout(() => setFocused(false), CLOSE_DELAY_MS);
      },
      onKeyDown: (e) => {
        // Escape in a menu opened from it closes the menu, not the sidebar:
        // only a key from the sidebar's own DOM closes it.
        if (e.key !== "Escape") return;
        if (!e.currentTarget.contains(e.target as Node)) return;
        close();
      },
    }),
    [close, markPressInside],
  );

  const triggerProps = React.useMemo<RailPeek["triggerProps"]>(
    () => ({
      onPointerDownCapture: markPressInside,
      onKeyDown: (e) => {
        if (e.key === "Escape" && openRef.current) close();
      },
    }),
    [close, markPressInside, openRef],
  );

  return {
    open,
    toggle,
    peekNow,
    close,
    setPopupHeld,
    containerProps,
    triggerProps,
  };
}
