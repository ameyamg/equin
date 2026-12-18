import { useLayoutEffect, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  Virtualizer,
  type PartialKeys,
  type VirtualItem,
  type VirtualizerOptions,
} from "@tanstack/react-virtual";

type Options = PartialKeys<
  VirtualizerOptions<HTMLElement, Element>,
  "observeElementRect" | "observeElementOffset" | "scrollToFn"
>;

/**
 * react-virtual's `useVirtualizer`, re-rendering the window only when what it
 * draws changed: its rows (`getVirtualItems()`, memoized by virtual-core on
 * the range and the measurements) or its extent (`getTotalSize()`).
 *
 * `useVirtualizer` re-renders on EVERY notify, and virtual-core notifies when
 * `isScrolling` flips too — true on a scroll's first event, false on its
 * `scrollend`, i.e. twice per wheel notch — synchronously (`flushSync`) on
 * the first. Every window of a scroller hears its scrolls, so a grouped list
 * made one synchronous commit per window per notch, the windows far off
 * screen (drawing nothing) included: Jukebox's All songs (16 windows, one
 * drawing) made ~26 React commits per notch, 21 of them a window re-rendering
 * nothing new (`e2e/wheel-cost.ts`). Nothing a window draws reads
 * `isScrolling`.
 *
 * Rows are compared by what is drawn of them (index, key, place, size,
 * lane), never by the array's identity: virtual-core rebuilds the array when
 * an option the window hands it each render changes identity (its
 * `rangeExtractor`), so a notify with the same rows still met a new array.
 *
 * Otherwise as `useVirtualizer`: the instance is made once and handed the
 * options every render; a sync notify flushes, except one raised from
 * `measureElement` (a ref callback, during React's commit, which already runs
 * at sync priority — `flushSync` there is skipped with a warning).
 */
export function useDrawnVirtualizer(
  options: Options,
): Virtualizer<HTMLElement, Element> {
  "use no memo";
  // "use no memo" -- the virtualizer is a mutable instance mutated outside React's render cycle (see useVirtualRows).
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const measuringFromRef = useRef(false);
  // What the last COMMITTED render drew: a render React discards drew
  // nothing, so a notify is compared against what is on screen.
  const drawnRef = useRef<{ items: VirtualItem[]; total: number } | null>(null);
  const resolved: VirtualizerOptions<HTMLElement, Element> = {
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    ...options,
    onChange: (instance, sync) => {
      const drawn = drawnRef.current;
      if (
        drawn === null ||
        !sameRows(instance.getVirtualItems(), drawn.items) ||
        instance.getTotalSize() !== drawn.total
      ) {
        if (sync && !measuringFromRef.current) flushSync(rerender);
        else rerender();
      }
      options.onChange?.(instance, sync);
    },
  };
  // eslint-disable-next-line react-hooks/refs -- the instance holds callbacks that read these refs when virtual-core calls them (a notify, a measurement), never during render
  const [instance] = useState(() => {
    const v = new Virtualizer<HTMLElement, Element>(resolved);
    const measureElement = v.measureElement;
    v.measureElement = (node) => {
      measuringFromRef.current = true;
      try {
        measureElement(node);
      } finally {
        measuringFromRef.current = false;
      }
    };
    return v;
  });
  // eslint-disable-next-line react-hooks/refs -- the instance holds callbacks that read these refs when virtual-core calls them (a notify, a measurement), never during render
  instance.setOptions(resolved);
  const drawn = {
    items: instance.getVirtualItems(),
    total: instance.getTotalSize(),
  };
  useLayoutEffect(() => instance._didMount(), [instance]);
  // Before `_willUpdate`: a notify it raises (the scroller attached, its
  // offset read) is compared against this commit's rows.
  useLayoutEffect(() => {
    drawnRef.current = drawn;
  });
  useLayoutEffect(() => instance._willUpdate());
  return instance;
}

function sameRows(
  a: readonly VirtualItem[],
  b: readonly VirtualItem[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (
      x !== y &&
      (x.index !== y.index ||
        x.key !== y.key ||
        x.start !== y.start ||
        x.size !== y.size ||
        x.lane !== y.lane)
    )
      return false;
  }
  return true;
}
