/**
 * A window re-renders only when what it draws changes — its rows or its
 * extent — never because virtual-core's `isScrolling` flipped (true on a
 * scroll's first event, false at its end). Every window of a scroller hears
 * its scrolls: a grouped list (one window per section) made one synchronous
 * commit per window per wheel notch, those drawing nothing included
 * (`useDrawnVirtualizer`).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { useVirtualRows, virtualKeyProps } from "../internal/virtual-rows";

let renders = 0;

function List(props: { items: string[] }): ReactElement {
  const { measureRef, virtualizer, virtualItems, totalSize } = useVirtualRows({
    items: props.items,
    estimateSize: 31,
    getKey: (x) => x,
  });
  renders++;
  return (
    <div data-scroller style={{ overflowY: "auto" }}>
      <div ref={measureRef} style={{ height: totalSize }}>
        {virtualItems.map((vi) => (
          <div
            key={vi.key}
            {...virtualKeyProps(String(vi.key))}
            data-row
            ref={virtualizer.measureElement}
          >
            {props.items[vi.index]}
          </div>
        ))}
      </div>
    </div>
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
  renders = 0;
});

function stubBoxes(): void {
  // The scroller shows 300 px; a row is 31 px (see learned-estimate.test).
  const heightOf = (el: Element) =>
    el.hasAttribute("data-row")
      ? 31
      : el.hasAttribute("data-scroller")
        ? 300
        : 0;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const h = heightOf(this);
      return { top: 0, bottom: h, height: h, width: 100 } as DOMRect;
    },
  );
  for (const prop of ["offsetHeight", "clientHeight"] as const)
    vi.spyOn(HTMLElement.prototype, prop, "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return heightOf(this);
    });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
}

describe("useVirtualRows — a window re-renders only for what it draws", () => {
  it("a scroll that keeps the same rows re-renders nothing, start or end; one that moves them does", () => {
    vi.useFakeTimers();
    stubBoxes();
    const items = Array.from({ length: 200 }, (_, i) => `r${i}`);
    const view = render(<List items={items} />);
    const scroller =
      view.container.querySelector<HTMLElement>("[data-scroller]")!;
    act(() => {
      vi.advanceTimersByTime(500);
    });
    const settled = renders;
    // 5 px: the same rows on screen. virtual-core goes isScrolling, then back
    // once the scroll ends (its reset debounce) — neither is drawn.
    act(() => {
      scroller.scrollTop = 5;
      scroller.dispatchEvent(new Event("scroll"));
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(renders).toBe(settled);
    // 20 rows down: other rows show — drawn.
    act(() => {
      scroller.scrollTop = 20 * 31;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(renders).toBeGreaterThan(settled);
    expect(
      view.container.querySelector('[data-virtual-key="r25"]'),
    ).not.toBeNull();
  });
});
