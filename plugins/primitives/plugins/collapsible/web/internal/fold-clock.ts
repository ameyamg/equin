import { declareLayoutMotion } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";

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
   * The fold is over: finished (its last frame in layout), interrupted by
   * another, or dropped with its box. Cancels a start still waiting and
   * ends its declared motion. Idempotent.
   */
  end(): void;
}

export interface StartFoldOptions {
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
  { immediate = false }: StartFoldOptions,
  start: (startTime: number) => void,
): FoldRun {
  const motion = declareLayoutMotion(box);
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
    },
  };
}
