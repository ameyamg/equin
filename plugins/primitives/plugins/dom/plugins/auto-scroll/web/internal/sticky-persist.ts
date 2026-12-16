/**
 * The stick-to-bottom follower's storage and sentinel geometry, as pure
 * functions: what `useStickyScroll({ persist })` saves and how a saved
 * record resolves against the live DOM, and the bottom sentinel's observer
 * options. The follow POLICY is the scroll owner's end mode
 * (`scroll-owner-machine.ts`); nothing here decides where the scroller is.
 */

/**
 * The storage shape: a parked surface is only worth saving with a row to park on.
 *
 * `offset` is where that row's top sat relative to the viewport's top (negative
 * once the reader is partway into it), so a tall row — a long reply, a big diff
 * — restores to the line being read rather than to its first line. Absent on
 * records written before it existed: those restore to the row's start.
 */
export type PersistedMode =
  { kind: "following" } | { kind: "anchored"; key: string; offset?: number };

/**
 * How far the root rect is widened horizontally. Large enough that a sentinel is
 * never horizontally outside it, whatever the content's width.
 */
const HORIZONTAL_SLACK_PX = 1_000_000;

/**
 * `IntersectionObserver` options for the bottom sentinel.
 *
 * Two corrections to the naive `{ threshold: 0 }`, both load-bearing:
 *
 * - **Bottom margin carries the pin distance.** The sentinel is zero-height, so
 *   `threshold: 0` alone would mean a pin distance of literally 0px. Growing the
 *   root rect downward by `threshold` makes it fire while the content end is
 *   still that far below the fold — preserving the option's meaning from the
 *   old `scrollHeight - scrollTop - clientHeight < threshold` arithmetic.
 * - **Horizontal margin makes the x-axis irrelevant.** On an `axis="both"`
 *   surface (the conversation transcript) a sentinel sits at the content box's
 *   left edge, so scrolling right past a wide code block would carry it out of
 *   the viewport and report "bottom not visible" while the user sits exactly at
 *   the vertical bottom. Widening the root instead of pinning the sentinel with
 *   `position: sticky` keeps the sentinel a pure zero-cost marker and puts the
 *   correction where the question is actually asked: we only ever care about the
 *   vertical axis.
 */
export function sentinelObserverOptions(threshold: number): {
  rootMargin: string;
  threshold: number;
} {
  const bottom = Math.max(0, threshold);
  return {
    rootMargin: `0px ${HORIZONTAL_SLACK_PX}px ${bottom}px ${HORIZONTAL_SLACK_PX}px`,
    threshold: 0,
  };
}

export type RestoreOutcome =
  | { kind: "none" }
  | { kind: "following" }
  | { kind: "anchored"; el: HTMLElement; offset?: number }
  /** Saved, but the row it named is gone. Distinct from `none` on purpose. */
  | { kind: "missing"; key: string };

/**
 * Resolve a persisted mode against the live DOM.
 *
 * `missing` is deliberately NOT folded into `none`. Collapsing them would make a
 * systematic key regression (a changed key scheme, a filter that drops the
 * anchored row, a truncated transcript) read exactly like "first visit" — an
 * absorbed failure republished as legitimate data, which `no-absorbed-failure`
 * exists to prevent. The caller decides the remedy; it is not decided here.
 */
export function resolveRestore(
  saved: PersistedMode | null,
  lookup: (key: string) => HTMLElement | null,
): RestoreOutcome {
  if (saved === null) return { kind: "none" };
  if (saved.kind === "following") return { kind: "following" };
  const el = lookup(saved.key);
  if (!el) return { kind: "missing", key: saved.key };
  return saved.offset === undefined
    ? { kind: "anchored", el }
    : { kind: "anchored", el, offset: saved.offset };
}
