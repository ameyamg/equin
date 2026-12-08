/**
 * A window whose scroller grows with its content (no bounded height) draws
 * every row: its viewport is the whole region. It still works, so nothing
 * failed — Places' phone sheet drew all 449 rows (~15k elements) for weeks.
 * The window reports it (`unboundedWindowReportSink`), once.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { VirtualItem } from "@tanstack/react-virtual";
import type { ReactElement } from "react";
import {
  unboundedOverdraw,
  unboundedWindowReportSink,
  useVirtualRows,
  virtualKeyProps,
} from "../internal/virtual-rows";

function rows(count: number, size: number, from = 0): VirtualItem[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `r${from + i}`,
    index: from + i,
    start: (from + i) * size,
    end: (from + i + 1) * size,
    size,
    lane: 0,
  }));
}

describe("unboundedOverdraw", () => {
  const screenHeight = 844;

  it("flags a scroller as tall as its 449 rows", () => {
    const out = unboundedOverdraw({
      viewportHeight: 449 * 76,
      screenHeight,
      drawn: rows(449, 76),
      pinned: [],
    });
    expect(out).toMatchObject({ rows: 449, extent: 449 * 76 });
  });

  it("passes a scroller no taller than the screen, whatever its overscan", () => {
    // Sonata's notation: a 4-system overscan of 400 px systems.
    expect(
      unboundedOverdraw({
        viewportHeight: 800,
        screenHeight,
        drawn: rows(10, 400),
        pinned: [],
      }),
    ).toBeNull();
  });

  it("passes a tall box whose rows all fit in a screen or two", () => {
    expect(
      unboundedOverdraw({
        viewportHeight: 5000,
        screenHeight,
        drawn: rows(20, 40),
        pinned: [],
      }),
    ).toBeNull();
  });

  it("leaves pinned rows out of the drawn extent", () => {
    const drawn = [...rows(20, 40), ...rows(1, 40, 400)];
    expect(
      unboundedOverdraw({
        viewportHeight: 20_000,
        screenHeight,
        drawn,
        pinned: [400],
      }),
    ).toBeNull();
  });

  it("knows nothing before the scroller is measured", () => {
    expect(
      unboundedOverdraw({
        viewportHeight: null,
        screenHeight,
        drawn: rows(449, 76),
        pinned: [],
      }),
    ).toBeNull();
  });
});

function List(props: { items: string[] }): ReactElement {
  const { measureRef, virtualizer, virtualItems, totalSize } = useVirtualRows({
    items: props.items,
    estimateSize: 31,
    getKey: (x) => x,
  });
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

/** Stub the boxes: a 31 px row, and a scroller `scrollerHeight` tall. */
function stubBoxes(scrollerHeight: number): void {
  const heightOf = (el: Element) =>
    el.hasAttribute("data-row")
      ? 31
      : el.hasAttribute("data-scroller")
        ? scrollerHeight
        : 0;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const h = heightOf(this);
      return { top: 0, bottom: h, height: h, width: 100 } as DOMRect;
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return heightOf(this);
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return heightOf(this);
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
}

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe("useVirtualRows — an unbounded scroller is reported", () => {
  const items = Array.from({ length: 400 }, (_, i) => `r${i}`);

  it("reports once when the scroller is as tall as every row", () => {
    stubBoxes(400 * 31);
    vi.spyOn(window.screen, "height", "get").mockReturnValue(844);
    const emitted = vi
      .spyOn(unboundedWindowReportSink, "emit")
      .mockImplementation(() => {});
    const view = render(<List items={items} />);
    view.rerender(<List items={[...items]} />);
    expect(emitted).toHaveBeenCalledTimes(1);
    expect(emitted.mock.calls[0]![0]).toMatchObject({
      rows: 400,
      items: 400,
      screenHeight: 844,
      scroller: "div",
    });
  });

  it("says nothing for a scroller bounded by the screen", () => {
    stubBoxes(300);
    vi.spyOn(window.screen, "height", "get").mockReturnValue(844);
    const emitted = vi
      .spyOn(unboundedWindowReportSink, "emit")
      .mockImplementation(() => {});
    render(<List items={items} />);
    expect(emitted).not.toHaveBeenCalled();
  });
});
