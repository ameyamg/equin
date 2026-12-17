import * as React from "react";
import { useSwipe } from "@plugins/primitives/plugins/dom/plugins/gestures/web";
import { settleIndex } from "@plugins/primitives/plugins/dom/plugins/gestures/core";
import { useElementSize } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { VIEWPORT_INSETS_CLASS } from "@plugins/primitives/plugins/dom/plugins/viewport-insets/core";
import { useReserveBottom } from "@plugins/primitives/plugins/dom/plugins/viewport-insets/web";
import { afterLayout } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import {
  scrollToTop,
  useScrollOwner,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";
import { SURFACE_LEVELS } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/theme/surface";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/lib/utils";

/**
 * The heights a {@link DetentSheet} rests at: `peek` (its header, the view
 * behind it nearly whole), `half` (the view and the sheet shared) and `full`
 * (the sheet up to its `top`, the view a strip above it).
 */
export type SheetDetent = "peek" | "half" | "full";

const DETENTS: readonly SheetDetent[] = ["full", "half", "peek"];

/** A sheet thrown down past its peek: gone (when it may be) — else back to peek. */
type Rest = SheetDetent | "dismissed";

/**
 * How far the finger has carried the sheet from its rest, written per touch
 * move on the sheet and read by its own `translate` — so it reaches nothing
 * below. Inherited, each move restyled the whole sheet: ~16,600 elements
 * with the Places list in it, frames of 117 ms at a 4× CPU throttle.
 */
const sheetOffset = defineScriptVar({ name: "--sheet-offset", reach: "self" });

/** The settle: the same curve a sheet's own entry draws. */
const SETTLE = "translate 320ms cubic-bezier(0.2, 0.8, 0.2, 1)";

export interface DetentSheetProps {
  /** Where it rests now — the caller's: a selection can raise it to `half`. */
  detent: SheetDetent;
  /** A drag (or a tap on the grabber) settled it elsewhere. */
  onDetentChange: (detent: SheetDetent) => void;
  /** How much of the sheet `peek` shows (px): its header's height, usually. */
  peek: number;
  /** Where `full` stops (px from the containing box's top): under the chrome above it. */
  top: number;
  /** How much of the containing box `half` shows, as a fraction of it. Default 0.5. */
  half?: number;
  /**
   * The sheet may be thrown away: a drag down past its peek closes it
   * (a place's details, not the list it was opened from). Absent: it stops
   * at its peek.
   */
  onDismiss?: () => void;
  /**
   * How tall the sheet stands at rest (px from the containing box's bottom),
   * each time it settles or its box resizes — never during a drag: what a
   * view behind it keeps its content clear of (a map's padding).
   */
  onCoverChange?: (px: number) => void;
  /** The sheet's accessible name. */
  label: string;
  /** Pinned under the grabber, dragging the sheet like the grabber does. */
  header?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * A sheet standing on the bottom edge of its containing box (the nearest
 * positioned ancestor), resting at one of three heights — peek, half, full —
 * that a finger drags it between, as a maps app's results sheet. Not a
 * dialog: the view behind it stays live and reachable above it, and it
 * never takes the focus.
 *
 * - **Drag**: the grabber and the `header` drag it at every height; below
 *   `full` the body drags it too (and does not scroll — the sheet is what
 *   moves). Released, it settles at the height nearest to where the release
 *   was carried by its speed (`settleIndex`): a flick skips one. At `full`
 *   the body scrolls, and a drag down on it lowers the sheet once what is
 *   under the finger is scrolled to its top (`useSwipe`'s `afterScroll`).
 * - **Tap the grabber**: peek → half → full → half.
 * - **`onDismiss`**: thrown below its peek, it closes; without, it stops
 *   there.
 * - **`onCoverChange`**: the height it rests at, for the view behind.
 *
 * A mouse drags it only while Touch mode forces touch (the swipe's rule);
 * otherwise the grabber's tap is how a mouse moves it.
 */
export function DetentSheet({
  detent,
  onDetentChange,
  peek,
  top,
  half = 0.5,
  onDismiss,
  onCoverChange,
  label,
  header,
  className,
  children,
}: DetentSheetProps) {
  const sheetRef = React.useRef<HTMLDivElement>(null);
  const stripRef = React.useRef<HTMLDivElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  // The body scrolls at full, owned by the scroll owner there: what the
  // reader pressed in it does not move. Below full it does not scroll (a
  // touch moves the sheet), so nothing owns an offset the reader could not
  // scroll back.
  const [body, setBody] = React.useState<HTMLDivElement | null>(null);
  useScrollOwner(detent === "full" ? body : null);
  const setBodyRefs = React.useCallback((node: HTMLDivElement | null) => {
    bodyRef.current = node;
    setBody(node);
  }, []);
  const [measureRef, height] = useElementSize((s) => s.height);
  const setRefs = React.useCallback(
    (node: HTMLDivElement | null) => {
      sheetRef.current = node;
      measureRef(node);
    },
    [measureRef],
  );

  // How much of the sheet each rest shows (its own height is `full`'s).
  const shown = (d: SheetDetent): number =>
    d === "full"
      ? height
      : d === "half"
        ? Math.min(height, Math.round((height + top) * half))
        : Math.min(height, peek);
  const restY = (d: SheetDetent) => height - shown(d);
  const y = height === 0 ? null : restY(detent);

  // Reported at rest only: the drag below writes the element, never state.
  const cover = height === 0 ? null : shown(detent);
  const latestCover = useLatestRef(onCoverChange);
  React.useEffect(() => {
    if (cover !== null) latestCover.current?.(cover);
  }, [cover, latestCover]);

  // Standing on the viewport's bottom edge (a phone's full-screen map), the
  // sheet at rest reserves what it covers there, so a control floating over
  // the edge (the phone action button) rests above its first row. Read at
  // rest from the layout box (offsetTop ignores the translate), and only when
  // its containing box ends at the viewport's bottom: a sheet in a box ending
  // elsewhere (an embed in a page) does not stand on the screen's edge. No
  // box (a keep-alive tab behind another): nothing.
  const [floor, setFloor] = React.useState(0);
  React.useEffect(
    () =>
      afterLayout(() => {
        const sheet = sheetRef.current;
        const parent = sheet?.offsetParent;
        if (y === null || !sheet || !(parent instanceof HTMLElement)) {
          setFloor(0);
          return;
        }
        const box = parent.getBoundingClientRect();
        const vh = window.innerHeight;
        setFloor(
          Math.abs(box.bottom - vh) > 1
            ? 0
            : Math.ceil(
                vh - (box.top + parent.clientTop + sheet.offsetTop + y),
              ),
        );
      }),
    [y, top],
  );
  useReserveBottom("surface", floor);

  // Lowered from full, the sheet shows its start again: below full its body
  // does not scroll (a touch moves the sheet), so a peek left scrolled to the
  // middle of a card could never show the card's name.
  const wasFull = React.useRef(detent === "full");
  React.useEffect(() => {
    const leftFull = wasFull.current && detent !== "full";
    wasFull.current = detent === "full";
    const body = bodyRef.current;
    if (!leftFull || body === null) return;
    // A navigation (announced): an owned scroller — the body itself, a list
    // inside — takes it as one, never as a write to undo.
    for (const el of [body, ...body.querySelectorAll<HTMLElement>("*")])
      if (el.scrollTop !== 0) scrollToTop(el);
  }, [detent]);

  const settleTo = (rest: Rest) => {
    const sheet = sheetRef.current;
    if (sheet === null) return;
    sheet.style.transition = SETTLE;
    sheetOffset.clear(sheet);
    if (rest === "dismissed") {
      onDismiss?.();
      return;
    }
    if (rest !== detent) onDetentChange(rest);
  };

  const drag = {
    axis: "y" as const,
    onMove(offset: number) {
      const sheet = sheetRef.current;
      if (sheet === null || y === null) return;
      sheet.style.transition = "none";
      // Never above full; below the peek only when it may go.
      const floor = onDismiss === undefined ? restY("peek") : height;
      const at = Math.min(floor, Math.max(0, y + offset));
      sheetOffset.set(sheet, `${at - y}px`);
    },
    onRelease({ offset, velocity }: { offset: number; velocity: number }) {
      if (y === null) return;
      const rests: Rest[] = [...DETENTS];
      const ys = DETENTS.map(restY);
      if (onDismiss !== undefined) {
        rests.push("dismissed");
        ys.push(height);
      }
      settleTo(rests[settleIndex(ys, y + offset, velocity)]!);
    },
    onCancel() {
      settleTo(detent);
    },
  };
  useSwipe(stripRef, drag);
  // At full the body is a list that scrolls: a finger heading where it can
  // still scroll scrolls it, and the sheet takes it where it cannot (down at
  // the list's top) — a maps app's sheet.
  useSwipe(bodyRef, { ...drag, afterScroll: detent === "full" });

  const stepUp: Record<SheetDetent, SheetDetent> = {
    peek: "half",
    half: "full",
    full: "half",
  };

  return (
    <section
      ref={setRefs}
      aria-label={label}
      // What a page reader (the phone audit) knows a raisable sheet by: what
      // stands below the screen inside it, a finger brings in.
      data-detent-sheet=""
      data-detent={detent}
      className={cn(
        SURFACE_LEVELS.overlay,
        VIEWPORT_INSETS_CLASS,
        // The whole width, the top corners rounded, the bottom edge running
        // under the home bar (a transparent border the fill paints through).
        // Live inside a click-through layer (a map surface's chrome).
        "pointer-events-auto absolute inset-x-0 bottom-0 z-nav flex flex-col rounded-t-3xl rounded-b-none border-b-[length:var(--dock-bottom)] border-b-transparent",
        // Not drawn before it knows its height (it would stand at full).
        y === null && "invisible",
        className,
      )}
      style={{
        top,
        translate: `0 calc(${y ?? 0}px + var(--sheet-offset, 0px))`,
        transition: SETTLE,
      }}
    >
      <div ref={stripRef} className="touch-none">
        <button
          type="button"
          aria-label={detent === "full" ? "Lower the sheet" : "Raise the sheet"}
          onClick={() => settleTo(stepUp[detent])}
          // 20px of drawn strip, its hit area grown to a finger's 44px
          // around it (a header's own controls, later in the tree, win
          // where they overlap).
          className="relative grid h-5 w-full place-items-center outline-none after:absolute after:inset-x-0 after:-inset-y-3 after:content-[''] focus-visible:focus-ring"
        >
          <span className="h-[5px] w-[38px] rounded-full bg-border" />
        </button>
        {header}
      </div>
      {/* A flex column, so content that fills (a list in a fill panel:
          `flex-1 min-h-0`) is bounded by the sheet and its own scroller
          windows its rows. In a block body that chain broke: Places' list
          scroller grew to all 449 rows (34,000 px, ~15k elements drawn at
          every rest). Content as tall as itself (a place's card) keeps its
          height, and the body scrolls it at full. */}
      <div
        ref={setBodyRefs}
        className={cn(
          "flex min-h-0 flex-1 flex-col overscroll-contain",
          detent === "full" ? "overflow-y-auto" : "touch-none overflow-hidden",
        )}
      >
        {children}
      </div>
    </section>
  );
}
