import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Scroll } from "../index";

// A SCROLLER THAT SCROLLS VERTICALLY TAKES THE FOCUS ON A PRESS UNDER A
// FOCUSABLE BOX, AND IS LEFT TO THE BROWSER AT REST AND ELSEWHERE.
//
// A click on plain content focuses the nearest focusable ancestor, and the
// keyboard scrolls from the focused box upward: a scroller under a focusable
// box (a popup) that is not focusable itself is dead to PageDown and the
// arrows. With no focusable box around, the browser scrolls the scroller under
// the last click by itself, so nothing is written. At rest it carries no
// `tabindex`: Chrome makes a scroller with no focusable child a Tab stop,
// which a rendered -1 removed. jsdom has no click focus: these pin the
// attribute the browser acts on.

afterEach(() => cleanup());

function scrollerOf(ui: React.ReactElement): HTMLElement {
  const view = render(<div tabIndex={-1}>{ui}</div>);
  const scroller = view.container.querySelector<HTMLElement>("[data-probe]");
  if (scroller === null) throw new Error("no scroller rendered");
  return scroller;
}

describe("Scroll's press focus", () => {
  it("has no tabindex at rest, and is its content's nearest focusable box while pressed", () => {
    for (const axis of ["y", "both"] as const) {
      const scroller = scrollerOf(
        <Scroll axis={axis} data-probe="">
          <p>content</p>
        </Scroll>,
      );
      const content = scroller.querySelector("p");
      if (content === null) throw new Error("no content");
      expect(scroller.hasAttribute("tabindex")).toBe(false);
      fireEvent.pointerDown(content);
      expect(content.closest("[tabindex]")).toBe(scroller);
      expect(scroller.getAttribute("tabindex")).toBe("-1");
      cleanup();
    }
  });

  it("gives the attribute back when it loses the focus", () => {
    const scroller = scrollerOf(
      <Scroll data-probe="">
        <p>content</p>
      </Scroll>,
    );
    fireEvent.pointerDown(scroller);
    scroller.focus();
    fireEvent.pointerUp(scroller);
    expect(scroller.getAttribute("tabindex")).toBe("-1");
    // The window lost the focus: the scroller is still the active element.
    fireEvent.blur(scroller);
    expect(scroller.getAttribute("tabindex")).toBe("-1");
    scroller.blur();
    expect(scroller.hasAttribute("tabindex")).toBe(false);
  });

  it("a touch press keeps the attribute past its pointerup, and gives it back when cancelled", () => {
    const scroller = scrollerOf(
      <Scroll data-probe="">
        <p>content</p>
      </Scroll>,
    );
    // A tap focuses on the mousedown that FOLLOWS its pointerup.
    fireEvent.pointerDown(scroller, { pointerType: "touch" });
    fireEvent.pointerUp(scroller, { pointerType: "touch" });
    expect(scroller.getAttribute("tabindex")).toBe("-1");
    scroller.focus();
    scroller.blur();
    // The press became a scroll.
    fireEvent.pointerDown(scroller, { pointerType: "touch" });
    fireEvent.pointerCancel(scroller, { pointerType: "touch" });
    expect(scroller.hasAttribute("tabindex")).toBe(false);
  });

  it("gives the attribute back when a press that focused nothing ends outside", () => {
    const scroller = scrollerOf(
      <Scroll data-probe="">
        <p>content</p>
      </Scroll>,
    );
    fireEvent.pointerDown(scroller);
    fireEvent.pointerUp(document.body);
    expect(scroller.hasAttribute("tabindex")).toBe(false);
  });

  it("gives the attribute back when the press focused something else", () => {
    const scroller = scrollerOf(
      <Scroll data-probe="">
        <button type="button">inside</button>
        <p>content</p>
      </Scroll>,
    );
    const button = scroller.querySelector("button");
    if (button === null) throw new Error("no button");
    // A control inside took the focus.
    fireEvent.pointerDown(button);
    button.focus();
    expect(scroller.hasAttribute("tabindex")).toBe(false);
    button.blur();
    // Nothing took it (the press was prevented, or became a touch scroll).
    fireEvent.pointerDown(scroller);
    fireEvent.pointerUp(scroller);
    expect(scroller.hasAttribute("tabindex")).toBe(false);
    fireEvent.pointerDown(scroller);
    fireEvent.pointerCancel(scroller);
    expect(scroller.hasAttribute("tabindex")).toBe(false);
  });

  it("takes nothing with no focusable box around it", () => {
    const view = render(
      <div>
        <Scroll data-probe="">
          <p>content</p>
        </Scroll>
      </div>,
    );
    const scroller = view.container.querySelector<HTMLElement>("[data-probe]");
    if (scroller === null) throw new Error("no scroller rendered");
    fireEvent.pointerDown(scroller.querySelector("p")!);
    expect(scroller.hasAttribute("tabindex")).toBe(false);
  });

  it("a sideways scroller and one that opts out never take it", () => {
    for (const ui of [
      <Scroll key="x" axis="x" data-probe="" />,
      <Scroll key="off" pressFocus={false} data-probe="" />,
    ]) {
      const scroller = scrollerOf(ui);
      fireEvent.pointerDown(scroller);
      expect(scroller.hasAttribute("tabindex")).toBe(false);
      cleanup();
    }
  });

  it("a caller that states tabIndex keeps it", () => {
    const stop = scrollerOf(<Scroll tabIndex={0} data-probe="" />);
    fireEvent.pointerDown(stop);
    stop.focus();
    stop.blur();
    expect(stop.getAttribute("tabindex")).toBe("0");
  });

  it("the caller's own handlers still run", () => {
    const seen: string[] = [];
    const scroller = scrollerOf(
      <Scroll
        data-probe=""
        onPointerDownCapture={() => seen.push("down")}
        onBlur={() => seen.push("blur")}
      />,
    );
    fireEvent.pointerDown(scroller);
    scroller.focus();
    scroller.blur();
    expect(seen).toEqual(["down", "blur"]);
  });
});
