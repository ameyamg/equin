import { afterEach, describe, expect, it } from "vitest";
import { listenForReaderInput, type ReaderInput } from "../reader-input";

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

  it("counts a press on the scroller itself (the scrollbar) and its release", () => {
    const el = makeScroller();
    const { seen } = setup(el);
    el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    window.dispatchEvent(new Event("pointerup"));
    expect(seen).toEqual(["press", "release"]);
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
