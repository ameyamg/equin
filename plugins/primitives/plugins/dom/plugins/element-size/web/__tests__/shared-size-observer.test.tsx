/**
 * Every `useElementSize` shares one ResizeObserver (another only for an
 * element already observed): a broadcast is one callback, so the first
 * measures it carries commit in ONE after-layout phase — never one phase per
 * hook, each paying a snapshot of every observation on the page
 * (report-1796767780-27ovyy: ~360 hooks, 15–24 s in one frame).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Profiler, type ReactElement } from "react";
import { useElementSize } from "../internal/element-size";

/** A ResizeObserver the test drives: deliver(...) calls it back once. */
class DrivenResizeObserver {
  static all: DrivenResizeObserver[] = [];
  watched = new Set<Element>();
  constructor(readonly cb: ResizeObserverCallback) {
    DrivenResizeObserver.all.push(this);
  }
  observe(el: Element): void {
    this.watched.add(el);
  }
  unobserve(el: Element): void {
    this.watched.delete(el);
  }
  disconnect(): void {
    this.watched.clear();
    DrivenResizeObserver.all = DrivenResizeObserver.all.filter(
      (o) => o !== this,
    );
  }
  deliver(sizes: Map<Element, number>): void {
    const entries = [...this.watched].map(
      (target) =>
        ({
          target,
          borderBoxSize: [
            { inlineSize: sizes.get(target) ?? 0, blockSize: 10 },
          ],
        }) as unknown as ResizeObserverEntry,
    );
    this.cb(entries, this as unknown as ResizeObserver);
  }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  DrivenResizeObserver.all = [];
});

let commits = 0;

function Sized({ id }: { id: string }): ReactElement {
  const [ref, width] = useElementSize((s) => s.width);
  return (
    <div ref={ref} data-testid={id}>
      {width}
    </div>
  );
}

function Twice(): ReactElement {
  const [a, wa] = useElementSize((s) => s.width);
  const [b, wb] = useElementSize((s) => s.width);
  return (
    <div
      data-testid="twice"
      ref={(el) => {
        a(el);
        b(el);
        return () => {
          a(null);
          b(null);
        };
      }}
    >
      {wa}/{wb}
    </div>
  );
}

describe("useElementSize — one shared observer", () => {
  it("observes many elements through one observer and commits their first measures together", () => {
    vi.stubGlobal("ResizeObserver", DrivenResizeObserver);
    const ids = ["a", "b", "c", "d"];
    const { getByTestId } = render(
      <Profiler id="sizes" onRender={() => commits++}>
        {ids.map((id) => (
          <Sized key={id} id={id} />
        ))}
      </Profiler>,
    );
    expect(DrivenResizeObserver.all).toHaveLength(1);
    const ro = DrivenResizeObserver.all[0]!;
    expect(ro.watched.size).toBe(4);

    commits = 0;
    const sizes = new Map(ids.map((id, i) => [getByTestId(id), 100 + i]));
    act(() => ro.deliver(sizes));
    for (const [i, id] of ids.entries())
      expect(getByTestId(id).textContent).toBe(String(100 + i));
    // One commit for every first measure the broadcast carried.
    expect(commits).toBe(1);
  });

  it("gives a second hook on the same element its own observer, and drops it when released", () => {
    vi.stubGlobal("ResizeObserver", DrivenResizeObserver);
    const { getByTestId, unmount } = render(<Twice />);
    expect(DrivenResizeObserver.all).toHaveLength(2);
    const el = getByTestId("twice");
    act(() => {
      for (const ro of [...DrivenResizeObserver.all])
        ro.deliver(new Map([[el, 42]]));
    });
    expect(el.textContent).toBe("42/42");
    unmount();
    expect(DrivenResizeObserver.all).toHaveLength(0);
  });
});
