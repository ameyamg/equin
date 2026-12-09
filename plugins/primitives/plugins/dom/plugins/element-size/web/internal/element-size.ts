import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type DependencyList,
} from "react";
import {
  afterLayout,
  commitInPhase,
  observeInPhase,
  runAsAfterLayout,
  watchMutations,
  type AfterLayoutRead,
  type AfterLayoutSubject,
} from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import {
  useEventCallback,
  useLatestRef,
} from "@plugins/primitives/plugins/latest-ref/web";

export type ElementSize = { width: number; height: number };

type RefLike = { readonly current: Element | null };

/**
 * What to observe. A ref (or array of refs) is read at effect time — stable
 * `RefObject`s, so the observer subscribes once. A getter is also called at
 * effect time and may return a lazily-resolved node (e.g. an `offsetParent` or
 * `parentElement`) or several nodes. Re-subscription is driven by `deps`, not by
 * the target's identity, so an inline getter never re-subscribes every render.
 *
 * The target is re-resolved (the latest one passed) whenever the DOM around
 * what it resolved to changes — a target detached, or the child list of an
 * observed target's parent changed (a box replaced, one inserted beside it) —
 * so a getter naming DOM the caller does not own keeps observing what it names
 * now, not the elements it named when `deps` last changed.
 */
export type ResizeTarget =
  | RefLike
  | readonly RefLike[]
  | (() => Element | readonly Element[] | null | undefined);

function resolveTargets(target: ResizeTarget): Element[] {
  if (typeof target === "function") {
    const resolved = target();
    if (!resolved) return [];
    return (Array.isArray(resolved) ? resolved : [resolved]).filter(
      (el): el is Element => el != null,
    );
  }
  const refs = Array.isArray(target) ? target : [target as RefLike];
  return refs
    .map((ref) => ref.current)
    .filter((el): el is Element => el != null);
}

/**
 * The single sanctioned home for the "observe element size via `ResizeObserver`"
 * idiom that was hand-rolled across the repo. Runs `onResize`:
 *
 * - **once on mount** (and when `deps` change), in the frame's after-layout
 *   phase (`dom/after-layout`): after the browser's own style/layout pass and
 *   before paint, batched with every other read — no first-paint flash, and no
 *   forced style recalc on React's commit path. The `target` getter is resolved
 *   there too, so it may read layout (`offsetParent`). Under jsdom the phase
 *   runs at once: the synchronous measure a test asserts after render,
 * - then on every observed resize, **debounced to the next frame** by default
 *   (coalesces bursts and sidesteps the "ResizeObserver loop completed"
 *   warning) — in that frame's after-layout phase, never in its animation
 *   callbacks, which run before its style/layout: a read there paid the whole
 *   recalc the previous commit left dirty (50–133 ms in the frames after an
 *   app switch, report-1796597581-e8nnxm) — see {@link nextFrameRead},
 * - and when the observed set itself changes: an element detached, inserted
 *   or removed at an observed target's level is re-resolved through `target`
 *   in the after-layout phase, and `onResize` runs if the set moved (a box
 *   removed from a fixed-height level resizes nothing observed, yet moves what
 *   sits after it).
 *
 * `onResize` may return a write (a DOM mutation built from what it read): in
 * the after-layout phase it runs after every read of the batch, so it never
 * dirties style between two other readers' reads.
 *
 * `onResize` is stabilised internally ({@link useEventCallback}), so it always
 * sees the latest closure without re-subscribing the observer. Pass `deps` to
 * force a re-measure when caller-side parameters change (the analog of the
 * dependency array on the bespoke effects this replaces).
 *
 * `beforePaint: true` — for a size that DECIDES LAYOUT (which columns a table
 * shows): each resize runs `onResize` inside the observer callback, before
 * the frame paints, and commits its React updates there (`commitInPhase`) —
 * so the frame that resizes the element is the frame that lays it out anew,
 * never one painting the old layout squeezed into the new size. Implies no
 * debounce. The layout it changes may be anywhere: what grows deeper the
 * browser delivers, and what it resizes at or above the delivery (the chrome
 * around the box, the box itself) is answered in the same phase by
 * after-layout — never a "ResizeObserver loop".
 */
export function useResizeObserver(
  target: ResizeTarget,
  onResize: AfterLayoutRead,
  options?: { debounce?: boolean; deps?: DependencyList; beforePaint?: true },
): void {
  const beforePaint = options?.beforePaint === true;
  const debounce = !beforePaint && (options?.debounce ?? true);
  const deps = options?.deps ?? [];
  const handler = useEventCallback(onResize);
  // The latest `target`: a re-resolution between two `deps` changes reads
  // what the caller names now.
  const latestTarget = useLatestRef(target);

  useLayoutEffect(() => {
    const runNow = () => handler()?.();
    const subject = () => [...observed.keys()];
    const debounced = debounce ? nextFrameRead(handler, subject) : null;
    const schedule = beforePaint
      ? () => commitInPhase(runNow)
      : (debounced?.schedule ?? runNow);

    // The observed set, kept equal to what `target` resolves to as the DOM
    // around it changes (`retarget`).
    const observed = new Map<Element, () => void>();
    const observer = new ResizeObserver((entries) =>
      runAsAfterLayout(
        () => {
          // A target detached (its subtree replaced above its own parent —
          // what the parent watch cannot see) is delivered as a resize to 0: its
          // replacement, if the target resolves to one, is observed instead.
          if (entries.some((e) => !e.target.isConnected)) retarget();
          schedule();
        },
        entries.map((e) => e.target),
      ),
    );
    // The target may name DOM the caller does not own (an ancestor, the boxes
    // before a region, a scroller's children), which changes without `deps`
    // changing: a box replaced, one inserted beside an observed one. Every
    // child-list change at an observed target's level re-resolves the set —
    // in the after-layout phase, never on the commit path that mutated it.
    // One watch per parent (watchMutations: a frame's changes re-resolve once
    // per parent, after layout; a later one that frame finds nothing moved).
    const onStructure = (): ReturnType<AfterLayoutRead> =>
      retarget() ? handler() : undefined;
    const watchedParents = new Map<Node, () => void>();
    /** Re-resolve the target set; true when it changed. */
    const retarget = (): boolean => {
      // Every element the target names stays observed, attached or not (a
      // portal's container docked by a later layout effect): only one it no
      // longer names is released.
      const next = new Set(resolveTargets(latestTarget.current));
      let changed = false;
      for (const [el, release] of observed) {
        if (next.has(el)) continue;
        release();
        observed.delete(el);
        changed = true;
      }
      for (const el of next) {
        if (observed.has(el)) continue;
        // Held back (resized above a delivery by a commit inside it): the same
        // response as a delivery, in the phase that resized it.
        observed.set(el, observeInPhase(observer, el, schedule));
        changed = true;
      }
      const parents = new Set<Node>();
      for (const el of observed.keys())
        if (el.parentNode !== null) parents.add(el.parentNode);
      for (const [parent, stop] of watchedParents) {
        if (parents.has(parent)) continue;
        stop();
        watchedParents.delete(parent);
      }
      for (const parent of parents) {
        if (watchedParents.has(parent)) continue;
        watchedParents.set(
          parent,
          watchMutations(parent, { childList: true }, onStructure),
        );
      }
      return changed;
    };

    // Resolve, subscribe and take the initial measure after layout — never on
    // the commit path, where each read forces a full style recalc.
    const cancelInitial = afterLayout(
      () => {
        retarget();
        return observed.size === 0 ? undefined : handler();
      },
      () => resolveTargets(latestTarget.current),
    );

    return () => {
      cancelInitial();
      for (const stop of watchedParents.values()) stop();
      for (const release of observed.values()) release();
      observer.disconnect();
      debounced?.cancel();
    };
    // `handler` and `latestTarget` are stable; `target` is resolved at effect
    // time and again whenever the DOM around its elements changes.
    // Re-subscribe only on `debounce`/`deps`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handler, latestTarget, debounce, beforePaint, ...deps]);
}

/**
 * A read that runs in the NEXT frame's after-layout phase, however many times
 * it is scheduled before then: the debounce of {@link useResizeObserver} and
 * {@link useResizeObserverSet}. An animation-frame callback carries it to the
 * next frame, and queues it there with {@link afterLayout} — never runs it
 * there: animation callbacks come before the frame's style and layout, so a
 * read in one forces the recalc of everything the last commit dirtied (an app
 * switch's: 50–133 ms per frame on Sonata → Desktop). After layout the same
 * read is free, and the React updates it makes commit before that frame
 * paints.
 */
export function nextFrameRead(
  read: AfterLayoutRead,
  about: AfterLayoutSubject,
): { schedule: () => void; cancel: () => void } {
  // Set before the frame is requested and cleared by its callback, so a
  // callback run at once (a test's synchronous stub) leaves it cleared.
  let scheduled = false;
  let frame = 0;
  let cancelRead: (() => void) | null = null;
  return {
    schedule: () => {
      if (scheduled) return;
      scheduled = true;
      frame = requestAnimationFrame(() => {
        scheduled = false;
        // One read per frame: a read still queued here never ran (its phase
        // threw on a loop and dropped it), and this one replaces it.
        cancelRead?.();
        cancelRead = afterLayout(read, about);
      });
    },
    cancel: () => {
      if (scheduled) cancelAnimationFrame(frame);
      scheduled = false;
      cancelRead?.();
      cancelRead = null;
    },
  };
}

/**
 * Reactively measure an element's LAYOUT size — its border box in its own CSS
 * pixels (fractional), as the `ResizeObserver` reports it. Returns a **callback
 * ref** — attach it to the node to measure; remounts and node swaps are
 * handled. Size is `{ 0, 0 }` until the first measure (and stays so under
 * jsdom, which has no layout).
 *
 * Layout size, never the visual one (`getBoundingClientRect`): the size is
 * re-read only when the observer says it changed, and the observer watches the
 * layout box — a transform on the element or an ancestor (a window's open
 * tween scaling it from 0.96, a scaled preview) changes the visual size with
 * no notification. A visual read taken under a transform was therefore frozen
 * until some unrelated layout change corrected it: a DataView measured inside
 * an opening desktop window published a 61.4375px toolbar height (64 × 0.96)
 * as `--dv-header-offset`, and the first full-screen switch then re-published
 * 64px, restyling every element of the view (~20k on Sonata's library). Every
 * consumer feeds the size back into CSS lengths in the element's own space
 * (sticky offsets, paddings, fold breakpoints), which is the layout size.
 *
 * Both measures come from the observer's own entries, so the value and its
 * change signal are one quantity. The node is observed on the commit path
 * (`observeInPhase`): mounted by an ordinary commit, its first notification is
 * delivered in the next step's first broadcast, together with the after-layout
 * root trigger — so the commit it makes there (`commitInPhase`, before paint: no
 * first-paint flash) may change layout at any depth without the browser
 * holding a notification back. Later measures are RAF-debounced, like
 * `useResizeObserver`'s. Horizontal writing modes: `width` is the inline size,
 * `height` the block one.
 *
 * `select` projects the size onto what the caller reads (`(s) => s.height`, a
 * breakpoint stage `(s) => s.width < 360`, or `(s) => s` for both axes), and
 * the hook commits a new size only when that projection changes. A caller can
 * therefore not re-render for an axis or a pixel it never reads: a DataView
 * reading only its toolbar's height used to re-render — every row, its search
 * input included — on each frame of a window resize, as the width moved.
 * `select` is read through a latest ref, so an inline arrow is fine.
 *
 * `target` lets you attach the ref to one node but measure another — e.g.
 * `useElementSize((s) => s, (el) => el.offsetParent)` measures the offset parent while
 * the ref stays on the anchor child. It may read layout, so it is resolved in
 * the after-layout phase and observed from there: its first notification comes
 * in a later broadcast of the same step. Whatever that commit resizes at or
 * above the broadcast, after-layout answers in the same phase.
 */
export function useElementSize<R, T extends HTMLElement = HTMLElement>(
  select: (size: ElementSize) => R,
  target?: (el: T) => Element | null | undefined,
): [(node: T | null) => void, R] {
  const [size, setSize] = useState<ElementSize>(UNMEASURED);
  const [node, setNode] = useState<T | null>(null);
  const setRef = useCallback((next: T | null) => setNode(next), []);
  const resolveTarget = useEventCallback(target ?? ((el: T) => el));
  const project = useEventCallback(select);
  const resolves = target !== undefined;

  useLayoutEffect(() => {
    if (node === null) return;
    let latest: ElementSize | null = null;
    let delivered = false;
    let rafId: number | null = null;
    const apply = () => {
      rafId = null;
      const next = latest;
      if (next === null) return;
      // A size whose projection is unchanged commits nothing: the caller
      // re-renders only when what it reads moves.
      setSize((prev) =>
        sameProjection(project(prev), project(next)) ? prev : next,
      );
    };
    const watch: SizeWatch = (box) => {
      latest = { width: box.inlineSize, height: box.blockSize };
      if (!delivered) {
        delivered = true;
        return apply;
      }
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(apply);
      return undefined;
    };
    // No response of its own to a held-back resize: the size is the browser's
    // entry, so it comes with the restarted observation — at the next frame,
    // which is when this hook's RAF-debounced measures commit anyway.
    let release = (): void => {};
    const cancelResolve = resolves
      ? afterLayout(
          () => {
            const el = resolveTarget(node);
            if (el) release = watchSize(el, watch);
          },
          () => node,
        )
      : ((release = watchSize(node, watch)), () => {});
    return () => {
      cancelResolve();
      release();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [node, resolves, resolveTarget, project]);

  return [setRef, select(size)];
}

const UNMEASURED: ElementSize = { width: 0, height: 0 };

/**
 * One {@link useElementSize}'s response to a delivery of its element's border
 * box: its first measure returns the commit to make in the delivery's phase,
 * a later one debounces itself and returns nothing.
 */
type SizeWatch = (box: ResizeObserverSize) => (() => void) | undefined;

/** A shared observer and the watch of each element it observes. */
interface SizeSlot {
  observer: ResizeObserver;
  watches: Map<Element, SizeWatch>;
}

/**
 * The observers every {@link useElementSize} shares: an element joins the
 * first slot not observing it yet (one slot, unless several hooks measure the
 * same element), and a slot left with nothing to observe is disconnected and
 * dropped.
 *
 * Why shared: a commit inside an after-layout phase pays one snapshot of EVERY
 * observation on the page (after-layout's `commitInPhase`), and each observer
 * the browser calls back opens a phase of its own. With one observer per hook,
 * a page mounting a few hundred sizes at once (a grouped DataView: a sticky
 * header per group) had the browser call a few hundred callbacks in one
 * rendering step, each committing one first measure and snapshotting every
 * observation — hooks × observations: 15–24 s in one frame on
 * `/debug/exhibit-stage/exhibits/in-surface-parts` (report-1796767780-27ovyy).
 * Shared, one broadcast is one callback: one phase, one commit of every first
 * measure it carries, one snapshot.
 */
const sizeSlots: SizeSlot[] = [];

function watchSize(el: Element, watch: SizeWatch): () => void {
  let slot = sizeSlots.find((s) => !s.watches.has(el));
  if (slot === undefined) {
    const watches = new Map<Element, SizeWatch>();
    const observer = new ResizeObserver((entries) => {
      const firsts: (() => void)[] = [];
      for (const entry of entries) {
        const box = entry.borderBoxSize[0];
        const onBox = watches.get(entry.target);
        if (box === undefined || onBox === undefined) continue;
        const first = onBox(box);
        if (first !== undefined) firsts.push(first);
      }
      if (firsts.length === 0) return;
      runAsAfterLayout(
        () =>
          commitInPhase(() => {
            for (const first of firsts) first();
          }),
        entries.map((e) => e.target),
      );
    });
    slot = { observer, watches };
    sizeSlots.push(slot);
  }
  const owner = slot;
  owner.watches.set(el, watch);
  const release = observeInPhase(owner.observer, el);
  return () => {
    release();
    owner.watches.delete(el);
    if (owner.watches.size > 0) return;
    owner.observer.disconnect();
    sizeSlots.splice(sizeSlots.indexOf(owner), 1);
  };
}

/** Equal projections: the same value, or plain objects / arrays whose
 * entries are each the same value (so `(s) => s` and `(s) => [s.width, s.height]`
 * still skip a delivery that changed nothing). */
function sameProjection(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  )
    return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) =>
    Object.is(
      (a as Record<string, unknown>)[k],
      (b as Record<string, unknown>)[k],
    ),
  );
}

/**
 * Observe a CHANGING set of elements — rows a windowed list mounts and unmounts
 * — through ONE observer. Returns a stable `observe(el)` that starts watching
 * `el` and returns its own release (a React 19 ref-callback cleanup): spread it
 * as `ref={(el) => observe(el)}`. `onResize(targets)` runs once for each newly
 * observed element in the after-layout phase (the {@link useResizeObserver}
 * first-measure rule), then with every element whose size changed, batched
 * into the next frame's after-layout phase (its debounce). The observer
 * is created on first use and disconnected on unmount; `onResize` is
 * stabilised, so it always sees the latest closure.
 *
 * A watch can never re-trigger the pass that started it:
 *
 * - an element observed while `onResize` runs gets no first-measure call —
 *   the handler is reading layout right now, so what it observes is measured
 *   by that same read, never queued for another pass of the phase it runs in;
 * - a delivery is handed on only when the element's size differs from the
 *   last one this set was delivered for it — remembered across a release, so
 *   re-observing an unchanged element (the browser reports every new
 *   observation once) calls nothing.
 *
 * Before both, a handler re-watching its elements on every call looped:
 * each watch queued a first measure in the same after-layout drain, which
 * called the handler again — 50 passes every frame on the agent manager's
 * sidebar (the collapsible's content follow, report-1796387248-81y2tz).
 */
export function useResizeObserverSet(
  onResize: (targets: readonly Element[]) => void,
): (el: Element) => () => void {
  const handler = useEventCallback(onResize);
  const ref = useRef<{
    observer: ResizeObserver | null;
    pending: Set<Element>;
    /** The elements the running batch measures, for a loop error to name. */
    measuring: readonly Element[];
    batch: ReturnType<typeof nextFrameRead> | null;
    /** True while `onResize` runs: what it observes takes no first measure. */
    running: boolean;
    /** The size each element was last delivered at (see {@link sizeKey}). */
    delivered: WeakMap<Element, string>;
  }>({
    observer: null,
    pending: new Set(),
    measuring: [],
    batch: null,
    running: false,
    delivered: new WeakMap(),
  });

  useLayoutEffect(() => {
    const state = ref.current;
    return () => {
      state.observer?.disconnect();
      state.observer = null;
      state.batch?.cancel();
      state.pending.clear();
    };
  }, []);

  return useCallback(
    (el: Element) => {
      const state = ref.current;
      const run = (targets: readonly Element[]): void => {
        // Nested (the handler measuring an element it just observed, through
        // a commit it flushed): still the same pass.
        const outer = state.running;
        state.running = true;
        try {
          handler(targets);
        } finally {
          state.running = outer;
        }
      };
      state.batch ??= nextFrameRead(
        () => {
          const connected = [...state.pending].filter((t) => t.isConnected);
          state.pending.clear();
          state.measuring = connected;
          if (connected.length > 0) run(connected);
        },
        () => [...state.measuring, ...state.pending],
      );
      const batch = state.batch;
      const resized = (targets: readonly Element[]): void => {
        for (const target of targets) state.pending.add(target);
        batch.schedule();
      };
      state.observer ??= new ResizeObserver((entries) => {
        const moved: Element[] = [];
        for (const entry of entries) {
          const key = sizeKey(entry);
          if (state.delivered.get(entry.target) === key) continue;
          state.delivered.set(entry.target, key);
          moved.push(entry.target);
        }
        if (moved.length > 0) resized(moved);
      });
      const observer = state.observer;
      const release = observeInPhase(observer, el, () => resized([el]));
      // First measure after layout (no forced recalc in the ref callback),
      // before paint (no first-paint flash) — unless the handler observed it
      // itself, in the read it is making now.
      const cancelFirst = state.running
        ? () => {}
        : afterLayout(
            () => {
              if (el.isConnected) run([el]);
            },
            () => el,
          );
      return () => {
        cancelFirst();
        release();
        state.pending.delete(el);
      };
    },
    [handler],
  );
}

/** An entry's size as one comparable value: its border and content boxes
 *  (a padding change moves the content box alone). */
function sizeKey(entry: ResizeObserverEntry): string {
  const border = entry.borderBoxSize?.[0];
  const content = entry.contentBoxSize?.[0];
  return [
    border?.inlineSize,
    border?.blockSize,
    content?.inlineSize,
    content?.blockSize,
  ].join(",");
}
