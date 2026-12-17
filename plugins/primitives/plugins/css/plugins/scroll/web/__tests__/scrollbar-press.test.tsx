import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import {
  pressOnScrollbar,
  ScrollbarPressKeepsFocus,
} from "../internal/scrollbar-press";

// A PRESS ON A SCROLLBAR NEVER MOVES THE FOCUS.
//
// With a search input focused, a press on the list's scrollbar beside it
// focused the box around the list (a popup, the scroller), and the typing went
// nowhere. jsdom lays nothing out: the scroller's geometry is stated — a
// 300×150 box whose vertical bar takes 14 px on the right.

afterEach(() => cleanup());

function scroller(
  tag = "div",
  overflowY = "auto",
  clientWidth = 286,
): HTMLElement {
  const el = document.createElement(tag);
  el.style.overflowY = overflowY;
  const sizes = {
    offsetWidth: 300,
    offsetHeight: 150,
    clientWidth,
    clientHeight: 150,
    clientLeft: 0,
    clientTop: 0,
  };
  for (const [key, value] of Object.entries(sizes))
    Object.defineProperty(el, key, { value });
  el.getBoundingClientRect = () =>
    ({ left: 10, top: 20, width: 300, height: 150 }) as DOMRect;
  document.body.append(el);
  return el;
}

describe("pressOnScrollbar", () => {
  it("is true on the bar and false on the content", () => {
    const el = scroller();
    expect(pressOnScrollbar(el, { clientX: 10 + 290, clientY: 60 })).toBe(true);
    expect(pressOnScrollbar(el, { clientX: 10 + 100, clientY: 60 })).toBe(
      false,
    );
    el.remove();
  });

  it("is false on a box that does not scroll (an inline span: client width 0)", () => {
    const el = scroller("span", "visible", 0);
    expect(pressOnScrollbar(el, { clientX: 10 + 100, clientY: 60 })).toBe(
      false,
    );
    el.remove();
  });

  it("is false on a box whose bar takes no room (an overlay bar)", () => {
    const el = document.createElement("div");
    expect(pressOnScrollbar(el, { clientX: 0, clientY: 0 })).toBe(false);
  });
});

describe("ScrollbarPressKeepsFocus", () => {
  it("keeps a focused input's focus through a press on a scrollbar only", () => {
    render(<ScrollbarPressKeepsFocus />);
    const input = document.createElement("input");
    document.body.append(input);
    const el = scroller();
    const press = (clientX: number) => {
      const e = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY: 60,
      });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    };
    input.focus();
    expect(press(10 + 290)).toBe(true);
    expect(press(10 + 100)).toBe(false);
    // Nothing focused: nothing to keep.
    input.blur();
    expect(press(10 + 290)).toBe(false);
    el.remove();
    input.remove();
  });
});
