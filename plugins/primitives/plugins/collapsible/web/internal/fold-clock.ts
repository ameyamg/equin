import {
  declareLayoutMotion,
  findScrollParent,
  holdScrollRoom,
  ScrollParentUnknownError,
  type ScrollRoomHold,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { isScrollOwned } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/owned-mark/core";

/**
 * The fold clock: how every fold starts its tween — a nested box's
 * (`FoldMotion`) and a flat list's rows (`useRowFold`) alike.
 *
 * The caller pins the fold's first frame in inline style during the commit;
 * `startFold` runs `start` on the next animation frame, handing it the time
 * the tween starts from: `performance.now()`, never the frame's own stamp.
 * Mounting what a fold reveals can hold the main thread for a long while,
 * and the frame stamp predates that work — a tween dated from it would have
 * elapsed by its first paint, and the content would snap open instead.
 *
 * The callback runs before the very next paint, so the clock itself costs no
 * frame: whatever passes between a click and the first moving frame is the
 * commit's own work (render, style, layout) — `e2e/fold-latency.ts` measures
 * it.
 *
 * **A fold says only that layout is moving.** From the commit until `end()`
 * it declares its box's motion (auto-scroll's `declareLayoutMotion`), so the
 * scroll owner of every owned scroller around it reconciles each frame of the
 * tween (an `el.animate()` fires no event). What stays still is the owner's
 * rule — what the reader pressed does not move — never the fold's: a fold
 * cannot know whether it is a shrink or part of a growth (Mail: opening a
 * message closes its header's preview line while the thread grows; a fold
 * told it `closes` held the wrong anchor and the body unfolded out of view).
 */
export interface FoldRun {
  /**
   * The tween's last frame is in layout, while its box may still be drawn
   * (a fold-away's, until the commit that unmounts it): lets go of the old
   * hold on an unowned scroller, as it always did at that moment. The
   * declared motion runs on until `end()`. Idempotent.
   */
  landed(): void;
  /**
   * The fold is over: finished (its last frame in layout), interrupted by
   * another, or dropped with its box. Cancels a start still waiting and
   * lets go of the scroller's end. Idempotent.
   */
  end(): void;
}

export interface StartFoldOptions {
  /**
   * What the old hold needs: whether the fold leaves the content shorter,
   * and the line it hangs from. Used only when the box's scroller is NOT
   * owned by the scroll owner (looked up only for a closing fold): a closing
   * fold there takes `holdScrollRoom` until `landed()` / `end()`, exactly as
   * before the owner. An owned scroller takes no hold.
   *
   * Compensates for: rollout — scrollers the owner does not own yet keep the
   * old hold until every scroller is owned (plan task 11,
   * task-1797374228-y9naxe); this option and the callers' answers go then
   * (task-1797374169-4kx109).
   */
  unownedHold?: () => { closes: boolean; anchor: Element | null };
  /** Start now, in this call (reduced motion: nothing to protect from a
   *  slow commit). Default: on the next animation frame. */
  immediate?: boolean;
}

/**
 * Start a fold of `box` (the element that moves): `start` runs on the next
 * animation frame — or at once when `immediate` — with the time its tween
 * starts from. Call it in the commit (a layout effect), before the shrink
 * reaches layout.
 */
export function startFold(
  box: HTMLElement,
  { unownedHold, immediate = false }: StartFoldOptions,
  start: (startTime: number) => void,
): FoldRun {
  const motion = declareLayoutMotion(box);
  const room = unownedHold ? holdUnowned(box, unownedHold) : null;
  let frame: number | null = null;
  if (immediate) start(performance.now());
  else
    frame = requestAnimationFrame(() => {
      frame = null;
      start(performance.now());
    });
  return {
    end: () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      motion.end();
      room?.landed();
    },
    landed: () => room?.landed(),
  };
}

/** The old hold, on a scroller the owner does not own (rollout, above). */
function holdUnowned(
  box: HTMLElement,
  hold: NonNullable<StartFoldOptions["unownedHold"]>,
): ScrollRoomHold | null {
  try {
    const { closes, anchor } = hold();
    if (!closes) return null;
    const scroller = findScrollParent(box);
    return isScrollOwned(scroller)
      ? null
      : holdScrollRoom(scroller, { anchor });
  } catch (err) {
    // No flaw: before the page's stylesheet applies nothing scrolls yet, so
    // there is no reader's view to hold.
    if (err instanceof ScrollParentUnknownError) return null;
    throw err;
  }
}
