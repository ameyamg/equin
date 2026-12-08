/**
 * Every region of one scroller shares ONE observer over the union of the
 * boxes that decide where each sits: a grouped list's per-group windows used
 * to observe, each, every box above it — O(groups × boxes) observations,
 * re-made on every items change.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { useRef, type ReactElement } from "react";
import {
  boxesAbove,
  useScrollerPlacement,
} from "../internal/scroller-placement";

/** A ResizeObserver the test drives: `resize(el)` reports `el` to whoever watches it. */
class DrivenResizeObserver {
  static all = new Set<DrivenResizeObserver>();
  static made = 0;
  watched = new Set<Element>();
  observeCalls = 0;
  constructor(private cb: ResizeObserverCallback) {
    DrivenResizeObserver.all.add(this);
    DrivenResizeObserver.made++;
  }
  observe(el: Element): void {
    this.observeCalls++;
    this.watched.add(el);
  }
  unobserve(el: Element): void {
    this.watched.delete(el);
  }
  disconnect(): void {
    this.watched.clear();
    DrivenResizeObserver.all.delete(this);
  }
  static resize(el: Element): void {
    for (const ro of DrivenResizeObserver.all) {
      if (!ro.watched.has(el)) continue;
      ro.cb(
        [{ target: el } as ResizeObserverEntry],
        ro as unknown as ResizeObserver,
      );
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  DrivenResizeObserver.all.clear();
  DrivenResizeObserver.made = 0;
  cleanup();
  document.body.innerHTML = "";
});

/** One region's boxes, as each region alone decides them. */
function oneRegion(region: Element, scroller: Element): Set<Element> {
  return boxesAbove([region], scroller);
}

describe("boxesAbove", () => {
  it("is the union of what each region alone sits below, each element visited once", () => {
    document.body.innerHTML = `
      <div id="scroller">
        <div id="band"></div>
        <div id="list">
          <div id="h1"></div><div id="r1"></div>
          <div id="contents" style="display: contents"><div id="c1"></div><div id="c2"></div></div>
          <div id="h2"></div>
          <div id="sec"><div id="pre"></div><div id="r2"></div></div>
          <div id="h3"></div><div id="r3"></div>
        </div>
      </div>`;
    const $ = (id: string) => document.getElementById(id)!;
    const scroller = $("scroller");
    const regions = [$("r3"), $("r1"), $("r2")];
    const union = new Set(regions.flatMap((r) => [...oneRegion(r, scroller)]));
    const styleReads = vi.spyOn(window, "getComputedStyle");
    expect(boxesAbove(regions, scroller)).toEqual(union);
    // One display read per element laid out before a region, however many
    // regions it is above: h3, sec, h2, contents (and its c1, c2), r1, h1,
    // the band, pre.
    expect(styleReads).toHaveBeenCalledTimes(10);
    // A display: contents box stands for its children; the scroller's own
    // child (the list) is an ancestor, so it is a box too.
    expect(union.has($("c1")) && union.has($("c2"))).toBe(true);
    expect(union.has($("contents"))).toBe(false);
    expect(union.has($("list"))).toBe(true);
    expect(union.has($("r3"))).toBe(false);
  });
});

let moves: string[] = [];

function Region(props: { name: string; items: readonly string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroller = document.getElementById("scroller");
  useScrollerPlacement(
    ref,
    scroller,
    () => {
      moves.push(props.name);
    },
    props.items,
  );
  return (
    <>
      <div data-testid={`header-${props.name}`} />
      <div ref={ref} data-testid={`region-${props.name}`} />
      {props.items.map((item) => (
        <div key={item} data-testid={`row-${props.name}-${item}`} />
      ))}
    </>
  );
}

function Groups(props: { groups: Record<string, string[]> }): ReactElement {
  return (
    <>
      {Object.entries(props.groups).map(([name, items]) => (
        <Region key={name} name={name} items={items} />
      ))}
    </>
  );
}

describe("useScrollerPlacement", () => {
  it("shares one observer among the regions of a scroller, observing each box once", () => {
    vi.stubGlobal("ResizeObserver", DrivenResizeObserver);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    document.body.innerHTML = `<div id="scroller"><div id="list"></div></div>`;
    const groups = {
      a: ["1", "2", "3"],
      b: ["4", "5"],
      c: ["6"],
    };
    const { rerender } = render(<Groups groups={groups} />, {
      container: document.getElementById("list")!,
    });
    expect(DrivenResizeObserver.made).toBe(1);
    const [observer] = [...DrivenResizeObserver.all];
    // Everything before region c (the last), once: a's header, region and 3
    // rows, b's header, region and 2 rows, c's header, and the list.
    expect(observer!.watched.size).toBe(5 + 4 + 1 + 1);
    const calls = observer!.observeCalls;
    // A box above two regions resizes: every region of the scroller is
    // measured again.
    moves = [];
    act(() =>
      DrivenResizeObserver.resize(
        document.querySelector('[data-testid="header-a"]')!,
      ),
    );
    expect(moves.sort()).toEqual(["a", "b", "c"]);
    // One region's rows change: it is measured in that commit, with no new
    // observer and only the new row observed.
    moves = [];
    rerender(<Groups groups={{ ...groups, a: ["1", "2", "3", "3b"] }} />);
    expect(moves).toContain("a");
    expect(DrivenResizeObserver.made).toBe(1);
    expect(observer!.observeCalls).toBe(calls + 1);
    expect(observer!.watched).toContain(
      document.querySelector('[data-testid="row-a-3b"]'),
    );
  });

  it("measures every region when the regions are reordered, though the boxes observed stay the same", async () => {
    vi.stubGlobal("ResizeObserver", DrivenResizeObserver);
    document.body.innerHTML = `<div id="scroller"><div id="list"></div></div>`;
    const a = ["1"];
    const b = ["2"];
    const c = ["3"];
    const { rerender } = render(<Groups groups={{ a, b, c }} />, {
      container: document.getElementById("list")!,
    });
    moves = [];
    // b and a swap; every region keeps its rows, nothing resizes, and every
    // box but c's region and row is still above some region.
    rerender(<Groups groups={{ b, a, c }} />);
    await act(async () => {});
    expect(moves).toContain("a");
    expect(moves).toContain("b");
  });

  it("disconnects once the scroller's last region leaves", () => {
    vi.stubGlobal("ResizeObserver", DrivenResizeObserver);
    document.body.innerHTML = `<div id="scroller"><div id="list"></div></div>`;
    const { unmount } = render(<Groups groups={{ a: ["1"], b: ["2"] }} />, {
      container: document.getElementById("list")!,
    });
    expect(DrivenResizeObserver.all.size).toBe(1);
    unmount();
    expect(DrivenResizeObserver.all.size).toBe(0);
  });
});
