/**
 * What makes the scroll owner look when nothing mutates: a box resizing.
 * The owner observes its scroller's direct children (a `display: contents`
 * one standing for its children), and the boxes deciding where the anchor
 * sits INSIDE the direct child holding it (the placement tracker) — never
 * again the rows above it at the scroller's level, which the first already
 * observes (walked and observed anew at every anchor change, with 2000 rows
 * that was the most of the owner's script per wheel notch).
 *
 * jsdom has no layout and no ResizeObserver: rows are laid out at their
 * `data-y` (content px, 40 px tall), the viewport is 0–200 px, and a driven
 * observer reports the element a test resizes. Moving a row through
 * `data-y` is no mutation the owner watches (`style`, `hidden`, `inert`):
 * only an observation can make it look.
 */
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AfterLayoutRead } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import { OwnedScrollRoom } from "../scroll-owner";

/**
 * After-layout reads wait for the frame (`frames()`), as in a browser: under
 * jsdom they run at once, where they are queued — inside a scroll event's
 * dispatch, which would hide a read made at the event.
 */
const layoutReads: { read: AfterLayoutRead; live: boolean }[] = [];
vi.mock(
  "@plugins/primitives/plugins/dom/plugins/after-layout/web",
  async (load) => ({
    ...(await load<object>()),
    afterLayout: (read: AfterLayoutRead) => {
      const entry = { read, live: true };
      layoutReads.push(entry);
      return () => {
        entry.live = false;
      };
    },
  }),
);

function runLayoutReads(): void {
  for (let pass = 0; layoutReads.length > 0; pass++) {
    if (pass > 20) throw new Error("after-layout reads keep queueing");
    const batch = layoutReads.splice(0);
    const writes = batch.flatMap((e) => (e.live ? [e.read()] : []));
    for (const w of writes) if (typeof w === "function") w();
  }
}

class DrivenResizeObserver {
  static all = new Set<DrivenResizeObserver>();
  watched = new Set<Element>();
  constructor(private cb: ResizeObserverCallback) {
    DrivenResizeObserver.all.add(this);
  }
  observe(el: Element): void {
    this.watched.add(el);
  }
  unobserve(el: Element): void {
    this.watched.delete(el);
  }
  disconnect(): void {
    this.watched.clear();
    DrivenResizeObserver.all.delete(this);
  }
  static watching(el: Element): number {
    let n = 0;
    for (const ro of DrivenResizeObserver.all) if (ro.watched.has(el)) n++;
    return n;
  }
  static resize(el: Element): void {
    for (const ro of [...DrivenResizeObserver.all]) {
      if (!ro.watched.has(el)) continue;
      ro.cb(
        [{ target: el } as ResizeObserverEntry],
        ro as unknown as ResizeObserver,
      );
    }
  }
}

const VIEW = 200;
const realRect = HTMLElement.prototype.getBoundingClientRect;
let scroller: HTMLDivElement;
let root: Root;
let top = 0;
let content = 0;
/** Reads of the scroller's offset (each one lays out in a browser). */
let reads = 0;

function markerOffset(): number {
  const m = scroller.querySelector<HTMLElement>("[data-scroll-room]");
  return m === null ? 0 : parseFloat(m.style.top) || 0;
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", DrivenResizeObserver);
  scroller = document.createElement("div");
  top = 0;
  content = 1600;
  reads = 0;
  const height = () => Math.max(VIEW, content, markerOffset());
  const clamp = () => Math.min(top, Math.max(0, height() - VIEW));
  Object.defineProperties(scroller, {
    scrollTop: {
      get: () => {
        reads++;
        return clamp();
      },
      set: (v: number) => {
        top = Math.max(0, v);
      },
    },
    scrollHeight: { get: height },
    clientHeight: { get: () => VIEW },
    offsetHeight: { get: () => VIEW },
    clientTop: { get: () => 0 },
  });
  document.body.append(scroller);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this === scroller) return DOMRect.fromRect({ y: 0, height: VIEW });
    if (this.dataset.scrollRoom !== undefined)
      return DOMRect.fromRect({ y: markerOffset() - 1 - clamp(), height: 1 });
    const y = this.dataset.y;
    if (y === undefined) return realRect.call(this);
    return DOMRect.fromRect({
      y: Number(y) - clamp(),
      height: Number(this.dataset.h ?? 40),
    });
  };
  root = createRoot(scroller);
});

afterEach(() => {
  act(() => root.unmount());
  HTMLElement.prototype.getBoundingClientRect = realRect;
  vi.unstubAllGlobals();
  DrivenResizeObserver.all.clear();
  layoutReads.length = 0;
  document.body.replaceChildren();
});

const rows = (from: number, to: number): ReactNode[] =>
  Array.from({ length: to - from }, (_, k) => {
    const i = from + k;
    return <div key={i} data-row={i} data-y={i * 40} />;
  });

function draw(children: ReactNode): void {
  act(() =>
    root.render(
      <>
        <OwnedScrollRoom />
        {children}
      </>,
    ),
  );
  act(() => runLayoutReads());
}

function row(i: number): HTMLElement {
  return scroller.querySelector<HTMLElement>(`[data-row="${i}"]`)!;
}

function press(el: Element): void {
  el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
  window.dispatchEvent(new MouseEvent("pointerup", { button: 0 }));
}

/** Rows from `from` on move down by `by`: laid out anew, no mutation. */
function shiftFrom(from: number, by: number): void {
  for (const el of scroller.querySelectorAll<HTMLElement>("[data-row]"))
    if (Number(el.dataset.row) >= from)
      el.dataset.y = String(Number(el.dataset.y) + by);
  content += by;
}

/** Frames pass (the placement tracker answers at the next frame). */
async function frames(): Promise<void> {
  for (let i = 0; i < 3; i++)
    await act(async () => {
      runLayoutReads();
      await new Promise((r) => setTimeout(r, 20));
      runLayoutReads();
    });
}

describe("when the scroll owner reads the offset at a scroll event", () => {
  it("a scroll no reader input explains reads nothing at the event, and the look after layout puts it back", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    top = 120; // the browser's own scroll (a clamp, its anchoring): nobody's
    const before = reads;
    scroller.dispatchEvent(new Event("scroll"));
    expect(reads).toBe(before);
    await frames();
    expect(scroller.scrollTop).toBe(300);
  });

  it("the reader's scroll is read at the event and kept", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    scroller.dispatchEvent(
      new WheelEvent("wheel", { bubbles: true, deltaY: -180 }),
    );
    top = 120;
    const before = reads;
    scroller.dispatchEvent(new Event("scroll"));
    expect(reads).toBeGreaterThan(before);
    await frames();
    expect(scroller.scrollTop).toBe(120);
  });
});

/**
 * A wheel made now (its `timeStamp` the input's time, as a browser stamps
 * it from the platform event), to be dispatched later.
 */
function wheelMadeNow(deltaY: number): WheelEvent {
  const e = new WheelEvent("wheel", { bubbles: true, deltaY });
  Object.defineProperty(e, "timeStamp", { value: performance.now() });
  return e;
}

describe("a scroll delivered before the input that made it (WebKit: task-1797555537-ilgm6l)", () => {
  it("a wheel heard after the reconcile that put its scroll back, made before it, gets its scroll back", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    const wheel = wheelMadeNow(100);
    top = 400; // the scrolling thread's scroll, delivered first
    scroller.dispatchEvent(new Event("scroll"));
    await frames();
    expect(scroller.scrollTop).toBe(300); // nobody's yet: put back
    scroller.dispatchEvent(wheel);
    await frames();
    expect(scroller.scrollTop).toBe(400);
    // It is the reader's now: their next scroll stands too.
    scroller.dispatchEvent(wheelMadeNow(100));
    top = 500;
    scroller.dispatchEvent(new Event("scroll"));
    await frames();
    expect(scroller.scrollTop).toBe(500);
  });

  it("a wheel made after that reconcile explains nothing: the scroll stays put back", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    top = 400; // the browser's own scroll (a clamp, its anchoring)
    scroller.dispatchEvent(new Event("scroll"));
    await frames();
    expect(scroller.scrollTop).toBe(300);
    scroller.dispatchEvent(wheelMadeNow(100));
    await frames();
    expect(scroller.scrollTop).toBe(300);
  });

  it("only the scroll is made again: the write's correction for rows grown above stands", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    const wheel = wheelMadeNow(100);
    top = 400; // the wheel's scroll, delivered first
    shiftFrom(0, 50); // and every row grew 50 px down in the same frame
    scroller.dispatchEvent(new Event("scroll"));
    DrivenResizeObserver.resize(row(0));
    await frames();
    expect(scroller.scrollTop).toBe(350); // the row on screen kept
    scroller.dispatchEvent(wheel);
    await frames();
    expect(scroller.scrollTop).toBe(450);
  });

  it("a scroll key explains nothing it was made before: its own scroll comes after it", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    const key = new KeyboardEvent("keydown", {
      key: "PageDown",
      bubbles: true,
    });
    Object.defineProperty(key, "timeStamp", { value: performance.now() });
    top = 400; // nobody's (a clamp, the browser's anchoring)
    scroller.dispatchEvent(new Event("scroll"));
    await frames();
    expect(scroller.scrollTop).toBe(300);
    document.body.dispatchEvent(key);
    await frames();
    expect(scroller.scrollTop).toBe(300);
  });

  it("a wheel made before a stray scroll of another distance explains nothing (Chromium dispatches a wheel at its next frame, and scrolls after)", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    const wheel = wheelMadeNow(100);
    top = 340; // a stray scroll while the wheel is in flight: not 100
    scroller.dispatchEvent(new Event("scroll"));
    await frames();
    expect(scroller.scrollTop).toBe(300);
    scroller.dispatchEvent(wheel);
    await frames();
    expect(scroller.scrollTop).toBe(300);
  });

  it("a wheel the other way explains nothing", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    const wheel = wheelMadeNow(-100);
    top = 400;
    scroller.dispatchEvent(new Event("scroll"));
    await frames();
    scroller.dispatchEvent(wheel);
    await frames();
    expect(scroller.scrollTop).toBe(300);
  });
});

describe("the scroll owner's resize triggers", () => {
  it("a direct child above the anchor resizing: the owner keeps the anchor", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    press(row(10)); // on screen at 100
    await frames(); // the press's own looks are over
    shiftFrom(5, 50);
    DrivenResizeObserver.resize(row(4));
    await frames();
    expect(scroller.scrollTop).toBe(350);
    expect(row(10).getBoundingClientRect().top).toBe(100);
  });

  it("rows above an anchor that is a direct child are observed once: no placement walk over them", async () => {
    top = 300;
    draw(rows(0, 40));
    await frames();
    press(row(10));
    await frames();
    for (const i of [0, 4, 9, 30])
      expect(DrivenResizeObserver.watching(row(i))).toBe(1);
  });

  it("a box above the anchor inside its full-height child resizing: the owner keeps the anchor", async () => {
    top = 300;
    // The child does not grow (full height): only the placement tracker,
    // over the boxes inside it, sees a row above the anchor resize.
    draw(
      <div data-pane="" data-y={0} data-h={1600}>
        {rows(0, 40)}
      </div>,
    );
    await frames();
    press(row(10));
    await frames();
    shiftFrom(5, 50);
    DrivenResizeObserver.resize(row(4));
    await frames();
    expect(scroller.scrollTop).toBe(350);
    expect(row(10).getBoundingClientRect().top).toBe(100);
  });

  it("a `display: contents` child filled after the owner attached: its rows are observed, and the scroller's child list stays watched", async () => {
    top = 300;
    const drawWith = (filled: boolean) =>
      draw(
        <>
          <div style={{ display: "contents" }} data-section="">
            {filled ? rows(0, 8) : null}
          </div>
          {rows(8, 40)}
        </>,
      );
    drawWith(false);
    await frames();
    press(row(10));
    await frames();
    drawWith(true);
    await frames();
    expect(DrivenResizeObserver.watching(row(4))).toBe(1);
    shiftFrom(5, 50);
    DrivenResizeObserver.resize(row(4));
    await frames();
    expect(scroller.scrollTop).toBe(350);
  });

  it("a row inside an earlier `display: contents` child resizing: the owner keeps the anchor", async () => {
    top = 300;
    draw(
      <>
        <div style={{ display: "contents" }} data-section="">
          {rows(0, 8)}
        </div>
        {rows(8, 40)}
      </>,
    );
    await frames();
    press(row(10));
    await frames();
    expect(DrivenResizeObserver.watching(row(4))).toBe(1);
    shiftFrom(5, 50);
    DrivenResizeObserver.resize(row(4));
    await frames();
    expect(scroller.scrollTop).toBe(350);
  });
});
