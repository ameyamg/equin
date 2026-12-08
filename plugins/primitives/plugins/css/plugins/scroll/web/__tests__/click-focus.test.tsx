import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Scroll } from "../index";

// A SCROLLER THAT SCROLLS VERTICALLY TAKES THE FOCUS ON A CLICK.
//
// A click on plain content focuses the nearest focusable ancestor, and the
// keyboard scrolls from the focused box upward: a scroller under a focusable
// box (a pane body, a raised surface) that is not focusable itself is dead to
// PageDown and the arrows. jsdom has no click focus: these pin the attribute
// the browser acts on.

afterEach(() => cleanup());

function scrollerOf(ui: React.ReactElement): Element {
  const view = render(<div tabIndex={-1}>{ui}</div>);
  const scroller = view.container.querySelector("[data-probe]");
  if (scroller === null) throw new Error("no scroller rendered");
  return scroller;
}

describe("Scroll's click focus", () => {
  it("a scroller that scrolls vertically is its content's nearest focusable box, and no Tab stop", () => {
    for (const axis of ["y", "both"] as const) {
      const scroller = scrollerOf(
        <Scroll axis={axis} data-probe="">
          <p>content</p>
        </Scroll>,
      );
      expect(scroller.querySelector("p")?.closest("[tabindex]")).toBe(scroller);
      expect(scroller.getAttribute("tabindex")).toBe("-1");
      expect(scroller.className).toContain("outline-none");
      cleanup();
    }
  });

  it("a sideways scroller is left to the browser", () => {
    const scroller = scrollerOf(<Scroll axis="x" data-probe="" />);
    expect(scroller.hasAttribute("tabindex")).toBe(false);
    expect(scroller.className).not.toContain("outline-none");
  });

  it("a caller that states tabIndex decides, undefined included", () => {
    const stop = scrollerOf(<Scroll tabIndex={0} data-probe="" />);
    expect(stop.getAttribute("tabindex")).toBe("0");
    // Its focus ring is its own: the primitive hides none.
    expect(stop.className).not.toContain("outline-none");
    cleanup();
    const none = scrollerOf(<Scroll tabIndex={undefined} data-probe="" />);
    expect(none.hasAttribute("tabindex")).toBe(false);
  });
});
