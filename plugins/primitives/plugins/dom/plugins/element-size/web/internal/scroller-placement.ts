import { useLayoutEffect } from "react";
import {
  afterLayout,
  observeInPhase,
  runAsAfterLayout,
  watchMutations,
  type AfterLayoutRead,
} from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import {
  useEventCallback,
  useLatestRef,
} from "@plugins/primitives/plugins/latest-ref/web";
import { nextFrameRead } from "./element-size";

type RefLike = { readonly current: Element | null };

/**
 * Follow where `region` sits in `scroller`'s content: `onMove` runs after
 * layout, before paint — once when the hook mounts and whenever `content`
 * (what the region draws: its rows) changes identity, in that frame — then, debounced to the next frame's after-layout
 * phase, whenever a box that decides the region's place resizes, or the set
 * of those boxes changes (one replaced, inserted or removed). `onMove`
 * measures the place itself (a `getBoundingClientRect` there is free) and may
 * return a write, like any after-layout read.
 *
 * The boxes that decide the place are every ancestor of the region below the
 * scroller (a box above growing inside one grows it) and every element laid
 * out before the region at each of those levels (one growing at a level whose
 * box cannot grow: the scroller's own children, a fixed-height container); a
 * `display: contents` element draws no box, so its children stand for it.
 *
 * Every region of one scroller shares ONE observer over the union of their
 * boxes, walked once — never an observer per region over its own boxes.
 * Several windowed regions in one scroller (a grouped list: one per group)
 * each had the boxes above them observed for themselves: the region of the
 * k-th group observed the k−1 groups above it, so a grouped table (whose rows
 * are siblings in one grid) observed every row once per group below it, and
 * re-observed them all whenever its rows changed. On
 * `/debug/exhibit-stage/exhibits/in-surface-parts` (eight grouped DataViews,
 * ~160 groups) that was ~6k observers and ~40k `observe()` calls for one load
 * — and every after-layout commit snapshots every live observation. Shared,
 * each box is observed once, and a change re-measures every region of the
 * scroller (a read each, after layout), which is what the boxes decide.
 *
 * `region` is read when the boxes are collected (a stable ref); `scroller`
 * null subscribes nothing.
 */
export function useScrollerPlacement(
  region: RefLike,
  scroller: Element | null,
  onMove: AfterLayoutRead,
  content: unknown,
): void {
  const handler = useEventCallback(onMove);
  const latestRegion = useLatestRef(region);
  // The region's registration in its scroller's tracker: one per scroller,
  // never re-made when `content` changes (a re-made one released and re-observed
  // every box of the scroller).
  useLayoutEffect(() => {
    if (scroller === null) return;
    return joinTracker(scroller, {
      el: () => latestRegion.current.current,
      onMove: handler,
    });
  }, [scroller, handler, latestRegion]);
  // What sits above the region may change with what it draws (its rows):
  // the boxes are collected again and the region measured, this frame.
  useLayoutEffect(() => {
    if (scroller === null) return;
    const tracker = trackers.get(scroller);
    if (tracker === undefined) return;
    tracker.stale = true;
    queueRefresh(tracker);
  }, [scroller, content]);
}

interface Region {
  el: () => Element | null;
  onMove: () => ReturnType<AfterLayoutRead>;
}

interface Tracker {
  scroller: Element;
  regions: Set<Region>;
  observer: ResizeObserver;
  /** Each observed box and its release. */
  observed: Map<Element, () => void>;
  /** Each parent whose child list is watched, and its stop. */
  watched: Map<Node, () => void>;
  /** The boxes must be collected again before the next measure. */
  stale: boolean;
  /** A refresh is queued in this frame's after-layout phase. */
  queued: boolean;
  cancelQueued: () => void;
  /** The refresh a resize asks for, at the next frame. */
  nextFrame: { schedule: () => void; cancel: () => void };
}

const trackers = new Map<Element, Tracker>();

function joinTracker(scroller: Element, region: Region): () => void {
  let tracker = trackers.get(scroller);
  if (tracker === undefined) {
    const made: Tracker = {
      scroller,
      regions: new Set(),
      observer: new ResizeObserver((entries) =>
        runAsAfterLayout(
          () => {
            // A box detached (its subtree replaced above its own parent — what
            // the parent watch cannot see) is delivered as a resize to 0: the
            // boxes are collected again before the regions are measured.
            if (entries.some((e) => !e.target.isConnected)) made.stale = true;
            made.nextFrame.schedule();
          },
          entries.map((e) => e.target),
        ),
      ),
      observed: new Map(),
      watched: new Map(),
      stale: true,
      queued: false,
      cancelQueued: () => {},
      nextFrame: {
        schedule: () => {},
        cancel: () => {},
      },
    };
    made.nextFrame = nextFrameRead(
      () => refresh(made),
      () => regionElements(made),
    );
    tracker = made;
    trackers.set(scroller, made);
  }
  const owner = tracker;
  owner.regions.add(region);
  owner.stale = true;
  return () => {
    owner.regions.delete(region);
    if (owner.regions.size > 0) {
      // Its boxes may no longer be anyone's: dropped at the next collection.
      owner.stale = true;
      return;
    }
    owner.cancelQueued();
    owner.nextFrame.cancel();
    for (const stop of owner.watched.values()) stop();
    for (const release of owner.observed.values()) release();
    owner.observer.disconnect();
    trackers.delete(scroller);
  };
}

function regionElements(tracker: Tracker): Element[] {
  const out: Element[] = [];
  for (const r of tracker.regions) {
    const el = r.el();
    if (el !== null) out.push(el);
  }
  return out;
}

function queueRefresh(tracker: Tracker): void {
  if (tracker.queued) return;
  tracker.queued = true;
  // Under jsdom the read runs at once, and the cancel handed back is a no-op.
  tracker.cancelQueued = afterLayout(
    () => {
      tracker.queued = false;
      tracker.cancelQueued = () => {};
      if (trackers.get(tracker.scroller) !== tracker) return undefined;
      return refresh(tracker);
    },
    () => regionElements(tracker),
  );
}

/** Collect the boxes when stale, then measure every region. */
function refresh(tracker: Tracker): ReturnType<AfterLayoutRead> {
  if (tracker.stale) collect(tracker);
  return moveAll(tracker);
}

function moveAll(tracker: Tracker): ReturnType<AfterLayoutRead> {
  const writes: (() => void)[] = [];
  for (const r of tracker.regions) {
    const write = r.onMove();
    if (typeof write === "function") writes.push(write);
  }
  if (writes.length === 0) return undefined;
  return () => {
    for (const write of writes) write();
  };
}

/** Observe the union of every region's boxes. */
function collect(tracker: Tracker): void {
  tracker.stale = false;
  const regions = regionElements(tracker);
  const next = boxesAbove(regions, tracker.scroller);
  for (const [el, release] of tracker.observed) {
    if (next.has(el)) continue;
    release();
    tracker.observed.delete(el);
  }
  for (const el of next) {
    if (tracker.observed.has(el)) continue;
    // Held back (resized above a delivery by a commit inside it): measured at
    // the next frame, as a delivery would be.
    tracker.observed.set(
      el,
      observeInPhase(tracker.observer, el, tracker.nextFrame.schedule),
    );
  }
  // Every level a box or a region sits at: a box inserted, removed or
  // replaced there changes the set (or moves a region with no box before it).
  const parents = new Set<Node>();
  for (const el of [...tracker.observed.keys(), ...regions])
    if (el.parentNode !== null) parents.add(el.parentNode);
  for (const [parent, stop] of tracker.watched) {
    if (parents.has(parent)) continue;
    stop();
    tracker.watched.delete(parent);
  }
  for (const parent of parents) {
    if (tracker.watched.has(parent)) continue;
    tracker.watched.set(
      parent,
      // Every region measured whether or not the union changed: a region
      // moved among the boxes (groups reordered, each keeping its rows) sits
      // elsewhere while the union of boxes above SOME region stays the same.
      watchMutations(parent, { childList: true }, () => {
        collect(tracker);
        return moveAll(tracker);
      }),
    );
  }
}

/**
 * The boxes that decide where each region sits in `scroller` (see
 * {@link useScrollerPlacement}), for every region at once: each element is
 * visited once, however many regions it is above. A node is marked `walked`
 * once every element laid out before it and every ancestor (with what is laid
 * out before each) is collected or about to be, so a walk reaching one stops
 * there.
 */
export function boxesAbove(
  regions: readonly Element[],
  scroller: Element,
): Set<Element> {
  const out = new Set<Element>();
  const walked = new Set<Element>();
  const addBox = (el: Element) => {
    if (getComputedStyle(el).display !== "contents") {
      out.add(el);
      return;
    }
    for (const child of el.children) addBox(child);
  };
  for (const region of regions) {
    for (
      let node: Element = region, parent = node.parentElement;
      node !== scroller && parent !== null && !walked.has(node);
      node = parent, parent = node.parentElement
    ) {
      walked.add(node);
      for (
        let before = node.previousElementSibling;
        before !== null;
        before = before.previousElementSibling
      ) {
        if (walked.has(before)) {
          // What is laid out before it is collected already; it is not
          // (a region, or a box another region's walk passed only upward).
          addBox(before);
          break;
        }
        walked.add(before);
        addBox(before);
      }
      if (parent !== scroller) out.add(parent);
    }
  }
  return out;
}
