import { watchMutations } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import { findRingFault, ringOf, type RingFault } from "./ring-fault";

/**
 * The page half of the ring guard: every ring the page paints is read where
 * the browser resolved it — its computed style, its laid-out box — so no
 * spelling escapes it (a `var()` spread, a ring held in a custom property, an
 * arbitrary property, a shadow built in script). The syntax guards
 * (`ui-kit/no-outside-ring`, `ui-kit:no-outside-ring-css`) refuse what they
 * can read before it lands; this reports what they cannot, once it is drawn.
 *
 * What is audited, and when — a ring appears when its element's state
 * changes, so the audit follows the changes, never a timer:
 *
 *   - `watchMutations` (once per frame): an element whose attributes
 *     changed (its class, data-state…) with its subtree up to
 *     {@link SUBTREE_CAP} elements (a `group-data-*` ring below it) — a
 *     `style` write, the element alone — and every added subtree up to
 *     {@link ADDED_CAP};
 *   - `focusin`, `pointerover`, `dragenter`: the target, its subtree (up to
 *     the cap) and its ancestors (`:focus-within`, `:hover`);
 *
 * each in idle time after the change was painted, in slices. A fault is
 * read again {@link CONFIRM_MS} later and reported only if it holds, so a box
 * mid-slide or mid-transition is never one.
 *
 * A ring is read where its element sits when its state changes: a ring with
 * room at rest is reported when its state changes while its scroller holds
 * it flush against an edge (a real cut — the room is the scroller's to give,
 * or the ring belongs inside). Past {@link MAX_WALKS} pending roots, or a
 * frame of more than 2,000 mutations, the backlog becomes one walk of the
 * document's first {@link ADDED_CAP} elements: deep content changed then is
 * not read until its next change.
 *
 * Not seen: a ring that becomes cut only when its scroller is scrolled after
 * it appeared, a ring inside a shadow root or an iframe, a clip by
 * `clip-path`, and a cover with `pointer-events: none`.
 */

const SUBTREE_CAP = 200;
const ADDED_CAP = 5000;
const CONFIRM_MS = 600;
/** Roots with a walk pending, past which the backlog becomes one document walk. */
const MAX_WALKS = 64;

type Queued = "self" | "subtree" | "added";

export interface RingWatch {
  dispose(): void;
}

export function installRingWatch(
  onFault: (fault: RingFault) => void,
): RingWatch {
  const queue = new Map<Element, Queued>();
  // An element reported once per cause is not reported again from this page.
  const reported = new WeakMap<Element, Set<RingFault["cause"]>>();
  const pending = new WeakSet<Element>();
  let scheduled = false;
  let disposed = false;
  const timers = new Set<number>();

  const enqueue = (el: Element, how: Queued) => {
    const prev = queue.get(el);
    if (prev === undefined || rank(how) > rank(prev)) queue.set(el, how);
    schedule();
  };

  const schedule = () => {
    if (scheduled || disposed) return;
    scheduled = true;
    // After the change is painted, when style and layout are clean: an idle
    // callback, so the audit never forces a frame's recalc.
    requestAnimationFrame(() => {
      if (typeof requestIdleCallback === "function")
        requestIdleCallback(run, { timeout: 2000 });
      else timers.add(window.setTimeout(() => run(undefined), 50));
    });
  };

  // Walks in progress, one per root: an added subtree can outlast one idle
  // slice, so its walker is kept and resumed by the next. A root queued again
  // while its walk runs restarts it (with the larger cap), never adds a second.
  const walks = new Map<Element, { walker: TreeWalker; left: number }>();

  const startWalk = (root: Element, left: number) => {
    walks.set(root, {
      walker: document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT),
      left,
    });
  };

  // One idle slice: audit queued elements until the slice is spent.
  const run = (deadline: IdleDeadline | undefined) => {
    scheduled = false;
    if (disposed) return;
    const until =
      performance.now() +
      (deadline ? Math.max(4, deadline.timeRemaining()) : 8);
    for (const [el, how] of queue) {
      queue.delete(el);
      if (!el.isConnected) continue;
      const cap =
        how === "self" ? 1 : how === "subtree" ? SUBTREE_CAP : ADDED_CAP;
      startWalk(el, Math.max(cap, walks.get(el)?.left ?? 0));
    }
    // The page changes faster than idle time drains it: the backlog becomes
    // one walk of the document rather than growing with the churn.
    if (walks.size > MAX_WALKS) {
      walks.clear();
      startWalk(document.documentElement, ADDED_CAP);
    }
    for (const [root, walk] of walks) {
      if (performance.now() >= until) break;
      if (!root.isConnected) {
        walks.delete(root);
        continue;
      }
      // A walker whose node left the document would end early: resume from
      // the root.
      if (!walk.walker.currentNode.isConnected)
        walk.walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
      while (performance.now() < until) {
        audit(walk.walker.currentNode as Element);
        walk.left--;
        if (walk.left <= 0 || walk.walker.nextNode() === null) {
          walks.delete(root);
          break;
        }
      }
    }
    if (walks.size > 0) schedule();
  };

  const audit = (el: Element) => {
    if (!el.isConnected || pending.has(el)) return;
    // The cheap read first: almost no element paints a ring.
    if (ringOf(el) === undefined) return;
    const fault = findRingFault(el);
    if (fault === null || reported.get(el)?.has(fault.cause)) return;
    pending.add(el);
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      pending.delete(el);
      if (disposed || !el.isConnected) return;
      const again = findRingFault(el);
      if (again === null || again.cause !== fault.cause) return;
      const causes = reported.get(el) ?? new Set();
      causes.add(again.cause);
      reported.set(el, causes);
      onFault(again);
    }, CONFIRM_MS);
    timers.add(timer);
  };

  // Once per frame, every record since: only queued here (no read), the
  // audit runs in idle time after the frame is painted.
  const stopMutations = watchMutations(
    document.documentElement,
    { subtree: true, childList: true, attributes: true },
    (changes) => {
      if (changes === "overflow") {
        enqueue(document.documentElement, "added");
        return;
      }
      for (const r of changes) {
        if (r.type === "attributes") {
          // A style write (a drag ghost's transform, a virtual row's
          // offset, often every frame) restyles its own element; any other
          // attribute (class, data-state) may restyle its subtree too.
          if (r.target instanceof Element)
            enqueue(r.target, r.attributeName === "style" ? "self" : "subtree");
        } else {
          for (const node of r.addedNodes)
            if (node instanceof Element) enqueue(node, "added");
        }
      }
    },
  );

  const onState = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    enqueue(target, "subtree");
    for (let n = target.parentElement; n !== null; n = n.parentElement)
      enqueue(n, "self");
  };
  const events = ["focusin", "pointerover", "dragenter"] as const;
  for (const type of events)
    document.addEventListener(type, onState, { capture: true, passive: true });

  // The page as it first stands.
  enqueue(document.documentElement, "added");

  return {
    dispose() {
      disposed = true;
      stopMutations();
      for (const type of events)
        document.removeEventListener(type, onState, { capture: true });
      for (const t of timers) clearTimeout(t);
      queue.clear();
    },
  };
}

function rank(how: Queued): number {
  return how === "self" ? 0 : how === "subtree" ? 1 : 2;
}
