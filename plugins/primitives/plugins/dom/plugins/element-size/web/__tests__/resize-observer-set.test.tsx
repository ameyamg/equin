/**
 * `useResizeObserverSet`: a watch can never re-trigger the pass that started
 * it. A handler that re-watches its elements on every call (the collapsible's
 * content follow before 838191c32f) looped: each watch queued a first measure
 * in the same after-layout drain, which called the handler again — 50 passes
 * every frame (report-1796387248-81y2tz).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { useLayoutEffect, useRef, type ReactElement } from "react";
import { useResizeObserverSet } from "../internal/element-size";

/** A ResizeObserver the test drives; like the browser's, every new
 *  observation is owed one initial notification (`initial()`). */
class DrivenResizeObserver {
  static all: DrivenResizeObserver[] = [];
  watched = new Set<Element>();
  fresh = new Set<Element>();
  constructor(readonly cb: ResizeObserverCallback) {
    DrivenResizeObserver.all.push(this);
  }
  observe(el: Element): void {
    this.watched.add(el);
    this.fresh.add(el);
  }
  unobserve(el: Element): void {
    this.watched.delete(el);
    this.fresh.delete(el);
  }
  disconnect(): void {
    this.watched.clear();
    this.fresh.clear();
  }
  /** Delivers each element's size (default 10×10). */
  deliver(targets: Iterable<Element>, size = (_el: Element) => 10): void {
    const entries = [...targets].map(
      (target) =>
        ({
          target,
          borderBoxSize: [{ inlineSize: size(target), blockSize: 10 }],
          contentBoxSize: [{ inlineSize: size(target), blockSize: 10 }],
        }) as unknown as ResizeObserverEntry,
    );
    if (entries.length > 0) this.cb(entries, this as unknown as ResizeObserver);
  }
  /** The browser's initial notification for every new observation. */
  initial(size?: (el: Element) => number): void {
    const fresh = [...this.fresh];
    this.fresh.clear();
    this.deliver(fresh, size);
  }
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", DrivenResizeObserver);
  // A frame run at once: the debounced read lands synchronously.
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  DrivenResizeObserver.all = [];
});

/** Re-watches its children from inside its own handler, every call. */
function Rewatcher({ onPass }: { onPass: () => void }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const releases = useRef<(() => void)[]>([]);
  const rewatch = useRef<(() => void) | null>(null);
  const watch = useResizeObserverSet(() => {
    onPass();
    // A safety stop for the test itself: the old primitive recursed forever.
    if (passes > 100) return;
    rewatch.current?.();
  });
  useLayoutEffect(() => {
    const watchAll = () => {
      for (const release of releases.current) release();
      releases.current = [...box.current!.children].map((c) => watch(c));
    };
    rewatch.current = watchAll;
    watchAll();
    const held = releases;
    return () => held.current.forEach((release) => release());
  }, [watch]);
  return (
    <div ref={box}>
      <span />
      <span />
    </div>
  );
}

let passes = 0;

describe("useResizeObserverSet — a watch from its own handler", () => {
  it("does not re-trigger the pass that started it", () => {
    passes = 0;
    render(<Rewatcher onPass={() => passes++} />);
    // Each child's first measure, then nothing more from the re-watches.
    expect(passes).toBeLessThanOrEqual(2);

    const ro = DrivenResizeObserver.all[0]!;
    passes = 0;
    // The browser's initial notifications for every observation made so far.
    act(() => ro.initial());
    expect(passes).toBeLessThanOrEqual(1);
    // The re-watches that pass made: the same sizes, so nothing is called.
    passes = 0;
    act(() => ro.initial());
    act(() => ro.initial());
    expect(passes).toBe(0);
  });

  it("still calls the handler when a re-watched element really resized", () => {
    passes = 0;
    const { container } = render(<Rewatcher onPass={() => passes++} />);
    const ro = DrivenResizeObserver.all[0]!;
    act(() => ro.initial());
    act(() => ro.initial());
    passes = 0;
    const first = container.querySelector("span")!;
    act(() => ro.deliver([first], () => 24));
    expect(passes).toBe(1);
    // Its re-watch reports the same 24: nothing more.
    act(() => ro.initial((el) => (el === first ? 24 : 10)));
    expect(passes).toBe(1);
  });

  it("gives an element observed outside the handler its first measure", () => {
    const seen: Element[][] = [];
    function Plain(): ReactElement {
      const watch = useResizeObserverSet((targets) => seen.push([...targets]));
      return (
        <div data-testid="el" ref={(el) => (el ? watch(el) : undefined)} />
      );
    }
    const { getByTestId } = render(<Plain />);
    expect(seen).toEqual([[getByTestId("el")]]);
  });
});
