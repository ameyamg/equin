import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { LiveRowScope, LiveRowsHost } from "@plugins/network/plugins/live/web";
import {
  createInViewWatcher,
  type InViewWatcher,
} from "@plugins/primitives/plugins/dom/plugins/in-view/web";
import { findScrollParent } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { usePageStylesApplied } from "@plugins/primitives/plugins/dom/plugins/page-styles/web";

// A dormant line's reads follow the line onto and off the screen.
//
// A page draws every one of its lines, and a line's text holds the live
// reads of the chips in it — a task chip's row, a conversation's, a
// before/after pair's. Each was one subscription per chip MOUNTED: the
// 1,322-block "Session 2026-11-25" page opened 338 `tasks.v3:rows`, 76
// `conversations.by-id.v2:rows` and 76 `conversations.history.v2:rows`
// subscriptions, every one of them holding the page's "ready" until it
// answered (report-1797292957-1dtqc0), and replayed on every restart.
//
// So the block list is a list of rows to `network/live`
// (`LiveRowsHost` / `LiveRowScope`): a dormant line draws its text under its
// row's scope, every read in it is held while the line is far from the
// screen, and the `{ id }` reads of the lines near it are read per collection
// as a few `{ ids }` tuples.
//
// Only the DORMANT line's text is a row here: it only draws. A live editor's
// subtree also carries reads whose job is a side effect (its content doc
// flowing into the provider) — held, an off-screen editor would stop
// syncing — so it stays outside every row scope (and a live editor's chips
// read as before; there are a handful of live editors at a time).

/** How far outside the scroller's visible box a line still counts as near. */
const NEAR_MARGIN = "100% 0px";

interface LineReadsRegistry {
  /** Measure `el` as the line keyed `key`; returns the release. */
  enroll(key: string, el: Element): () => void;
}

const LineReadsContext = createContext<LineReadsRegistry | null>(null);

/**
 * The block list's host of its lines' reads: measures which enrolled lines
 * are near the screen (once a line draws a read — a list with no chip
 * measures nothing) and hands the set to `LiveRowsHost`.
 */
export function LineReadsHost({ children }: { children: ReactNode }) {
  const styled = usePageStylesApplied();
  const [measuring, setMeasuring] = useState(false);
  const [near, setNear] = useState<ReadonlySet<string> | null>(null);
  // Every enrolled line, by element (React may hand one key a new element).
  const lines = useRef(new Map<Element, string>());
  const nearEls = useRef(new Set<Element>());
  const watcher = useRef<InViewWatcher | null>(null);

  const publish = useCallback(() => {
    const keys = new Set<string>();
    for (const el of nearEls.current) {
      const key = lines.current.get(el);
      if (key !== undefined) keys.add(key);
    }
    setNear(keys);
  }, []);

  const [registry] = useState<LineReadsRegistry>(() => ({
    enroll(key, el) {
      lines.current.set(el, key);
      watcher.current?.observe(el);
      return () => {
        lines.current.delete(el);
        watcher.current?.unobserve(el);
        if (nearEls.current.delete(el)) publish();
      };
    },
  }));

  const onReaders = useCallback(() => setMeasuring(true), []);

  useEffect(() => {
    if (!measuring || !styled) return;
    const first = lines.current.keys().next();
    if (first.done) return;
    const found = findScrollParent(first.value as HTMLElement);
    // The document's own scroller is the window, not a box: as an observer
    // root `<html>` measures against its whole (unclipped) height.
    const root =
      found === document.scrollingElement || found === document.documentElement
        ? null
        : found;
    const nearSet = nearEls.current;
    const w = createInViewWatcher(
      (entries) => {
        for (const e of entries) {
          // A delivery queued before its line left names no line now.
          if (!lines.current.has(e.target)) continue;
          if (e.isIntersecting) nearSet.add(e.target);
          else nearSet.delete(e.target);
        }
        publish();
      },
      { root, rootMargin: NEAR_MARGIN },
    );
    watcher.current = w;
    for (const el of lines.current.keys()) w.observe(el);
    return () => {
      w.disconnect();
      watcher.current = null;
      nearSet.clear();
    };
  }, [measuring, styled, publish]);

  return (
    <LineReadsContext value={registry}>
      <LiveRowsHost onScreen={near} onReaders={onReaders}>
        {children}
      </LiveRowsHost>
    </LineReadsContext>
  );
}

/**
 * Draws `children` — a dormant line's text — as the row of `blockId`, and
 * measures `box` as that line. Outside a {@link LineReadsHost} (a read-only
 * view, an in-memory editor) it is a pass-through.
 */
export function LineReadScope({
  blockId,
  box,
  children,
}: {
  blockId: string;
  box: RefObject<Element | null>;
  children: ReactNode;
}) {
  const registry = useContext(LineReadsContext);
  useEffect(() => {
    const el = box.current;
    if (registry === null || el === null) return;
    return registry.enroll(blockId, el);
  }, [registry, blockId, box]);
  return <LiveRowScope rowKey={blockId}>{children}</LiveRowScope>;
}
