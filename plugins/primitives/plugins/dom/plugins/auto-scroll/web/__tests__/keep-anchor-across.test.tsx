import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KeepAnchorAcross } from "../keep-anchor-across";

/**
 * jsdom has no layout: each row is laid out at the place given by its
 * `data-y` (content px) and is 40 px tall; the scroller's viewport is 0–200 px
 * on screen, so a row's top on screen is its `data-y` minus `scrollTop`.
 */
const ROW = 40;
const realRect = HTMLElement.prototype.getBoundingClientRect;
let scroller: HTMLDivElement;
let root: Root;

beforeEach(() => {
  scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  let top = 0;
  Object.defineProperty(scroller, "scrollTop", {
    get: () => top,
    set: (v: number) => {
      top = v;
    },
  });
  document.body.append(scroller);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this === scroller) return DOMRect.fromRect({ y: 0, height: 200 });
    const y = this.dataset.y;
    if (y === undefined) return realRect.call(this);
    return DOMRect.fromRect({ y: Number(y) - scroller.scrollTop, height: ROW });
  };
  root = createRoot(scroller);
});

afterEach(() => {
  act(() => root.unmount());
  HTMLElement.prototype.getBoundingClientRect = realRect;
  document.body.replaceChildren();
});

/** Rows drawn one after another from the top, in the order given. */
function render(keys: readonly string[]) {
  act(() =>
    root.render(
      <KeepAnchorAcross changeKey={keys.length} anchorAttr="data-row-key">
        {keys.map((key, i) => (
          <button key={key} data-row-key={key} data-y={i * ROW}>
            {key}
          </button>
        ))}
      </KeepAnchorAcross>,
    ),
  );
}

const row = (key: string) =>
  scroller.querySelector<HTMLElement>(`[data-row-key="${key}"]`)!;

describe("KeepAnchorAcross", () => {
  it("keeps the first row on screen where it is when rows land above it", () => {
    render(["a", "b", "c", "d"]);
    scroller.scrollTop = 40; // b at the top
    render(["x", "y", "a", "b", "c", "d"]);
    expect(row("b").getBoundingClientRect().top).toBe(0);
  });

  it("leaves the view alone when rows land below the first row on screen", () => {
    render(["a", "b", "c", "d"]);
    render(["a", "x", "y", "b", "c", "d"]);
    expect(scroller.scrollTop).toBe(0);
  });

  it("keeps the focused row where it is when rows land between it and the top of the view", () => {
    // End focused the last row; a section above it grows its next page.
    render(["a", "b", "c", "d"]);
    row("d").focus();
    expect(row("d").getBoundingClientRect().top).toBe(120);
    render(["a", "b", "x", "y", "z", "c", "d"]);
    expect(row("d").getBoundingClientRect().top).toBe(120);
    expect(document.activeElement).toBe(row("d"));
  });

  it("anchors on the first row on screen when the focused row is off screen", () => {
    render(["a", "b", "c", "d", "e", "f", "g", "h"]);
    row("h").focus(); // at 280: below the 200 px viewport
    render(["a", "x", "b", "c", "d", "e", "f", "g", "h"]);
    expect(scroller.scrollTop).toBe(0);
  });
});
