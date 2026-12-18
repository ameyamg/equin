import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { prefersReducedMotion } from "@plugins/primitives/plugins/css/plugins/motion/web";
import { renderMode } from "@plugins/primitives/plugins/dom/plugins/render-mode/core";
import {
  pendingSizesIn,
  SIZE_PENDING_ATTR,
  useResizeObserverSet,
} from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { generatesBox } from "@plugins/primitives/plugins/dom/plugins/box-presence/web";
import { watchMutations } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { foldTiming } from "../../core";
import { startFold, type FoldRun } from "./fold-clock";
import { foldRegionId, registerFold, type FoldToken } from "./fold-token";

/**
 * A fold's region id and role come only from its fold token, so neither is a
 * prop (as on `FoldMotion`).
 */
export interface FoldSwapProps extends Omit<
  ComponentProps<"div">,
  "id" | "role" | "children"
> {
  /** The open content shows (`children`), or the closed one (`closed`). */
  open: boolean;
  /** What shows while closed: a summary, a teaser, the state before. */
  closed: ReactNode;
  /** What shows while open. */
  children: ReactNode;
  /**
   * Keep the open content mounted while closed (hidden), so an opening
   * starts at once instead of after mounting it — `useCollapsible`'s
   * `warm`, as on `FoldMotion`.
   */
  warm?: boolean;
  /**
   * The collapsible region the open content is: the token from
   * `contentProps` / `partProps(key)` (spread them). The open content's box
   * takes the region's id — the one its trigger's `aria-controls` names —
   * and the `region` role.
   */
  fold?: FoldToken;
  /**
   * What the content hidden by the swap is, for a static render (HTML for
   * robots, never hydrated). `"disclosure"` (default): the open content is
   * content a reader opens, written into the markup hidden while closed.
   * `"state"`: the two are states of one flow (a form and the confirmation
   * that replaces it once sent) — the one the flow is not in does not exist
   * yet, so a static render leaves it out, as a live page does.
   */
  kind?: "disclosure" | "state";
  /** Called once a swap to the open content has settled. */
  onOpened?: () => void;
  /** Called once a swap to the closed content has settled. */
  onClosed?: () => void;
}

type Side = "open" | "closed";

/**
 * Two different contents in one place, swapped on ONE clock: the box's
 * height tweens once, from the outgoing content's height to the incoming
 * one's, while the outgoing fades out over it and the incoming fades in.
 * So the layout never gets shorter than both ends on the way — which two
 * folds (one folding away, one unfolding) did: on two curves (an unfold
 * starts gentler than a fold-away) their sum dipped for a frame or two, and
 * an incoming content that sizes itself late (a fitted frame, 0 px until its
 * document reports) made it dip by the whole outgoing height. With the
 * scroller at 0 the scroll owner has nothing to scroll by, and what the
 * reader pressed below the swap moved (report-1797546289-kp5nv1,
 * task-1797562584-w9plzd).
 *
 * The incoming content's height is its own box's, read when the tween
 * starts (the frame after the commit, as every fold: `startFold`) and
 * followed while it runs: content that changes size mid-swap restarts the
 * tween from the frame it is at. Content whose size is not known yet says so
 * (`element-size`'s `SIZE_PENDING_ATTR`, which a fitted `InlineFrame`
 * carries until its document reports): the box holds the outgoing height,
 * nothing fading, until it is known.
 *
 * The props land on the moving box; padding and borders go INSIDE each
 * content. At rest only the shown content is mounted (the open one also
 * while `warm`); the other is mounted for the swap and let go once it has
 * run.
 */
export function FoldSwap({
  open,
  closed,
  children,
  warm = false,
  fold,
  kind = "disclosure",
  onOpened,
  onClosed,
  ...props
}: FoldSwapProps): ReactNode {
  const [prevOpen, setPrevOpen] = useState(open);
  /** The swap in flight (a new object per flip), null at rest. */
  const [swap, setSwap] = useState<{ opening: boolean } | null>(null);
  /** The side still drawn under the incoming one until the swap has run. */
  const [leaving, setLeaving] = useState<Side | null>(null);
  // The side leaving as of this render: in the flipping render the state
  // still holds the last one, and the kept children below must not let go of
  // what is about to fade away.
  let leavingNow = leaving;
  if (open !== prevOpen) {
    leavingNow = open ? "closed" : "open";
    setPrevOpen(open);
    setSwap({ opening: open });
    setLeaving(leavingNow);
  }
  // A leaving side draws what it last drew shown: an owner that stops
  // drawing it in the commit that swaps it out still has it fade away.
  const [openKept, setOpenKept] = useState<ReactNode>(open ? children : null);
  const [closedKept, setClosedKept] = useState<ReactNode>(open ? null : closed);
  if (open ? openKept !== children : leavingNow !== "open" && openKept !== null)
    setOpenKept(open ? children : null);
  if (
    !open
      ? closedKept !== closed
      : leavingNow !== "closed" && closedKept !== null
  )
    setClosedKept(!open ? closed : null);

  const onOpenedRef = useLatestRef(onOpened);
  const onClosedRef = useLatestRef(onClosed);
  const { box, openLayer, closedLayer } = useFoldSwapMotion(swap, () => {
    setLeaving(null);
    (swap?.opening ? onOpenedRef : onClosedRef).current?.();
  });
  useLayoutEffect(() => {
    if (fold === undefined) return;
    return registerFold(fold, { open, opened: swap?.opening === true });
  }, [fold, open, swap]);

  const staticRender = renderMode() === "static";
  const openMounted =
    open ||
    leaving === "open" ||
    warm ||
    (staticRender && kind === "disclosure");
  const closedMounted = !open || leaving === "closed";
  return (
    <div {...props} ref={box} data-state={open ? "open" : "closed"}>
      {closedMounted ? (
        <div ref={closedLayer} data-swap-side="closed" inert={open}>
          {open ? closedKept : closed}
        </div>
      ) : null}
      {openMounted ? (
        <div
          ref={openLayer}
          data-swap-side="open"
          {...(fold === undefined
            ? {}
            : { id: foldRegionId(fold), role: "region" as const })}
          inert={!open}
          // Mounted while closed (warm, or written for a static render):
          // laid out nowhere.
          hidden={!open && leaving !== "open" ? true : undefined}
        >
          {open || leaving !== "open" ? children : openKept}
        </div>
      ) : null}
    </div>
  );
}

/** The boxes a swap moves: its own, and one per side. */
interface SwapBoxes {
  box: RefObject<HTMLDivElement | null>;
  openLayer: RefObject<HTMLDivElement | null>;
  closedLayer: RefObject<HTMLDivElement | null>;
}

/** What a swap in flight has running. */
interface Running {
  height: Animation | null;
  fades: Animation[];
}

/**
 * The swap's one clock. In the commit that flips it, the box is locked at
 * the height it has (min- and max-height, so a parent sizing it — a flex
 * item — cannot either), the outgoing content is laid over the incoming one
 * (absolute, from the box's top), and the incoming one starts transparent.
 * The next frame (`startFold`) reads the incoming content's own height and
 * tweens the lock there, the two fades on the same timing; at the end the
 * lock is released (the box is the incoming content's height by then) and
 * the outgoing side is let go.
 */
function useFoldSwapMotion(
  swap: { opening: boolean } | null,
  settled: () => void,
): SwapBoxes {
  const box = useRef<HTMLDivElement>(null);
  const openLayer = useRef<HTMLDivElement>(null);
  const closedLayer = useRef<HTMLDivElement>(null);
  const settledRef = useLatestRef(settled);
  const running = useRef<Running | null>(null);
  /** Locked, the tween not started yet (its first frame comes next). */
  const pinned = useRef(false);
  /** A settled swap's run, ended in the commit that lets the outgoing side go. */
  const endAtLetGo = useRef<FoldRun | null>(null);
  const following = useRef<{ retarget: () => void } | null>(null);
  const watch = useResizeObserverSet(() => following.current?.retarget());

  useLayoutEffect(() => {
    const el = box.current;
    if (swap === null || el === null) return;
    const incoming = swap.opening ? openLayer.current : closedLayer.current;
    const outgoing = swap.opening ? closedLayer.current : openLayer.current;
    if (incoming === null || outgoing === null)
      throw new Error("FoldSwap: a swap without both of its sides mounted");
    // Interrupted: from the frame in flight (the box is locked). Otherwise
    // from the outgoing content's own height — the box's, at rest.
    const prior = running.current;
    const interrupted = prior !== null || pinned.current;
    const from = interrupted
      ? el.getBoundingClientRect().height
      : outgoing.getBoundingClientRect().height;
    const opacityOf = (layer: HTMLElement, rest: number) =>
      interrupted ? Number(getComputedStyle(layer).opacity) : rest;
    const outFrom = opacityOf(outgoing, 1);
    const inFrom = opacityOf(incoming, 0);
    prior?.height?.cancel();
    prior?.fades.forEach((fade) => fade.cancel());
    running.current = null;
    following.current = null;

    lock(el, from);
    el.style.overflow = "hidden";
    el.style.position = "relative";
    layOver(outgoing);
    outgoing.style.opacity = String(outFrom);
    layIn(incoming);
    incoming.style.opacity = String(inFrom);
    pinned.current = true;

    const reduced = prefersReducedMotion();
    let release: (() => void) | null = null;
    let extent = 0;
    const settle = () => {
      release?.();
      following.current = null;
      const now = running.current;
      running.current = null;
      now?.fades.forEach((fade) => fade.cancel());
      now?.height?.cancel();
      // The box is the incoming content's height: let the lock go.
      el.style.minHeight = "";
      el.style.maxHeight = "";
      el.style.overflow = "";
      el.style.position = "";
      incoming.style.opacity = "";
      // Drawn nowhere until it is let go (next commit): its overflow must
      // not reach past the box once it no longer clips.
      outgoing.style.display = "none";
      run.landed();
      endAtLetGo.current = run;
      settledRef.current();
    };

    /** Tweens from `at` to the incoming content's height (or holds, while
     *  that height is not known). */
    const start = (
      startTime: number,
      at: number,
      fades: { out: number; in: number },
    ) => {
      pinned.current = false;
      extent = incoming.getBoundingClientRect().height;
      if (sizePending(incoming)) {
        // Not known yet: hold the box as it is, nothing fading.
        lock(el, at);
        running.current = { height: null, fades: [] };
        return;
      }
      const to = extent;
      const timing = foldTiming({ opening: to > at, distance: to - at });
      const duration = reduced ? 0 : timing.duration;
      const height = el.animate(
        [
          { minHeight: `${at}px`, maxHeight: `${at}px` },
          { minHeight: `${to}px`, maxHeight: `${to}px` },
        ],
        { duration, easing: timing.easing, fill: "both" },
      );
      height.startTime = startTime;
      // The fades restart with the height, from where they are: one clock.
      const runningFades = [
        fade(outgoing, fades.out, 0),
        fade(incoming, fades.in, 1),
      ].map((anim) => {
        anim.startTime = startTime;
        return anim;
      });
      function fade(layer: HTMLElement, a: number, b: number) {
        return layer.animate([{ opacity: a }, { opacity: b }], {
          duration,
          easing: timing.easing,
          fill: "both",
        });
      }
      running.current = { height, fades: runningFades };
      height.onfinish = settle;
    };

    const run = startFold(
      el,
      {
        // Compensates for: rollout — only a scroller not owned yet takes the
        // old hold (task-1797374169-4kx109, goes at plan task 11). A swap
        // to the closed side is taken as the shrink it usually is.
        unownedHold: () => ({
          closes: !swap.opening,
          anchor: unownedSwapAnchor(el, openLayer.current),
        }),
        immediate: reduced,
      },
      (startTime) => {
        start(startTime, from, { out: outFrom, in: inFrom });
        // Followed while it runs — under reduced motion too, where a hold
        // still waits for its size: a late size (a frame's report, an
        // image) restarts the tween from the frame it is at, or starts it
        // after a hold. A size that stops pending without changing (a frame
        // reporting 0) is heard through its mark.
        following.current = {
          retarget: () => {
            const now = running.current;
            if (now === null) return;
            const height = incoming.getBoundingClientRect().height;
            const held = now.height === null;
            if (held ? sizePending(incoming) : Math.abs(height - extent) < 1)
              return;
            const at = el.getBoundingClientRect().height;
            const fades = {
              out: Number(getComputedStyle(outgoing).opacity),
              in: Number(getComputedStyle(incoming).opacity),
            };
            if (now.height !== null) {
              now.height.onfinish = null;
              now.height.cancel();
            }
            now.fades.forEach((fade) => fade.cancel());
            start(performance.now(), at, fades);
          },
        };
        const unwatchSize = watch(incoming);
        const unwatchMark = watchMutations(
          incoming,
          {
            subtree: true,
            attributes: true,
            attributeFilter: [SIZE_PENDING_ATTR],
          },
          () => following.current?.retarget(),
        );
        release = () => {
          unwatchSize();
          unwatchMark();
        };
      },
    );
    return () => {
      release?.();
      following.current = null;
      run.end();
      if (endAtLetGo.current === run) endAtLetGo.current = null;
    };
  }, [swap, settledRef, watch]);

  // The commit that lets the outgoing side go ends the settled swap's run
  // (as a fold-away's ends in the commit that unmounts its box): whatever
  // its owner changes with it (a `PinnedFold` head un-pinning) is laid out
  // while the motion is still declared.
  useLayoutEffect(() => {
    if (running.current !== null || pinned.current) return;
    endAtLetGo.current?.end();
    endAtLetGo.current = null;
  });
  return { box, openLayer, closedLayer };
}

/**
 * Whether the content's size is not known yet: a box inside it marked
 * pending (`SIZE_PENDING_ATTR`) that is laid out — a pending frame under a
 * nested closed fold (`display: none`) lays nothing out here and reports
 * nothing until shown, so it must not hold the swap.
 */
function sizePending(content: Element): boolean {
  return pendingSizesIn(content).some(generatesBox);
}

/**
 * Compensates for: rollout (task-1797374169-4kx109) — the line the old hold
 * hangs from on a scroller not owned yet, as for `FoldMotion`: the trigger
 * naming the open content's region, else the element before the box.
 */
function unownedSwapAnchor(
  box: HTMLElement,
  open: HTMLElement | null,
): Element | null {
  const trigger = open?.id
    ? box.ownerDocument.querySelector(
        `[aria-controls~="${CSS.escape(open.id)}"]`,
      )
    : null;
  return trigger ?? box.previousElementSibling;
}

/** Locks a box at `px`: min- and max-height, so neither its content nor a
 *  parent (a flex item's basis) sizes it while it moves. */
function lock(el: HTMLElement, px: number) {
  el.style.minHeight = `${px}px`;
  el.style.maxHeight = `${px}px`;
}

/** The outgoing side, laid over the incoming one from the box's top. */
function layOver(layer: HTMLElement) {
  layer.style.position = "absolute";
  layer.style.top = "0";
  layer.style.left = "0";
  layer.style.right = "0";
  layer.style.display = "";
}

/** The incoming side, back in the flow. */
function layIn(layer: HTMLElement) {
  layer.style.position = "";
  layer.style.top = "";
  layer.style.left = "";
  layer.style.right = "";
  layer.style.display = "";
}
