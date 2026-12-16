/**
 * A window on a scroller the scroll owner owns (auto-scroll): the owner is
 * its one writer. The window's attach write is dropped, its navigation goes
 * through the owner, its size adjustment is off, and every write of the
 * owner's reaches the virtualizer at once (before paint), not at the next
 * scroll event.
 */
import { act, useLayoutEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OwnedScrollRoom } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import {
  useVirtualRows,
  virtualKeyProps,
  type UseVirtualRowsResult,
} from "../internal/virtual-rows";

/**
 * jsdom has no layout: the viewport is 0–200 px on screen; a row is laid out
 * at its `data-y` (content px), 40 px tall; the marker at its offset.
 */
const VIEW = 200;
const ROW = 40;
const realRect = HTMLElement.prototype.getBoundingClientRect;
const realOffsetHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetHeight",
)!;
let scroller: HTMLDivElement;
let root: Root;
let top = 0;
let writes = 0;
let content = 0;
/** The hook's latest result, published after each commit. */
const latest: { hook: UseVirtualRowsResult | null } = { hook: null };

beforeEach(() => {
  scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  top = 0;
  writes = 0;
  content = 100 * ROW;
  latest.hook = null;
  const height = () => Math.max(VIEW, content);
  const clamp = () => Math.min(top, Math.max(0, height() - VIEW));
  Object.defineProperties(scroller, {
    scrollTop: {
      get: clamp,
      set: (v: number) => {
        writes++;
        // No scroll event: the virtualizer must learn a write without one.
        top = Math.max(0, v);
      },
    },
    scrollHeight: { get: height },
    clientHeight: { get: () => VIEW },
    clientWidth: { get: () => 300 },
    offsetHeight: { get: () => VIEW },
    clientTop: { get: () => 0 },
  });
  scroller.scrollTo = ((o: ScrollToOptions) => {
    scroller.scrollTop = o.top ?? 0;
  }) as typeof scroller.scrollTo;
  document.body.append(scroller);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this === scroller) return DOMRect.fromRect({ y: 0, height: VIEW });
    if (this.dataset.scrollRoom !== undefined)
      return DOMRect.fromRect({ y: -1 - clamp(), height: 1 });
    if (this.dataset.region !== undefined)
      return DOMRect.fromRect({ y: -clamp(), height: content, width: 300 });
    const y = this.dataset.y;
    if (y === undefined) return realRect.call(this);
    return DOMRect.fromRect({
      y: Number(y) - clamp(),
      height: ROW,
      width: 300,
    });
  };
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return this.dataset.y !== undefined ? ROW : 0;
    },
  });
  root = createRoot(scroller);
});

afterEach(() => {
  act(() => root.unmount());
  HTMLElement.prototype.getBoundingClientRect = realRect;
  Object.defineProperty(
    HTMLElement.prototype,
    "offsetHeight",
    realOffsetHeight,
  );
  document.body.replaceChildren();
});

const ITEMS = Array.from({ length: 100 }, (_, i) => `r${i}`);

function List(): ReactNode {
  const result = useVirtualRows({
    items: ITEMS,
    estimateSize: ROW,
    getKey: (x) => x,
  });
  const { measureRef, virtualizer, virtualItems, totalSize } = result;
  useLayoutEffect(() => {
    latest.hook = result;
  });
  return (
    <div
      ref={measureRef}
      data-region=""
      style={{ position: "relative", height: totalSize }}
    >
      {virtualItems.map((vi) => (
        <div
          key={vi.key}
          {...virtualKeyProps(String(vi.key))}
          ref={virtualizer.measureElement}
          data-y={vi.start}
          style={{ position: "absolute", top: vi.start }}
        />
      ))}
    </div>
  );
}

function draw(owned: boolean): void {
  act(() =>
    root.render(
      <>
        {owned && <OwnedScrollRoom />}
        <List />
      </>,
    ),
  );
}

describe("useVirtualRows on an owned scroller", () => {
  it("writes nothing when it attaches: the owner's position stands", () => {
    top = 400;
    draw(true);
    expect(scroller.hasAttribute("data-scroll-owned")).toBe(true);
    expect(writes).toBe(0);
    expect(latest.hook!.virtualizer.scrollOffset).toBe(400);
  });

  it("never adjusts for a row's size: the owner keeps the reader's row", () => {
    draw(true);
    const adjust =
      latest.hook!.virtualizer.shouldAdjustScrollPositionOnItemSizeChange;
    expect(adjust).toBeTypeOf("function");
    expect(
      adjust!(
        latest.hook!.virtualizer.measurementsCache[0]!,
        20,
        latest.hook!.virtualizer,
      ),
    ).toBe(false);
  });

  it("scrolls to an index through the owner, as a navigation", () => {
    draw(true);
    act(() => latest.hook!.scrollToIndex(30, { align: "start" }));
    expect(top).toBe(30 * ROW);
  });

  it("learns the owner's write at once, not at the next scroll event", async () => {
    top = 400;
    draw(true);
    // The reader presses the first row on screen (r10, at 400); content
    // grows above it: the owner keeps it, and the virtualizer reads the new
    // offset in the same pass.
    const r10 = scroller.querySelector('[data-virtual-key="r10"]')!;
    r10.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    window.dispatchEvent(new Event("pointerup"));
    for (const el of scroller.querySelectorAll<HTMLElement>("[data-y]")) {
      el.dataset.y = String(Number(el.dataset.y) + 100);
      el.style.top = `${el.dataset.y}px`;
    }
    content += 100;
    // Let the owner's mutation watch deliver; its reconcile runs at once
    // (jsdom has no frame to wait for).
    await act(async () => {
      await Promise.resolve();
    });
    expect(top).toBe(500);
    expect(latest.hook!.virtualizer.scrollOffset).toBe(500);
  });

  it("unowned, the virtualizer still writes for itself", () => {
    draw(false);
    act(() => latest.hook!.scrollToIndex(30, { align: "start" }));
    expect(top).toBe(30 * ROW);
    expect(
      latest.hook!.virtualizer.shouldAdjustScrollPositionOnItemSizeChange,
    ).toBeUndefined();
  });
});
