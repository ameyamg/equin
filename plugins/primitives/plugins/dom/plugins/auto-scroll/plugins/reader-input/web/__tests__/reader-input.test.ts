import { afterEach, describe, expect, it } from "vitest";
import {
  announceFrameInput,
  DRAG_PX,
  inputUnheardIn,
  listenForFrameInput,
  listenForReaderInput,
  pressCanScroll,
  type ReaderInput,
} from "../reader-input";

afterEach(() => {
  document.body.replaceChildren();
});

function setup(scope: Element | Document = makeScroller()) {
  const seen: ReaderInput[] = [];
  const stop = listenForReaderInput(scope, (input) => seen.push(input));
  return { seen, stop };
}

function makeScroller() {
  const el = document.createElement("div");
  el.append(document.createElement("p"));
  document.body.append(el);
  return el;
}

function key(target: EventTarget, init: KeyboardEventInit) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, ...init }),
  );
}

describe("listenForReaderInput", () => {
  it("reports wheel, touchstart and touchmove inside the scope as a gesture", () => {
    const el = makeScroller();
    const { seen } = setup(el);
    const child = el.firstElementChild!;
    for (const type of ["wheel", "touchstart", "touchmove"])
      child.dispatchEvent(new Event(type, { bubbles: true }));
    expect(seen).toEqual(["gesture", "gesture", "gesture"]);
  });

  it("reports input announced from inside a frame of the scope as a gesture", () => {
    // The frame's document gets the wheel; the page gets only its scroll.
    const el = makeScroller();
    const frame = document.createElement("section");
    el.append(frame);
    const outside = document.createElement("section");
    document.body.append(outside);
    const { seen } = setup(el);
    const wheel = { kind: "wheel", deltaX: 0, deltaY: -40 } as const;
    announceFrameInput(outside, wheel);
    expect(seen).toEqual([]);
    announceFrameInput(frame, wheel);
    announceFrameInput(frame, { kind: "touchmove", x: 1, y: 2, touches: 1 });
    announceFrameInput(frame, { kind: "key" });
    // A finger lifting scrolls nothing.
    announceFrameInput(frame, { kind: "touchend", touches: 0 });
    expect(seen).toEqual(["gesture", "gesture", "gesture"]);
  });

  it("hands the input itself, and its frame, to listenForFrameInput", () => {
    const el = makeScroller();
    const frame = document.createElement("section");
    el.append(frame);
    const heard: unknown[] = [];
    const stop = listenForFrameInput(window, (f, input) =>
      heard.push([f, input]),
    );
    const wheel = { kind: "wheel", deltaX: 0, deltaY: -40 } as const;
    announceFrameInput(frame, wheel);
    stop();
    announceFrameInput(frame, wheel);
    expect(heard).toEqual([[frame, wheel]]);
  });

  it("counts a press on the scroller itself (the scrollbar) and its release", () => {
    const el = makeScroller();
    const { seen } = setup(el);
    el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    window.dispatchEvent(new Event("pointerup"));
    expect(seen).toEqual(["press", "release"]);
  });

  /** The scope's box: 0–100 px on both axes (jsdom lays out nothing). */
  function boxed(el: Element): void {
    el.getBoundingClientRect = () =>
      DOMRect.fromRect({ x: 0, y: 0, width: 100, height: 100 });
  }

  it("reports a held press leaving the scope's box as a drag, even inside the slop", () => {
    // A selection dragged just past the scroller's edge autoscrolls.
    const el = makeScroller();
    boxed(el);
    const { seen } = setup(el);
    const at = (type: string, y: number) =>
      new MouseEvent(type, { bubbles: true, clientX: 50, clientY: y });
    el.firstElementChild!.dispatchEvent(at("pointerdown", 98));
    window.dispatchEvent(at("pointermove", 100)); // on the edge: inside
    window.dispatchEvent(at("pointermove", 102)); // 4 px moved, outside
    expect(seen).toEqual(["press", "drag"]);
  });

  it("reports a held press moving past DRAG_PX as a drag, once per press", () => {
    const el = makeScroller();
    boxed(el);
    const { seen } = setup(el);
    const at = (type: string, x: number) =>
      new MouseEvent(type, { bubbles: true, clientX: x, clientY: 50 });
    // No press: a move is nothing.
    window.dispatchEvent(at("pointermove", 100));
    el.firstElementChild!.dispatchEvent(at("pointerdown", 10));
    window.dispatchEvent(at("pointermove", 10 + DRAG_PX)); // inside the slop
    window.dispatchEvent(at("pointermove", 10 + DRAG_PX + 1));
    window.dispatchEvent(at("pointermove", 50));
    window.dispatchEvent(at("pointerup", 50));
    window.dispatchEvent(at("pointermove", 200)); // released
    expect(seen).toEqual(["press", "drag", "release"]);
  });

  it("reports a release only for a press it saw, once", () => {
    const { seen } = setup();
    window.dispatchEvent(new Event("pointerup"));
    window.dispatchEvent(new Event("pointercancel"));
    expect(seen).toEqual([]);
  });

  it("sees input whose propagation a handler inside stopped", () => {
    const el = makeScroller();
    const child = el.firstElementChild!;
    child.addEventListener("pointerdown", (e) => e.stopPropagation());
    const { seen } = setup(el);
    child.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(seen).toEqual(["press"]);
  });

  it("ignores input outside the scope", () => {
    const el = makeScroller();
    const other = makeScroller();
    const { seen } = setup(el);
    other.dispatchEvent(new Event("wheel", { bubbles: true }));
    other.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    key(other.firstElementChild!, { key: "PageDown" });
    expect(seen).toEqual([]);
  });

  it("counts a scroll key with focus in the scope or on the body", () => {
    const el = makeScroller();
    const { seen } = setup(el);
    key(el.firstElementChild!, { key: "ArrowDown" });
    key(document.body, { key: " " });
    expect(seen).toEqual(["key", "key"]);
  });

  it("ignores a key that does not scroll", () => {
    const el = makeScroller();
    const { seen } = setup(el);
    key(el, { key: "a" });
    key(el, { key: "Tab" });
    expect(seen).toEqual([]);
  });

  it("reports any key typed into an editable inside the scope as an edit, never as a scroll key", () => {
    const el = makeScroller();
    const input = document.createElement("input");
    el.append(input);
    const { seen } = setup(el);
    key(input, { key: "a" });
    key(input, { key: " " });
    key(input, { key: "ArrowUp" });
    expect(seen).toEqual(["edit", "edit", "edit"]);
  });

  it("reports an edit no key announces (a paste, dictation) by its beforeinput", () => {
    const el = makeScroller();
    const area = document.createElement("textarea");
    el.append(area);
    const { seen } = setup(el);
    area.dispatchEvent(
      new InputEvent("beforeinput", {
        bubbles: true,
        inputType: "insertFromPaste",
      }),
    );
    expect(seen).toEqual(["edit"]);
  });

  it("ignores an edit in an editable outside the scope (a composer below the scroller)", () => {
    const el = makeScroller();
    const outside = document.createElement("textarea");
    document.body.append(outside);
    const { seen } = setup(el);
    key(outside, { key: "a" });
    key(outside, { key: "PageDown" });
    outside.dispatchEvent(new InputEvent("beforeinput", { bubbles: true }));
    expect(seen).toEqual([]);
  });

  it("reports ⌘F / Ctrl+F as find wherever focus is", () => {
    const el = makeScroller();
    const outside = document.createElement("textarea");
    document.body.append(outside);
    const { seen } = setup(el);
    key(outside, { key: "f", metaKey: true });
    key(document.body, { key: "F", ctrlKey: true });
    expect(seen).toEqual(["find", "find"]);
  });

  it("takes the whole document as a scope", () => {
    const { seen } = setup(document);
    makeScroller().dispatchEvent(new Event("wheel", { bubbles: true }));
    key(document.body, { key: "End" });
    expect(seen).toEqual(["gesture", "key"]);
  });

  it("stops reporting once unlistened", () => {
    const el = makeScroller();
    const { seen, stop } = setup(el);
    stop();
    el.dispatchEvent(new Event("wheel", { bubbles: true }));
    el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    key(document.body, { key: "PageUp" });
    expect(seen).toEqual([]);
  });
});

describe("pressCanScroll", () => {
  it("a press on the scroller itself (its scrollbar) or with another button can scroll; a primary press on content cannot", () => {
    const el = makeScroller();
    const row = el.firstElementChild!;
    expect(pressCanScroll(el, { target: el, button: 0 })).toBe(true);
    expect(pressCanScroll(el, { target: row, button: 1 })).toBe(true);
    expect(pressCanScroll(el, { target: row, button: 0 })).toBe(false);
  });
});

describe("inputUnheardIn", () => {
  it("is false with no frame under the pointer or focused", () => {
    expect(inputUnheardIn(makeScroller())).toBe(false);
  });

  it("is true while a frame inside the scope holds the focus, false for one outside", () => {
    const el = makeScroller();
    const other = makeScroller();
    const frame = document.createElement("iframe");
    el.append(frame);
    frame.focus();
    expect(document.activeElement).toBe(frame);
    expect(inputUnheardIn(el)).toBe(true);
    expect(inputUnheardIn(other)).toBe(false);
  });
});
