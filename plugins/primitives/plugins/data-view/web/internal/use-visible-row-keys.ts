import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createInViewWatcher } from "@plugins/primitives/plugins/dom/plugins/in-view/web";
import {
  afterLayout,
  watchMutations,
} from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import { findScrollParent } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { usePageStylesApplied } from "@plugins/primitives/plugins/dom/plugins/page-styles/web";
import { VIRTUAL_ROWS_OVERSCAN_PX } from "@plugins/primitives/plugins/virtual-rows/web";
import {
  noteRowsMeasured,
  rowReadLagOn,
  type RowTiming,
} from "@plugins/network/plugins/live/web";
import { HELD_ROW_KEYS_ATTR, type DataViewVisibleRows } from "../../core";

/**
 * The keys of the rows a DataView has on screen: `measuring` until a settled
 * measurement of the rows drawn NOW (see {@link useVisibleRowKeys}), then the
 * set of `[data-row-key]` elements under the container that intersect the
 * viewport.
 */
export type VisibleRowKeys = "measuring" | ReadonlySet<string>;

/** What the rows on screen say: which they are, and how much room each takes. */
export interface RowsOnScreen {
  /** The rows on screen, settled: what pages follow. */
  keys: VisibleRowKeys;
  /**
   * The rows NEAR the screen — within {@link ROW_READ_MARGIN_PX} of the
   * scroller's visible box — published on a throttle
   * ({@link ROW_READ_PUBLISH_MS}), not a settle: what a row's own reads
   * follow (`rowRead`, `LiveRowScope`), so a row is read before it scrolls
   * in. Never what pages follow: a fling would page every page it flies
   * past. A store (one per hook, stable), never a value of this result:
   * it publishes every 200 ms while the list scrolls, and as a value it
   * re-rendered the whole DataView body on each — every section, group
   * header and window of a grouped list (Jukebox's All songs: ~1.2 body
   * renders per wheel notch). Only its reader (`RowReadsHost`) subscribes.
   */
  nearRows: NearRows;
  /**
   * The rows whose pages must stay live: `keys`, plus every row a row on
   * screen holds (a closed fold row's members, `HELD_ROW_KEYS_ATTR`) —
   * counted for paging only, never as on screen (a closed bundle of 80
   * members would read every one of them).
   */
  pagingKeys: VisibleRowKeys;
  /**
   * Each row's ADVANCE, by key, in px: the distance from its top to the top
   * of the next entry of its read (a row or a placeholder), measured whenever
   * both are drawn — so a row's advance is exactly the room it takes in the
   * layout (a list's row height, a gallery's line height on the line's last
   * card and 0 on the others, a group header between two rows counted with
   * the row above it). Kept for every row of the current reads that was
   * ever measured, drawn or not — a windowed list's rows above the window
   * keep the advance they were last drawn at. What a placeholder of released
   * rows is sized by (`usePlaceholderHeights`).
   */
  advances: ReadonlyMap<string, number>;
  /**
   * The mean advance of the rows measured at the last settle that measured
   * any (kept across epochs: the rows change, their size does not); `null`
   * before one did. The fallback for rows never measured.
   */
  rowPitch: number | null;
}

/**
 * The rows near the screen, as a store: the last set published (held while
 * the next is taken — a re-measure after the rows change must not release
 * every row's read), `null` before the first publish and always unless asked
 * for (`useVisibleRowKeys`' `near`).
 */
export interface NearRows {
  get: () => ReadonlySet<string> | null;
  subscribe: (onChange: () => void) => () => void;
}

/** A {@link NearRows} store and its writer; `publish` of the same keys is
 *  no change. */
export function createNearRows(
  initial: ReadonlySet<string> | null = null,
): NearRows & { publish: (next: ReadonlySet<string>) => void } {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    publish: (next) => {
      if (current !== null && sameKeys(current, next)) return;
      current = next;
      for (const l of [...listeners]) l();
    },
  };
}

/**
 * The attribute marking a page placeholder beside its `data-row-key` — what
 * tells it apart from a row where both are measured (the row pitch, the
 * scroll anchor).
 */
export const PAGE_PLACEHOLDER_ATTR = "data-page-placeholder";

/**
 * How long the rows on screen must hold still before they count: a fling
 * crosses every row on its way, and a page it only flew past is not one the
 * user is looking at.
 */
const SETTLE_MS = 250;
/**
 * The longest a change waits for the rows to hold still: a list whose rows
 * never do (a busy feed taking inserts at the head) still publishes this
 * often, so its viewport cannot freeze at the last quiet moment.
 */
const MAX_WAIT_MS = 1000;
/**
 * How far past the scroller's visible box a row counts as near, for its own
 * reads: the virtual list's overscan, so every row a windowed list mounts
 * ahead of the screen is read ahead of it, and no row it has not mounted is
 * counted (a wider margin would name rows not drawn). The bound on a list's
 * row reads: the rows within the viewport and this margin on either side.
 */
export const ROW_READ_MARGIN_PX = VIRTUAL_ROWS_OVERSCAN_PX;
/**
 * How often the near set publishes at most, leading and trailing: a row
 * crossing into the margin is read within this of the crossing, while a fling
 * reads at most one set per period — each bounded by the margin — rather than
 * every row it flies past. Measured (research/2026-12-08-…-on-the-row.md,
 * B0): the strict set's settle kept a row waiting ~300–480 ms (p50) and up to
 * ~1 s after it was seen; its reads then answered in 10–30 ms.
 */
export const ROW_READ_PUBLISH_MS = 200;
const ROW_SELECTOR = "[data-row-key]";

/** A measurement, and the rows it was taken over. */
interface Measured {
  epoch: string;
  keys: ReadonlySet<string>;
  /** `keys` and the rows they hold. */
  paging: ReadonlySet<string>;
}

/**
 * Which rows under `container` are on screen — every view marks each row it
 * draws with `data-row-key` (the row key), so one watcher serves every view,
 * windowed or not. Push-based: an IntersectionObserver over the rows (through
 * the `in-view` primitive), which delivers an entry for each row it is handed
 * and each crossing after; a MutationObserver only ENROLLS the rows a view
 * mounts (a windowed list mounts them as it scrolls). Each entry re-arms ONE
 * settle timer, which publishes `SETTLE_MS` after the last change, and at
 * most `MAX_WAIT_MS` after the first one it has not published.
 *
 * `reads` are the keys of each paged read the rows belong to, in each read's
 * order (rows and the placeholders between them); `null` (nothing paged
 * under it) builds nothing. Their keys are the EPOCH the measurement is
 * matched against: a measurement is only ever handed out for the epoch it
 * was taken in, and only once it can vouch for what is drawn:
 * - a new epoch is `measuring` until a settle that ran after its rows were
 *   committed — an older measurement says nothing about rows that were not
 *   there yet (a head that just landed is not "off screen");
 * - a settle waits while a row it enrolled has had no entry yet (its first
 *   one is on its way);
 * - with no row drawn at all there is nothing to measure — it stays
 *   `measuring` (a skeleton, a view that marks no row), never an empty set.
 *
 * Each settle also measures the ADVANCE of every drawn row whose next entry
 * in its read is drawn too (see {@link RowsOnScreen.advances}).
 */
export function useVisibleRowKeys(
  container: HTMLElement | null,
  reads: readonly (readonly string[])[] | null,
  /**
   * Rows drawn away from their place in the read (a fold row's members,
   * `DataViewFoldedRows.away`): their advance is 0, from the moment they are
   * named, measured or not — and they stay out of the pitch.
   */
  away: ReadonlySet<string> = NO_AWAY,
  /**
   * Measure the rows near the screen too (`nearRows`): the list's rows read
   * on their own. A list measured for its pages alone watches the strict set
   * only.
   */
  near = false,
): RowsOnScreen {
  const epoch = useMemo(
    () =>
      reads === null ? null : reads.map((k) => k.join("\n")).join("\u0000"),
    [reads],
  );
  const [measured, setMeasured] = useState<Measured | null>(null);
  const [sizes, setSizes] = useState<Sizes>(NO_SIZES);
  const [nearRows] = useState(createNearRows);
  // The near watcher's root is the rows' scroller, decided by the page's
  // styles: none is known before they apply.
  const styled = usePageStylesApplied();
  const epochRef = useRef(epoch);
  const readsRef = useRef(reads);
  const awayRef = useRef(away);
  const settleRef = useRef<(() => void) | null>(null);
  const enabled = epoch !== null;
  useEffect(() => {
    if (!enabled || container === null) return;
    if (near && !styled) return;
    const intersecting = new Set<Element>();
    /** Enrolled rows still waiting for their first entry. */
    const unmeasured = new Set<Element>();
    const enrolled = new WeakSet<Element>();
    // The `row-reads` measurement (network/live's `row-read-lag`), `null`
    // when off: when each row was enrolled (drawn) and last came on screen.
    const timing =
      near && rowReadLagOn() ? new WeakMap<Element, number>() : null;
    /** The `row-reads` measurement: each row on screen, from when (its visit). */
    const seen = new Map<string, number>();
    const list = timing === null ? "" : listLabelOf(container);
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** Cancels the after-layout read a fired timer queued. */
    let cancelRead: (() => void) | null = null;
    /** When the oldest change not yet published happened. */
    let pendingSince: number | null = null;
    /**
     * Whether the next change settles before it is published. A list
     * measured only for its rows' own reads (no paged read: `reads` empty)
     * publishes its FIRST measurement as soon as every row has its first
     * entry — a list just mounted is not being flung past, and every row read
     * waits on it. A paged read's viewport always settles (its pages follow
     * it).
     */
    let published = (readsRef.current?.length ?? 0) > 0;
    const publish = () => {
      cancelRead = null;
      for (const el of unmeasured) if (!el.isConnected) unmeasured.delete(el);
      // A row's first entry is on its way: it will settle again.
      if (unmeasured.size > 0) return;
      const ep = epochRef.current;
      if (ep === null) return;
      // Nothing drawn: nothing to say about the rows (not "none of them").
      if (container.querySelector(ROW_SELECTOR) === null) return;
      pendingSince = null;
      published = true;
      const next = new Set<string>();
      const held = new Set<string>();
      for (const el of intersecting) {
        // A row unmounted since it was seen: gone from the screen.
        if (!el.isConnected) {
          intersecting.delete(el);
          continue;
        }
        const key = el.getAttribute("data-row-key");
        if (key !== null) next.add(key);
        // The rows it stands for (a closed fold row's members): their
        // pages stay live with it.
        for (const k of heldKeysOf(el)) held.add(k);
      }
      const paging =
        held.size === 0 ? next : new Set<string>([...next, ...held]);
      setMeasured((prev) =>
        prev !== null &&
        prev.epoch === ep &&
        sameKeys(prev.keys, next) &&
        sameKeys(prev.paging, paging)
          ? prev
          : { epoch: ep, keys: next, paging },
      );
      const reads = readsRef.current;
      // No read's keys (a row read alone asked for the measurement): no
      // advances to measure.
      if (reads !== null && reads.length > 0) {
        const measuredNow = advancesOf(container, reads);
        setSizes((prev) =>
          nextSizes(prev, reads, measuredNow, awayRef.current),
        );
      }
    };
    const settle = () => {
      const now = Date.now();
      pendingSince ??= now;
      if (timer !== null) clearTimeout(timer);
      // A change cancels a publish already queued for the phase too: it
      // would read the rows before this change's (a new epoch's rows not
      // enrolled yet would publish as off screen under that epoch).
      cancelRead?.();
      cancelRead = null;
      // The settle ends in an after-layout read: publishing reads every
      // row's box (advancesOf), which from the timer forced a layout of
      // whatever the last commit left dirty (a desktop window's new app,
      // report-1796753241-dkazgn); after layout it is free.
      timer = setTimeout(
        () => {
          timer = null;
          cancelRead?.();
          cancelRead = afterLayout(publish, () => container);
        },
        published
          ? Math.max(0, Math.min(SETTLE_MS, pendingSince + MAX_WAIT_MS - now))
          : 0,
      );
    };
    // The rows near the screen (`nearRows`): a second watcher over the same
    // rows, its root the rows' scroller widened by the margin, published on
    // a leading + trailing throttle.
    const nearIntersecting = new Set<Element>();
    const nearUnmeasured = new Set<Element>();
    let nearTimer: ReturnType<typeof setTimeout> | null = null;
    let nearPending = false;
    /** Whether a near set was published (false: not yet, or nothing to say). */
    const publishNear = (): boolean => {
      for (const el of nearUnmeasured) {
        if (!el.isConnected) nearUnmeasured.delete(el);
      }
      // A row's first entry is on its way: its entry publishes again.
      if (nearUnmeasured.size > 0) return false;
      // Nothing drawn: nothing to say about the rows (not "none of them").
      if (container.querySelector(ROW_SELECTOR) === null) return false;
      const next = new Set<string>();
      for (const el of nearIntersecting) {
        if (!el.isConnected) {
          nearIntersecting.delete(el);
          continue;
        }
        const key = el.getAttribute("data-row-key");
        if (key !== null) next.add(key);
      }
      if (timing !== null) {
        const rows = new Map<string, RowTiming>();
        for (const el of nearIntersecting) {
          const key = el.getAttribute("data-row-key");
          const drawnAt = timing.get(el);
          if (key !== null && drawnAt !== undefined) {
            rows.set(key, { drawnAt, seenAt: seen.get(key) ?? null });
          }
        }
        noteRowsMeasured(next, { at: performance.now(), list, rows, seen });
      }
      nearRows.publish(next);
      return true;
    };
    const nearChanged = () => {
      if (nearTimer !== null) {
        nearPending = true;
        return;
      }
      nearPending = false;
      publishNear();
      nearTimer = setTimeout(() => {
        nearTimer = null;
        if (nearPending) nearChanged();
      }, ROW_READ_PUBLISH_MS);
    };
    // Constructed before the strict one (a test's fake observer names the
    // last one built).
    const nearWatcher = near
      ? createInViewWatcher(
          (entries) => {
            for (const e of entries) {
              nearUnmeasured.delete(e.target);
              if (e.isIntersecting) nearIntersecting.add(e.target);
              else nearIntersecting.delete(e.target);
            }
            nearChanged();
          },
          {
            root: nearRootOf(container),
            rootMargin: `${ROW_READ_MARGIN_PX}px 0px`,
          },
        )
      : null;
    const watcher = createInViewWatcher((entries) => {
      for (const e of entries) {
        unmeasured.delete(e.target);
        if (e.isIntersecting) intersecting.add(e.target);
        else intersecting.delete(e.target);
        if (timing !== null) {
          // A row's visit on screen starts at its first crossing in.
          const key = e.target.getAttribute("data-row-key");
          if (key !== null) {
            if (!e.isIntersecting) seen.delete(key);
            else if (!seen.has(key)) seen.set(key, e.time);
          }
        }
      }
      settle();
    });
    const enroll = (el: Element) => {
      if (enrolled.has(el)) return;
      enrolled.add(el);
      unmeasured.add(el);
      watcher.observe(el);
      if (nearWatcher !== null) {
        nearUnmeasured.add(el);
        timing?.set(el, performance.now());
        nearWatcher.observe(el);
      }
    };
    const enrollUnder = (node: Node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(ROW_SELECTOR)) enroll(node);
      node.querySelectorAll(ROW_SELECTOR).forEach(enroll);
    };
    enrollUnder(container);
    // Enrolled once per frame (watchMutations), not per delivery: a live
    // list's rows mutate many times a frame.
    const stopMutations = watchMutations(
      container,
      {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-row-key", HELD_ROW_KEYS_ATTR],
      },
      (changes) => {
        if (changes === "overflow") {
          // The records were dropped: every row under the container is
          // enrolled again (an enrolled one is skipped), and any may have
          // been re-keyed.
          enrollUnder(container);
          settle();
          if (nearWatcher !== null) nearChanged();
          return;
        }
        let rekeyed = false;
        for (const r of changes) {
          if (r.type === "attributes") {
            // A row re-keyed in place: no crossing reports it.
            enrollUnder(r.target);
            rekeyed = true;
          } else {
            r.addedNodes.forEach(enrollUnder);
          }
        }
        if (rekeyed) {
          settle();
          if (nearWatcher !== null) nearChanged();
        }
      },
    );
    settleRef.current = settle;
    settle();
    return () => {
      settleRef.current = null;
      if (timer !== null) clearTimeout(timer);
      cancelRead?.();
      if (nearTimer !== null) clearTimeout(nearTimer);
      stopMutations();
      watcher.disconnect();
      nearWatcher?.disconnect();
    };
  }, [container, enabled, near, styled, nearRows]);
  // A new epoch: re-measure — in the commit, so no settle armed before its
  // rows were drawn can publish under it.
  useLayoutEffect(() => {
    epochRef.current = epoch;
    settleRef.current?.();
  }, [epoch]);
  useLayoutEffect(() => {
    readsRef.current = reads;
  }, [reads]);
  // Rows newly named as drawn away take no room at once — not at the next
  // settle: a member that joined a closed fold row off screen is never
  // measured, and its page may be released before anything settles.
  useLayoutEffect(() => {
    awayRef.current = away;
    const r = readsRef.current;
    if (r === null) return;
    setSizes((prev) => nextSizes(prev, r, NO_MEASURED, away));
  }, [away]);
  const current =
    measured !== null && epoch !== null && measured.epoch === epoch
      ? measured
      : null;
  const keys = current === null ? "measuring" : current.keys;
  const pagingKeys = current === null ? "measuring" : current.paging;
  const { advances, rowPitch } = sizes;
  return useMemo(
    () => ({ keys, nearRows, pagingKeys, advances, rowPitch }),
    [keys, nearRows, pagingKeys, advances, rowPitch],
  );
}

/**
 * The near watcher's root: the rows' scroller — an inner scroller clips what
 * is past its edge, so a margin around the viewport would not reach the rows
 * it hides. The document's own scroller is the viewport (`null`): as a root
 * `<html>` measures against its whole, unclipped height.
 */
function nearRootOf(container: HTMLElement): Element | null {
  const found = findScrollParent(container);
  return found === document.scrollingElement ||
    found === document.documentElement
    ? null
    : found;
}

/**
 * What a list is called in the `row-reads` log: the nearest labelled
 * ancestor's label (a sidebar section, a pane), else "unlabelled".
 */
function listLabelOf(container: HTMLElement): string {
  const label = container.closest("[aria-label]")?.getAttribute("aria-label");
  return label != null && label !== "" ? label : "unlabelled";
}

/** The advances kept, and the pitch of the last settle that measured any. */
interface Sizes {
  advances: ReadonlyMap<string, number>;
  rowPitch: number | null;
}

const NO_SIZES: Sizes = { advances: new Map(), rowPitch: null };
const NO_AWAY: ReadonlySet<string> = new Set();
const NO_MEASURED: ReadonlyMap<string, number> = new Map();

/**
 * The advance of every drawn row whose next entry in its read is drawn too:
 * the next entry's top minus the row's. One element per row: a row stamped
 * twice (a drag wrapper around the row's own box) counts as its outer
 * element. A pair with an element not laid out (an empty box) says nothing.
 */
function advancesOf(
  host: HTMLElement,
  reads: readonly (readonly string[])[],
): Map<string, number> {
  const tops = new Map<string, { top: number; placeholder: boolean }>();
  for (const el of host.querySelectorAll(ROW_SELECTOR)) {
    const key = el.getAttribute("data-row-key")!;
    if (tops.has(key)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    tops.set(key, {
      top: rect.top,
      placeholder: el.hasAttribute(PAGE_PLACEHOLDER_ATTR),
    });
  }
  const out = new Map<string, number>();
  for (const keys of reads) {
    for (let i = 0; i + 1 < keys.length; i++) {
      const row = tops.get(keys[i]!);
      const next = tops.get(keys[i + 1]!);
      if (row === undefined || next === undefined || row.placeholder) continue;
      const advance = next.top - row.top;
      if (advance >= 0) out.set(keys[i]!, advance);
    }
  }
  return out;
}

/**
 * The advances after a settle: those just measured, over those kept for the
 * rows still in the reads (a row released from every read is forgotten). A
 * row drawn away from its place (`standIns`: a fold row's member) takes no
 * room there (0), measured or not — measured by its read neighbour, a member
 * drawn in an open group got the distance to a row below the whole group;
 * never measured, a placeholder counted it at the pitch. The pitch is the
 * rows' own, theirs left out.
 */
function nextSizes(
  prev: Sizes,
  reads: readonly (readonly string[])[],
  measured: ReadonlyMap<string, number>,
  standIns: ReadonlySet<string>,
): Sizes {
  const advances = new Map<string, number>();
  for (const keys of reads) {
    for (const k of keys) {
      const a = standIns.has(k) ? 0 : (measured.get(k) ?? prev.advances.get(k));
      if (a !== undefined) advances.set(k, a);
    }
  }
  let sum = 0;
  let n = 0;
  for (const [k, a] of measured) {
    if (standIns.has(k)) continue;
    sum += a;
    n += 1;
  }
  const rowPitch = n > 0 && sum > 0 ? sum / n : prev.rowPitch;
  return sameAdvances(prev.advances, advances) && rowPitch === prev.rowPitch
    ? prev
    : { advances, rowPitch };
}

function sameAdvances(
  a: ReadonlyMap<string, number>,
  b: ReadonlyMap<string, number>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

/** The keys an element holds beside its own ({@link HELD_ROW_KEYS_ATTR}). */
function heldKeysOf(el: Element): readonly string[] {
  const raw = el.getAttribute(HELD_ROW_KEYS_ATTR);
  if (raw === null) return [];
  const keys: unknown = JSON.parse(raw);
  if (!Array.isArray(keys) || keys.some((k) => typeof k !== "string")) {
    throw new Error(
      `[data-view] ${HELD_ROW_KEYS_ATTR} must be a JSON array of row keys, got ${raw}`,
    );
  }
  return keys as string[];
}

function sameKeys(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const k of a) if (!b.has(k)) return false;
  return true;
}

/**
 * The visible rows of one paged read, in its order: the first and last of
 * `keys` (the read's rows, in order) that are on screen — or none of them.
 */
export function visibleRowsOf(
  keys: readonly string[],
  visible: ReadonlySet<string>,
): DataViewVisibleRows {
  let first = -1;
  let last = -1;
  keys.forEach((k, i) => {
    if (!visible.has(k)) return;
    if (first === -1) first = i;
    last = i;
  });
  return first === -1
    ? { kind: "none" }
    : { kind: "rows", first: keys[first]!, last: keys[last]! };
}
