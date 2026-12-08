import { Placed } from "@plugins/primitives/plugins/css/plugins/coords/web";
import { describeElement } from "@plugins/primitives/plugins/css/plugins/viewport-overlay/web";
import { defineReportSink } from "@plugins/primitives/plugins/report-sink/core";
import { lineageOrigin } from "@plugins/primitives/plugins/ui-context/web";
import type { ClassName } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import {
  cn,
  railSpaceProps,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  defaultRangeExtractor,
  measureElement as measureRowElement,
  useVirtualizer,
  type Range,
  type Virtualizer,
  type VirtualItem,
} from "@tanstack/react-virtual";
import { findScrollParent } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { generatesBox } from "@plugins/primitives/plugins/dom/plugins/box-presence/web";
import { usePageStylesApplied } from "@plugins/primitives/plugins/dom/plugins/page-styles/web";
import { useResizeObserver } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { useRowFold } from "@plugins/primitives/plugins/virtual-rows/plugins/row-fold/web";

/**
 * How far past the viewport a window draws, in px, on each side: the distance
 * a scroll can cover before a row it brings in is drawn. A distance, never a
 * row count — eight rows were 290 px of list rows but 1,840 px of gallery
 * lines, which drew every short section of a grouped gallery whole. The
 * window's rows are that distance in rows of the size the rows measured.
 */
export const OVERSCAN_PX = 320;

/** How far past its window a fold in flight draws (rows) — enough for any
 *  viewport's worth of rows sliding through, without drawing a whole subtree. */
const MAX_DRAW_PAST_END = 60;

/**
 * The attribute a measured row carries: its item KEY (`getKey`), which the
 * window looks its index up by. Never its index: a row stamped with its
 * position re-renders whenever a row above it comes or goes, which a memoized
 * row (data-table's) must not. A measured element without it throws.
 */
const VIRTUAL_KEY_ATTR = "data-virtual-key";

/** The props that mark a windowed row with its item key (`VIRTUAL_KEY_ATTR`),
 *  spread on the element given the window's measure ref. */
export function virtualKeyProps(key: string): {
  [VIRTUAL_KEY_ATTR]: string;
} {
  return { [VIRTUAL_KEY_ATTR]: key };
}

export interface VirtualRowsProps<T> {
  items: readonly T[];
  /** Estimated px per row; dynamic measurement refines it after mount. */
  estimateSize: number;
  /** Rows rendered beyond the viewport on each side. Default 8. */
  overscan?: number;
  getKey: (item: T, index: number) => string;
  /** Applied to each absolute-positioned row wrapper (e.g. horizontal inset). */
  itemClassName?: ClassName;
  /**
   * The key of the item to reveal (host-driven selection reveal): scrolled to
   * (align: auto — only when off-screen) once when it becomes the reveal key,
   * or once it first appears in `items`. Rows inserted or removed around it
   * later (a folder expanded above it) never scroll back to it.
   */
  revealKey?: string | null;
  /**
   * Item keys that must stay rendered even when scrolled out of the window.
   * They render at their true measured offset (so they're invisible off-screen
   * but remain in the DOM). The use case is an in-progress @dnd-kit drag whose
   * source row would otherwise unmount mid-gesture — unregistering its
   * draggable and cancelling the drop. Keep it pinned for the drag's duration.
   */
  keepMounted?: readonly string[];
  /**
   * Item key whose wrapper is lifted onto the `drag` z-layer. Each wrapper is
   * transformed, so it is its own stacking context and nothing inside it can
   * paint over a later sibling wrapper (or a sticky header); a row dragged
   * across its neighbours (sortable reorder) needs its wrapper lifted instead.
   * Pass the active drag id while a drag is in flight, nothing otherwise.
   */
  raisedKey?: string;
  /**
   * The open disclosures `items` were flattened under (a tree's expanded ids)
   * — present, a change of `items` that comes with a flip here FOLDS: revealed
   * rows grow in, hidden ones fold out, the rows below slide (`row-fold`).
   * Absent: the list has no disclosures and every change lands as is.
   */
  openKeys?: ReadonlySet<string>;
  /** Lines drawn in place of rows not listed yet (a lazy node's placeholder):
   *  rows that later land in their place fold in (`useRowFold`). */
  isStandIn?: (item: T) => boolean;
  /** What `items` is a window of (a view's filter, sort, search): while it
   *  holds, rows that only leave the list fold out (`useRowFold`). */
  query?: string;
  /** Keys the owner lists elsewhere (another section): a row moving there
   *  does not fold out of this list. */
  listedElsewhere?: ReadonlySet<string>;
  /**
   * One row. `drawn` is every row the list draws — `items` plus the rows
   * still folding away (`useRowFold`) — and `index` is `item`'s place in it,
   * so a row's look that depends on its neighbours is read from what is
   * drawn, never from `items` (a row folding out is in `drawn` only).
   */
  children: (item: T, index: number, drawn: readonly T[]) => ReactNode;
}

export interface UseVirtualRowsOptions<T> {
  items: readonly T[];
  /**
   * Estimated px per row — one size for every row, or a per-index size for rows
   * whose heights are known up front (e.g. laid-out systems of a score). Dynamic
   * measurement refines it after mount.
   */
  estimateSize: number | ((index: number) => number);
  /** Rows rendered beyond the viewport on each side. Default: as many as
   *  fill `OVERSCAN_PX` at the rows' measured size. */
  overscan?: number;
  getKey: (item: T, index: number) => string;
  /** The key of the item to reveal — once per key, never again on an index shift (see `VirtualRowsProps.revealKey`). */
  revealKey?: string | null;
  /** Item keys that must stay rendered even when scrolled out of the window. */
  keepMounted?: readonly string[];
  /**
   * Rows drawn past the window's end on top of `overscan` — while a fold is
   * in flight, the rows it slides up through the viewport (or the ones it
   * pushes down out of it) must exist. Default 0.
   */
  drawPastEnd?: number;
}

export interface UseVirtualRowsResult {
  /** Attach to the element whose top marks the start of the virtual region;
   *  scrollMargin is measured from it. */
  measureRef: RefObject<HTMLDivElement | null>;
  virtualizer: Virtualizer<HTMLElement, Element>;
  virtualItems: VirtualItem[];
  totalSize: number;
  scrollMargin: number;
  /**
   * While the first row's real size is not known yet (the first commit, when
   * the window draws nothing — the virtualizer waits for its scroller): the
   * ref to put on one invisible render of `items[0]`, measured before paint
   * to become the estimate. `null` otherwise (render no probe).
   */
  probe: ((el: Element | null) => void) | null;
}

/**
 * Where the region starts in its scroller's content, or `null` while it has
 * no box (it sits under `display: none` — a collapsed section that keeps its
 * rows mounted): its rect is then all zeros, which reads as a margin, and
 * every row "above the reader" — so opening the section scrolled the list by
 * each row's first real size (the Queue sidebar's header jumping up by
 * 4 × 32 px). No box, no margin.
 */
function regionMargin(sizer: Element, scroller: Element): number | null {
  if (!generatesBox(sizer)) return null;
  return (
    sizer.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop
  );
}

/**
 * The boxes whose size decides where `sizer` sits in `scroller`: every
 * ancestor below the scroller (a box above the region growing inside one
 * grows it) and every element laid out before the sizer at each of those
 * levels (one growing at a level whose box cannot grow — the scroller's own
 * children, a fixed-height container). A `display: contents` element draws
 * no box, so its children stand for it.
 */
function boxesAbove(sizer: Element, scroller: Element): Element[] {
  const out: Element[] = [];
  const addBox = (el: Element) => {
    if (getComputedStyle(el).display !== "contents") {
      out.push(el);
      return;
    }
    for (const child of el.children) addBox(child);
  };
  for (
    let node: Element = sizer, parent = node.parentElement;
    node !== scroller && parent !== null;
    node = parent, parent = node.parentElement
  ) {
    for (
      let before = node.previousElementSibling;
      before !== null;
      before = before.previousElementSibling
    ) {
      addBox(before);
    }
    if (parent !== scroller) out.push(parent);
  }
  return out;
}

const NO_ITEMS: VirtualItem[] = [];

/**
 * A window that drew rows across a scroller taller than the screen (see
 * `unboundedOverdraw`): its scroller grows with its content, so nothing is
 * windowed. Plain data — a report is a POST, read long after the elements
 * are gone.
 */
export interface UnboundedWindowFault {
  /** Where the list is written: the innermost UI-context node above it
   *  (`lineageOrigin`), the one stable name a generic list has. */
  origin?: string;
  /** The full lineage path (per-instance ids: never fingerprinted). */
  originPath?: string;
  /** The innermost region it sits in (`apps.places.places-map#pane`): what
   *  tells apart two hosts of one generic list contribution. */
  region?: string;
  /** The scroller, described (`div.overflow-auto.part-reset…`). */
  scroller: string;
  /** Rows drawn, out of the list's rows. */
  rows: number;
  items: number;
  /** The drawn rows' extent, the scroller's viewport and the screen, in px. */
  extent: number;
  viewportHeight: number;
  screenHeight: number;
  /** The whole finding as one sentence, with what to do. */
  message: string;
}

/**
 * Where an unbounded window goes. A primitive never imports `reports`:
 * `reports/unbounded-window` drains it into a filed report. Never
 * `reportError` — an error event raised inside a click's dispatch (a click
 * that mounts the list) reads as the click failing and toasts the user, and
 * every window would share one crash fingerprint.
 */
export const unboundedWindowReportSink = defineReportSink<UnboundedWindowFault>(
  "primitives/plugins/virtual-rows:unboundedWindowReportSink",
);

/**
 * Whether a window's drawn rows show its scroller does not bound them: the
 * scroller's viewport is taller than the screen (no box that scrolls can be
 * — a bounded one is clipped by the screen), AND the rows it drew span more
 * than a screen beyond what a screen-high viewport plus the overscan draws on
 * both sides. Both, so a list whose rows all fit in a tall box draws nothing
 * wasted and passes, and a bounded window with a large caller overscan
 * (Sonata's notation: 4 systems) never trips on its viewport. Pinned
 * (`keepMounted`) rows sit anywhere and are left out. `null` when bounded.
 */
export function unboundedOverdraw({
  viewportHeight,
  screenHeight,
  drawn,
  pinned,
}: {
  viewportHeight: number | null;
  screenHeight: number;
  drawn: readonly VirtualItem[];
  pinned: readonly number[];
}): {
  rows: number;
  extent: number;
  viewportHeight: number;
  screenHeight: number;
} | null {
  if (viewportHeight === null || screenHeight <= 0) return null;
  if (viewportHeight <= screenHeight) return null;
  let first: VirtualItem | null = null;
  let last: VirtualItem | null = null;
  let rows = 0;
  for (const item of drawn) {
    if (pinned.includes(item.index)) continue;
    rows++;
    if (first === null || item.start < first.start) first = item;
    if (last === null || item.end > last.end) last = item;
  }
  if (first === null || last === null) return null;
  const extent = last.end - first.start;
  if (extent <= 2 * screenHeight + 2 * OVERSCAN_PX) return null;
  return { rows, extent, viewportHeight, screenHeight };
}

/**
 * Whether a window's region — `[top, bottom)` in its scroller's content
 * coordinates — lies within `OVERSCAN_PX` of the scroller's visible box
 * (`offset`, `height`).
 */
function regionNear(
  top: number,
  bottom: number,
  offset: number,
  height: number,
): boolean {
  return bottom > offset - OVERSCAN_PX && top < offset + height + OVERSCAN_PX;
}

/**
 * Headless windowing engine shared by `VirtualRows` and the data-table body.
 * Discovers the scroll container at runtime (`findScrollParent`) rather than
 * threading it in, so windowing works whether the consumer owns its scroll
 * (surface mode) or is embedded inside a larger scroller. When the region does
 * not start at the top of that scroller (a toolbar / tab strip sits above it),
 * `scrollMargin` offsets the windowing by the measured gap.
 */
export function useVirtualRows<T>({
  items,
  estimateSize,
  overscan: overscanRows,
  getKey,
  revealKey,
  keepMounted,
  drawPastEnd = 0,
}: UseVirtualRowsOptions<T>): UseVirtualRowsResult {
  "use no memo";
  // "use no memo" -- @tanstack/react-virtual returns a mutable Virtualizer whose state mutates outside React's render cycle (incompatible-library); compiling it risks stale windowed rows.
  const measureRef = useRef<HTMLDivElement>(null);
  // The scroller, with the viewport size it had when found: handed to the
  // virtualizer as its `initialRect`, so the first render that enables it
  // already draws the window. Without it the virtualizer computes an empty
  // range (a 0 px viewport) and re-renders itself once its observer reports
  // the size — one more commit, and one more forced layout, per window that
  // mounts (a search result set crossing a windowing threshold).
  const [scroller, setScroller] = useState<{
    el: HTMLElement;
    rect: { width: number; height: number };
  } | null>(null);
  const scrollEl = scroller?.el ?? null;
  const [scrollMargin, setScrollMargin] = useState(0);
  // The first commit renders no window (the virtualizer waits for its
  // scroller), so the caller renders one invisible probe of a real row
  // instead (`probe`), measured here before paint: the window's first
  // estimate is the height rows really have under the current theme, not a
  // constant. A wrong one misplaces every not-yet-measured row above the
  // viewport — a list that becomes windowed while scrolled (a tree opening a
  // big folder, a table growing past its windowing threshold) would shift
  // its visible rows by the accumulated error.
  const probeRef = useRef<Element | null>(null);
  const setProbe = useCallback((el: Element | null) => {
    probeRef.current = el;
  }, []);
  const [probedSize, setProbedSize] = useState<number | null>(null);
  useLayoutEffect(() => {
    const probe = probeRef.current;
    if (probe === null) return;
    const height = probe.getBoundingClientRect().height;
    if (height > 0) setProbedSize(height);
  }, []);
  // The size the first row measured had — the estimate for every row not
  // measured yet (see `estimateSize` below). A box, not state: it is read by
  // the virtualizer, never rendered.
  const [learnedSize] = useState<{ size: number | null }>(() => ({
    size: null,
  }));
  // The items `scrollMargin` was last measured with (see the adjustment gate
  // below the virtualizer).
  const [marginItems, setMarginItems] = useState<readonly T[] | null>(null);
  // Whether the region was near the viewport at the last scroll (the
  // listener below): set to re-render when it flips, read nowhere — the
  // render reads the virtualizer's own numbers.
  const [, setNearAtScroll] = useState(true);

  // Indexes of the pinned (keepMounted) items. Empty (cheap early-out) whenever
  // nothing is pinned, which is the common, non-dragging case.
  const pinnedIndexes = useMemo(() => {
    if (!keepMounted || keepMounted.length === 0) return [];
    const want = new Set(keepMounted);
    const out: number[] = [];
    items.forEach((item, i) => {
      if (want.has(getKey(item, i))) out.push(i);
    });
    return out;
  }, [keepMounted, items, getKey]);

  // Force the pinned indexes into the rendered range on top of the windowed
  // range, so a pinned row stays mounted (at its real offset) even far outside
  // the viewport.
  const rangeExtractor = useCallback(
    (range: Range) => {
      const base = defaultRangeExtractor(
        drawPastEnd === 0
          ? range
          : {
              ...range,
              endIndex: Math.min(range.count - 1, range.endIndex + drawPastEnd),
            },
      );
      if (pinnedIndexes.length === 0) return base;
      const set = new Set(base);
      for (const i of pinnedIndexes) {
        if (i >= 0 && i < items.length) set.add(i);
      }
      return [...set].sort((a, b) => a - b);
    },
    [pinnedIndexes, items.length, drawPastEnd],
  );

  // Resolve the scroll container and the region's offset within it once mounted
  // (refs are attached by layout-effect time) and the page's stylesheet applies
  // (before it, no ancestor scrolls yet: a tab loaded in the background mounts
  // first, and the container would be the document). A layout effect runs before
  // paint, so the windowed rows appear without a blank frame. Everything the
  // window needs is measured here, in one layout read, and set in one batch:
  // the next commit draws the final window (the margin's items too — the
  // resize observer's first measure, below, then changes nothing).
  const styled = usePageStylesApplied();
  useLayoutEffect(() => {
    const sizer = measureRef.current;
    if (!sizer || !styled) return;
    const parent = findScrollParent(sizer);
    setScroller({
      el: parent,
      // What virtual-core's own rect observer reads (`clientWidth/Height`).
      rect: { width: parent.clientWidth, height: parent.clientHeight },
    });
    // A region with no box yet (mounted in a collapsed section) has no
    // margin: it is measured when its box appears (the observer below).
    const margin = regionMargin(sizer, parent);
    if (margin !== null) {
      setScrollMargin(margin);
      setMarginItems(items);
    }
    // Mount only (once styled): later changes are the resize observer's (below).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the items the mount measured the margin for; every later items change is re-measured by the observer
  }, [styled]);

  // The region's offset moves whenever content ABOVE it changes height — with
  // the rows (a paged list's far pages swapped for a placeholder before it,
  // or back) or without them (another section's placeholders above this
  // one). So it is re-measured in the commit that changes the items (the
  // observer's synchronous measure on re-subscribe) and whenever a box that
  // decides it resizes (see
  // `boxesAbove`), and the window keeps tracking the rows it draws rather
  // than where they started. The boxes are re-collected with the items (what
  // sits above the region changes with what is drawn) and by the observer
  // itself whenever one is replaced, inserted or removed without the items
  // changing (a toolbar band remounting as the pane narrows).
  useResizeObserver(
    () => {
      const sizer = measureRef.current;
      return sizer === null || scrollEl === null
        ? null
        : boxesAbove(sizer, scrollEl);
    },
    () => {
      const sizer = measureRef.current;
      if (!sizer || scrollEl === null) return;
      const margin = regionMargin(sizer, scrollEl);
      // The region lost its box (its section collapsed): the margin is not
      // known until it has one again, and no size learned meanwhile scrolls
      // the reader (the adjustment gate below). Its box coming back resizes
      // an ancestor this observer watches, which measures it then.
      if (margin === null) {
        setMarginItems(null);
        return;
      }
      setScrollMargin((prev) => (prev === margin ? prev : margin));
      setMarginItems(items);
    },
    { deps: [items, scrollEl] },
  );

  // Where each item key sits in `items`: a row is found by the key it
  // carries (`VIRTUAL_KEY_ATTR`), so it never has to carry its position.
  const indexByKey = useMemo(() => {
    const out = new Map<string, number>();
    items.forEach((item, i) => {
      const key = getKey(item, i);
      // Two rows under one key would measure as one (and share a React key).
      if (out.has(key))
        throw new Error(`Two windowed rows share the key ${key}`);
      out.set(key, i);
    });
    return out;
  }, [items, getKey]);

  // The size a row has (measured, else probed, else the caller's guess): what
  // the default overscan distance is counted in.
  const rowSize =
    learnedSize.size ??
    probedSize ??
    (typeof estimateSize === "number" ? estimateSize : estimateSize(0));

  // eslint-disable-next-line react-hooks/incompatible-library -- @tanstack/react-virtual is genuinely compiler-incompatible (returns a mutable Virtualizer mutated outside render); this hook is the sanctioned exempt, opted out of compilation via the "use no memo" directive above.
  const virtualizer = useVirtualizer({
    count: items.length,
    // Off until the scroller is known. The virtualizer WRITES its initial offset
    // to the scroller the moment it attaches, and caches that offset the first
    // time it renders enabled — so it must not render enabled before it can
    // read where the scroller already is. Otherwise a list that becomes
    // windowed inside an already-scrolled container (a tree opening a folder
    // past its windowing threshold) is thrown back to the top.
    enabled: scrollEl !== null,
    getScrollElement: () => scrollEl,
    initialOffset: () => scrollEl?.scrollTop ?? 0,
    initialRect: scroller?.rect,
    // One size for every row: the size the first row measured turned out to
    // have, once one did — `estimateSize` is only a first guess (the table's
    // constant). A wrong estimate is paid every time the window reaches a
    // row it never drew: the rows below it shift by the difference, and one
    // first drawn above the reader (a step longer than the overscan) has the
    // virtualizer scroll by the difference — the reader sees the list jolt
    // by it, a row at a time (measured: 5 px per row, a 36 px guess for 31 px
    // table rows, tens of px per step).
    estimateSize:
      typeof estimateSize === "number"
        ? () => learnedSize.size ?? probedSize ?? estimateSize
        : estimateSize,
    measureElement: (el, entry, instance) => {
      const size = measureRowElement(el, entry, instance);
      // A row with no box (its section collapsed, the rows kept mounted)
      // measures 0, which is not its size: it keeps the one it has, so the
      // region keeps its extent and opening it changes no row's size.
      if (size === 0 && !generatesBox(el)) {
        const index = instance.indexFromElement(el);
        return (
          instance.measurementsCache[index]?.size ??
          instance.options.estimateSize(index)
        );
      }
      if (learnedSize.size === null && size > 0) learnedSize.size = size;
      return size;
    },
    overscan: overscanRows ?? Math.max(1, Math.ceil(OVERSCAN_PX / rowSize)),
    getItemKey: (index) => getKey(items[index]!, index),
    rangeExtractor,
    scrollMargin,
  });

  // The commit that changes the items renders the window against the margin
  // measured for the OLD items — the margin is re-measured in that commit's
  // layout phase, after the rows it drew were measured. When content above
  // changed with the items (a page of rows above released into a
  // placeholder), that window is a page away from the viewport, and its rows,
  // measured for the first time, sit "above the scroll offset" by the
  // stale numbers: the virtualizer would scroll to compensate for rows that
  // are not above the reader at all — from its own cached offset, which a
  // scroll not yet reported to it makes the offset BEFORE that scroll, so it
  // scrolled the reader back by the whole step (−700 px, measured). Until
  // the margin is measured for the items drawn, a size it learns adjusts
  // nothing; the window is redrawn at the true margin before paint.
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange =
    marginItems === items ? undefined : () => false;
  // Every index virtual-core reads off a row element (its ref callback, its
  // ResizeObserver entries) comes from the row's key, looked up in the items
  // of the latest render — set here, like the options `useVirtualizer` sets
  // in render. A row whose key left the items is out of range (-1), as a
  // stale `data-index` was.
  virtualizer.indexFromElement = (node) => {
    const key = node.getAttribute(VIRTUAL_KEY_ATTR);
    if (key === null)
      throw new Error(
        `A windowed row was measured without its ${VIRTUAL_KEY_ATTR} (its item key)`,
      );
    return indexByKey.get(key) ?? -1;
  };

  // The reveal is keyed on the item, not its index: an index shift (rows
  // inserted above it — a folder expanded while the selected row is scrolled
  // away) is the reader browsing, never a reason to scroll back to it. The key
  // last revealed is remembered so each one is revealed exactly once — when
  // it becomes the reveal key, or when it first appears (a selection whose row
  // loads later).
  const revealedKey = useRef<string | null>(null);
  const revealIndex =
    revealKey == null
      ? -1
      : items.findIndex((item, i) => getKey(item, i) === revealKey);
  useEffect(() => {
    if (revealKey == null) {
      revealedKey.current = null;
      return;
    }
    if (scrollEl === null || revealIndex < 0) return;
    if (revealedKey.current === revealKey) return;
    revealedKey.current = revealKey;
    virtualizer.scrollToIndex(revealIndex, { align: "auto" });
  }, [scrollEl, revealKey, revealIndex, virtualizer]);

  // While disabled the virtualizer measures nothing (total size 0); hold the
  // sizer at its estimated extent so the content never collapses — a collapse
  // would clamp the scroller's position before the virtualizer can read it.
  const totalSize =
    scrollEl === null
      ? typeof estimateSize === "number"
        ? items.length * (probedSize ?? estimateSize)
        : items.reduce<number>((sum, _, i) => sum + estimateSize(i), 0)
      : virtualizer.getTotalSize();

  // A window whose whole region is farther than the overscan distance from
  // the viewport draws no rows (the pinned ones aside). virtual-core always
  // draws its range's nearest row plus the overscan — so a short section
  // below the fold, or one scrolled past, was drawn whole, and a grouped
  // surface of short sections mounted every row it windowed. Read from the
  // virtualizer's own numbers in render (no frame drawn without the rows of
  // a region on screen); the scroll listener below re-renders when the
  // region crosses that distance, which virtual-core does not (its range
  // indexes stay at the region's edge while it is away).
  // Near or not, from the virtualizer's own numbers — the render and the
  // listeners below read the SAME inputs (virtual-core's offset can differ
  // from the element's `scrollTop`: a held or pending anchor, a read-back
  // write), so they never disagree into a region left blank.
  const nearNow = (): boolean => {
    const offset = virtualizer.scrollOffset;
    const height = virtualizer.scrollRect?.height ?? scroller?.rect.height;
    if (offset === null || height === undefined) return true;
    return regionNear(
      scrollMargin,
      scrollMargin + virtualizer.getTotalSize(),
      offset,
      height,
    );
  };
  const near = nearNow();
  const latestNearNow = useLatestRef(nearNow);
  useEffect(() => {
    if (scrollEl === null) return;
    // The document's own scroller reports its scrolls on the window.
    const isDocument =
      scrollEl === document.scrollingElement ||
      scrollEl === document.documentElement;
    const target: EventTarget = isDocument ? window : scrollEl;
    // virtual-core's own listener (attached when the virtualizer mounted,
    // in a layout effect — before this one) has updated its offset.
    const onScroll = () => setNearAtScroll(latestNearNow.current());
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => target.removeEventListener("scroll", onScroll);
  }, [scrollEl, latestNearNow]);
  // A viewport that grows (or shrinks) without a scroll can bring a region
  // within reach too. Debounced to the next frame: virtual-core's own
  // observer has updated its `scrollRect` by then.
  useResizeObserver(
    () => scrollEl,
    () => setNearAtScroll(latestNearNow.current()),
    { deps: [scrollEl] },
  );
  const allItems = virtualizer.getVirtualItems();
  const virtualItems = near
    ? allItems
    : pinnedIndexes.length === 0
      ? NO_ITEMS
      : allItems.filter((item) => pinnedIndexes.includes(item.index));

  // A window draws about a screen of rows: what its scroller shows, plus the
  // overscan. When the scroller grows with its content instead of bounding
  // it, its viewport is the whole region and every row is drawn — silently
  // (Places' phone sheet: a 34,140 px scroller, all 449 rows, ~15k elements,
  // a 0.6–0.9 s load task). Checked after each commit from the virtualizer's
  // own numbers (no layout read), reported once per window.
  // Compensates for: the window takes its viewport from the scroller it finds by style, and cannot tell a box that bounds its content from one that grows with it (redesign: task-1796748612-onii6d).
  const reportedUnbounded = useRef(false);
  useEffect(() => {
    if (reportedUnbounded.current || scrollEl === null || drawPastEnd > 0)
      return;
    const overdraw = unboundedOverdraw({
      viewportHeight: virtualizer.scrollRect?.height ?? null,
      // The device's screen, in CSS px: no layout read (the check runs every
      // commit), never shorter than the window, and blind to pinch-zoom and
      // the keyboard (`innerHeight` is the visual viewport on iOS).
      screenHeight: window.screen.height,
      drawn: virtualItems,
      pinned: pinnedIndexes,
    });
    if (overdraw === null) return;
    reportedUnbounded.current = true;
    const scroller = describeElement(scrollEl);
    unboundedWindowReportSink.emit({
      ...(measureRef.current === null ? {} : lineageOrigin(measureRef.current)),
      scroller,
      rows: overdraw.rows,
      items: items.length,
      extent: overdraw.extent,
      viewportHeight: overdraw.viewportHeight,
      screenHeight: overdraw.screenHeight,
      message:
        `A windowed list drew ${overdraw.rows} of ${items.length} rows ` +
        `(${Math.round(overdraw.extent)} px) because its scroller ` +
        `<${scroller}> is ${Math.round(overdraw.viewportHeight)} px tall on a ` +
        `${overdraw.screenHeight} px screen: the scroller grows with its ` +
        `content instead of bounding it, so nothing is windowed. Bound it: ` +
        `every box between the scroller and a box of known height must pass ` +
        `the height down (a flex column with flex-1 min-h-0, or h-full), and ` +
        `a sideways scroller (overflow-x-auto, which computes overflow-y: ` +
        `auto too) must not sit between the rows and the box that scrolls ` +
        `them vertically.`,
    });
  });

  return {
    measureRef,
    virtualizer,
    virtualItems,
    totalSize,
    scrollMargin,
    // Only before the scroller is found — the one commit the probe is
    // measured in (the mount's layout effect). Later, a window with no row
    // drawn (a region away from the viewport) is not a window waiting for
    // its estimate: a caller drawing the probe as a real row (data-table)
    // would draw row 0 twice.
    probe:
      typeof estimateSize === "number" &&
      probedSize === null &&
      scroller === null &&
      items.length > 0
        ? setProbe
        : null,
  };
}

/**
 * Windowed renderer shared by data-view's flat views. Renders only the rows
 * intersecting the host's scroll viewport (+overscan) inside a full-height
 * sizer, so a large data source stays cheap to render and scroll. Rows are
 * dynamically measured (variable heights supported).
 *
 * The scroll element is discovered at runtime (`findScrollParent`) rather than
 * threaded in, so the same component windows correctly whether the data-view
 * owns its scroll (surface mode) or is embedded inside a larger scroller. When
 * the list does not start at the top of that scroller (a toolbar / tab strip
 * sits above it), `scrollMargin` offsets the windowing by the measured gap.
 */
export function VirtualRows<T>({
  items,
  estimateSize,
  overscan,
  getKey,
  itemClassName,
  revealKey,
  keepMounted,
  raisedKey,
  openKeys,
  isStandIn,
  query,
  listedElsewhere,
  children,
}: VirtualRowsProps<T>): ReactNode {
  const fold = useRowFold({
    items,
    getKey,
    openKeys,
    isStandIn,
    query,
    listedElsewhere,
  });
  const drawn = fold.items;
  const {
    measureRef,
    virtualizer,
    virtualItems,
    scrollMargin,
    totalSize,
    probe,
  } = useVirtualRows({
    items: drawn,
    estimateSize,
    overscan,
    getKey,
    revealKey,
    keepMounted,
    drawPastEnd: Math.min(fold.inFlight, MAX_DRAW_PAST_END),
  });

  return (
    // The windowing sizer: a `relative` positioning host whose height is the full
    // virtual extent, anchoring each row at its measured offset (`top`). No
    // suppression needed — `no-adhoc-layout` deliberately leaves positioning
    // CONTEXT (`relative`/`static`) and sizing (`w-full`) alone.
    <div
      ref={measureRef}
      {...fold.hostProps}
      // Its height places the rows, in an icon rail too.
      {...railSpaceProps}
      className="relative w-full"
      style={{ height: totalSize }}
    >
      {probe !== null && virtualItems.length === 0 && (
        <Placed
          ref={probe}
          aria-hidden
          inert
          x={{ start: 0, end: 0 }}
          y={{ start: 0 }}
          className={cn(itemClassName, "invisible")}
        >
          {children(drawn[0]!, 0, drawn)}
        </Placed>
      )}
      {virtualItems.map((vi) => (
        // Each windowed row spans the sizer's width and sits at its measured
        // offset — a plain inset (`top`), never a `translate`: a sticky box
        // inside a row (an open fold row's header, an open detail's row) is
        // pinned in the untranslated layout and then moved by the translation,
        // so it stuck that far below its place (an open bundle's header in
        // the middle of its members, 206 px down on Mail). A fold moves the
        // row with `transform` while it slides.
        <Placed
          key={vi.key}
          {...fold.rowProps(String(vi.key))}
          {...virtualKeyProps(String(vi.key))}
          ref={virtualizer.measureElement}
          x={{ start: 0, end: 0 }}
          y={{ start: vi.start - scrollMargin }}
          layer={vi.key === raisedKey ? "drag" : undefined}
          className={itemClassName}
        >
          {children(drawn[vi.index]!, vi.index, drawn)}
        </Placed>
      ))}
    </div>
  );
}
