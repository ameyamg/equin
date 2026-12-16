import { assertNotOwned } from "./scroll-owner";

/**
 * Scroll nested scrollers by `delta` px on the block axis, innermost first:
 * each takes what its own range allows and hands the rest outward. For
 * content whose own scroller does not move it — a scroller that grows with
 * its content instead of bounding it (virtual-rows' unbounded window), whose
 * `scrollTop` cannot change — so the box that really scrolls it does.
 * `chain` is innermost first; the document's scroller is a valid last link.
 */
export function scrollChainBy(
  chain: readonly HTMLElement[],
  delta: number,
  behavior: ScrollBehavior = "auto",
): void {
  let remaining = delta;
  for (const el of chain) {
    if (Math.abs(remaining) < 0.5) return;
    const max = el.scrollHeight - el.clientHeight;
    const next = Math.min(max, Math.max(0, el.scrollTop + remaining));
    const step = next - el.scrollTop;
    if (step === 0) continue;
    // Compensates for: rollout — a windowed list's own offset writes and the
    // scroll owner must be one writer (plan task 7, task-1797374184-p7ye8m).
    assertNotOwned(el, "scrollChainBy");
    el.scrollBy({ top: step, behavior });
    remaining -= step;
  }
}
