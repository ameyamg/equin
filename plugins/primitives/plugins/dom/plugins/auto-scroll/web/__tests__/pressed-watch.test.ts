import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installPressedWatch,
  type PressedMovedFault,
} from "../internal/pressed-watch";

/**
 * A scroller and a pressed row with a layout of their own (jsdom has none):
 * the row sits `rowAt` px into the content; `scrollTop` moves it.
 */
function fakeLayout() {
  const scroller = document.createElement("div");
  scroller.setAttribute("data-scroller", "");
  // The content's top (what the row is measured from), and the row in it.
  const content = document.createElement("div");
  const row = document.createElement("button");
  content.append(row);
  scroller.append(content);
  document.body.append(scroller);
  const layout = { scrollTop: 300, rowAt: 500, width: 600 };
  const def = (el: HTMLElement, props: Record<string, () => unknown>) => {
    for (const [k, get] of Object.entries(props))
      Object.defineProperty(el, k, { configurable: true, get });
  };
  def(scroller, {
    scrollTop: () => layout.scrollTop,
    scrollHeight: () => 2000,
    clientHeight: () => 400,
    offsetTop: () => 0,
    offsetParent: () => null,
  });
  def(content, {
    offsetTop: () => 0,
    offsetParent: () => document.body,
  });
  def(row, {
    offsetTop: () => layout.rowAt,
    offsetParent: () => document.body,
  });
  scroller.getBoundingClientRect = () =>
    DOMRect.fromRect({ y: 0, height: 400 });
  row.getBoundingClientRect = () =>
    DOMRect.fromRect({ y: layout.rowAt - layout.scrollTop, height: 20 });
  return { scroller, row, layout };
}

/** A press, then the first frame painted after it: the watch's baseline. */
function press(target: Element) {
  pressOnly(target);
  vi.advanceTimersByTime(16);
}
function pressOnly(target: Element) {
  target.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      isPrimary: true,
      button: 0,
      clientX: 10,
      clientY: 10,
    }),
  );
}
function release() {
  window.dispatchEvent(new PointerEvent("pointerup", { isPrimary: true }));
}

let faults: PressedMovedFault[];
let uninstall: () => void;
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
  });
  faults = [];
  uninstall = installPressedWatch((f) => faults.push(f));
});
afterEach(() => {
  uninstall();
  vi.useRealTimers();
  document.body.replaceChildren();
});

/** Run `ms` of frames, calling `each` before every frame. */
function frames(ms: number, each: () => void = () => undefined) {
  for (let t = 0; t < ms; t += 16) {
    each();
    vi.advanceTimersByTime(16);
  }
}

describe("installPressedWatch", () => {
  it("files a press whose element the scroller moves with no reader input", () => {
    const { row, layout } = fakeLayout();
    press(row);
    release();
    // The bug-1 shape: the offset creeps down by 0.5 px a frame.
    let n = 0;
    frames(1500, () => {
      if (n++ < 40) layout.scrollTop -= 0.5;
    });
    expect(faults).toHaveLength(1);
    const f = faults[0]!;
    expect(f.pressed).toBe(row);
    expect(f.peak.by).toBeCloseTo(20);
    expect(f.ended).toBe("settled");
    expect(f.frames.at(-1)!.scrollTop).toBeCloseTo(280);
  });

  /** The row inside a pin head (`PinnedFold`'s), its top inset 12 px above it. */
  function inPinHead(
    layout: { scrollTop: number; rowAt: number },
    row: HTMLElement,
  ) {
    const head = document.createElement("div");
    head.setAttribute("data-pin-head", "");
    row.replaceWith(head);
    head.append(row);
    head.getBoundingClientRect = () =>
      DOMRect.fromRect({ y: layout.rowAt - 12 - layout.scrollTop, height: 52 });
  }

  it("files nothing from a layout the press found but no frame painted", () => {
    // A commit lays the offset out 57 px off; the scroll owner corrects it
    // in the next frame's after-layout phase, before that frame paints. A
    // press in between finds the uncorrected layout — never on screen.
    const { row, layout } = fakeLayout();
    layout.scrollTop = 357;
    pressOnly(row);
    layout.scrollTop = 300;
    release();
    frames(1000);
    expect(faults).toHaveLength(0);
  });

  it("files nothing for a pin head partly above the scroller coming down to where it pins", () => {
    // Mail: a message's header flush with the pane's top, its head's 12 px
    // inset above it; opened, the head pins at the top, so the header comes
    // down 12 px, once.
    const { row, layout } = fakeLayout();
    layout.rowAt = layout.scrollTop;
    inPinHead(layout, row);
    press(row);
    release();
    frames(100, () => (layout.scrollTop = 288));
    frames(1000);
    expect(faults).toHaveLength(0);
  });

  it("files a pin head's move past how far it was above the scroller", () => {
    const { row, layout } = fakeLayout();
    layout.rowAt = layout.scrollTop;
    inPinHead(layout, row);
    press(row);
    release();
    // Down 200 px, still in view: more than the head's 12 px above the edge.
    frames(100, () => (layout.scrollTop = 100));
    frames(1000);
    expect(faults).toHaveLength(1);
  });

  it("files the same move when the pin head was not above the scroller", () => {
    const { row, layout } = fakeLayout();
    layout.rowAt = layout.scrollTop + 100;
    inPinHead(layout, row);
    press(row);
    release();
    frames(100, () => (layout.scrollTop = 288));
    frames(1000);
    expect(faults).toHaveLength(1);
  });

  it("files nothing for a move within one px", () => {
    const { row, layout } = fakeLayout();
    press(row);
    release();
    frames(100, () => (layout.scrollTop = 300.5));
    frames(1000);
    expect(faults).toHaveLength(0);
  });

  it("files nothing when the reader scrolls during the motion", () => {
    const { scroller, row, layout } = fakeLayout();
    press(row);
    release();
    frames(100, () => (layout.scrollTop -= 2));
    scroller.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    frames(1000, () => (layout.scrollTop -= 2));
    expect(faults).toHaveLength(0);
  });

  it("files nothing when the pressed element leaves", () => {
    const { row, layout } = fakeLayout();
    press(row);
    release();
    frames(100, () => (layout.scrollTop -= 2));
    row.remove();
    frames(1000);
    expect(faults).toHaveLength(0);
  });

  it("files nothing for a link, a drag, or a press outside any scroller", () => {
    const { row, layout } = fakeLayout();
    const link = document.createElement("a");
    link.href = "#x";
    row.parentElement!.append(link);
    press(link);
    release();
    frames(300, () => (layout.scrollTop -= 2));

    press(row);
    window.dispatchEvent(
      new PointerEvent("pointermove", {
        isPrimary: true,
        clientX: 40,
        clientY: 10,
      }),
    );
    release();
    frames(300, () => (layout.scrollTop -= 2));

    const outside = document.createElement("button");
    document.body.append(outside);
    press(outside);
    release();
    frames(1000, () => (layout.scrollTop -= 2));
    expect(faults).toHaveLength(0);
  });

  it("files nothing when content above reflows with the offset still", () => {
    const { row, layout } = fakeLayout();
    press(row);
    release();
    frames(200, () => (layout.rowAt += 5));
    frames(1000);
    expect(faults).toHaveLength(0);
  });

  it("watches a tap through its own touchstart", () => {
    const { scroller, row, layout } = fakeLayout();
    press(row);
    scroller.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    release();
    let n = 0;
    frames(1500, () => {
      if (n++ < 20) layout.scrollTop -= 1;
    });
    expect(faults).toHaveLength(1);
  });

  it("files nothing when the scroller's width changes (a resize rewraps)", () => {
    const { row, layout } = fakeLayout();
    press(row);
    release();
    layout.width = 500;
    frames(1000, () => (layout.scrollTop -= 2));
    expect(faults).toHaveLength(0);
  });

  it("does not judge while the pointer is down, and caps a motion that never settles", () => {
    const { row, layout } = fakeLayout();
    press(row);
    frames(4100, () => (layout.scrollTop -= 0.5));
    expect(faults).toHaveLength(1);
    expect(faults[0]!.ended).toBe("capped");
    expect(faults[0]!.releasedAt).toBeNull();
  });
});
