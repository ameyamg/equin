import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import {
  unownedScroller,
  useScrollOwner,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { Scroll } from "../internal/scroll";

// A SCROLLER IS OWNED, OR DECLARED UNOWNED FOR A REASON — NEVER BOTH.

afterEach(() => cleanup());

const owned = (el: Element | null) => el?.hasAttribute("data-scroll-owned");
const unowned = (el: Element | null) => el?.getAttribute("data-scroll-unowned");

describe("<Scroll unowned>", () => {
  it("stamps the reason and stays unowned; an undeclared vertical scroller is owned", () => {
    const { container } = render(
      <>
        <Scroll data-testid="a" unowned={{ why: "test-control" }}>
          x
        </Scroll>
        <Scroll data-testid="b">y</Scroll>
      </>,
    );
    const [a, b] = container.querySelectorAll("[data-scroller]");
    expect(unowned(a!)).toBe("test-control");
    expect(owned(a!)).toBe(false);
    expect(owned(b!)).toBe(true);
    expect(unowned(b!)).toBeNull();
  });

  it("a sideways scroller is never owned", () => {
    const { container } = render(<Scroll axis="x">x</Scroll>);
    expect(owned(container.firstElementChild)).toBe(false);
  });

  it("throws on a sideways scroller", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() =>
      render(
        <Scroll axis="x" unowned={{ why: "test-control" }}>
          x
        </Scroll>,
      ),
    ).toThrow(/vertical offset only/);
  });
});

describe("unownedScroller", () => {
  it("stamps until undone, and refuses a second declaration", () => {
    const el = document.createElement("div");
    const undo = unownedScroller(el, { why: "third-party-writer" });
    expect(unowned(el)).toBe("third-party-writer");
    expect(() => unownedScroller(el, { why: "never-scrolls" })).toThrow(
      /already declared unowned/,
    );
    undo();
    expect(unowned(el)).toBeNull();
  });

  it("the owner refuses a declared scroller", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const el = document.createElement("div");
    document.body.append(el);
    unownedScroller(el, { why: "draws-its-own-scroll" });
    function Own() {
      useScrollOwner(el);
      return null;
    }
    expect(() => render(<Own />)).toThrow(
      /declared unowned \(draws-its-own-scroll\)/,
    );
    el.remove();
  });

  it("refuses an owned scroller", () => {
    const { container } = render(<Scroll>x</Scroll>);
    const el = container.querySelector<HTMLElement>("[data-scroller]")!;
    expect(() => unownedScroller(el, { why: "test-control" })).toThrow();
  });
});
