import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installUnownedScrollWatch,
  UnownedScrollerError,
} from "../unowned-scroll-watch";

// A VERTICAL SCROLLER THAT MOVES IS OWNED OR DECLARED — ELSE IT IS REPORTED, ONCE.

let reported: unknown[];
let uninstall: () => void;

beforeEach(() => {
  reported = [];
  vi.stubGlobal("reportError", (err: unknown) => reported.push(err));
  uninstall = installUnownedScrollWatch(document);
});

afterEach(() => {
  uninstall();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function scroller(
  attrs: Record<string, string> = {},
  overflowY = "auto",
): HTMLElement {
  const el = document.createElement("div");
  el.style.overflowY = overflowY;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  let top = 0;
  Object.defineProperty(el, "scrollTop", {
    get: () => top,
    set: (v: number) => {
      top = v;
    },
  });
  document.body.append(el);
  return el;
}

function scrollTo(el: HTMLElement, top: number): void {
  el.scrollTop = top;
  el.dispatchEvent(new Event("scroll"));
}

describe("the unowned-scroller watch", () => {
  it("reports a raw vertical scroller the first time it moves, once", () => {
    const el = scroller({ class: "raw-list" });
    scrollTo(el, 120);
    scrollTo(el, 240);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toBeInstanceOf(UnownedScrollerError);
    expect(String(reported[0])).toMatch(/div\.raw-list/);
  });

  it("one report per place: the subject is the scroller's owner, not the page load", () => {
    const owner = document.createElement("section");
    owner.setAttribute(
      "data-ui-owner",
      "RawList@plugins/x/web/raw-list.tsx:12",
    );
    document.body.append(owner);
    const a = scroller();
    const b = scroller();
    owner.append(a, b);
    scrollTo(a, 120);
    scrollTo(b, 120);
    scrollTo(scroller({ class: "elsewhere" }), 120);
    expect(reported).toHaveLength(2);
    expect((reported[0] as UnownedScrollerError).subject).toBe(
      "unowned scroller RawList@plugins/x/web/raw-list.tsx:12",
    );
    expect((reported[1] as UnownedScrollerError).subject).toBe(
      "unowned scroller div.elsewhere",
    );
  });

  it("leaves an owned or a declared scroller alone", () => {
    scrollTo(scroller({ "data-scroll-owned": "" }), 120);
    scrollTo(scroller({ "data-scroll-unowned": "third-party-writer" }), 120);
    expect(reported).toHaveLength(0);
  });

  it("a box that only clips is not a scroller (a caret scrolls a closed peek)", () => {
    scrollTo(scroller({}, "hidden"), 40);
    scrollTo(scroller({}, "clip"), 40);
    expect(reported).toHaveLength(0);
  });

  it("a sideways scroll, a form control and the document are not judged", () => {
    const strip = scroller();
    strip.dispatchEvent(new Event("scroll")); // scrollLeft moved, scrollTop 0
    const area = document.createElement("textarea");
    document.body.append(area);
    area.dispatchEvent(new Event("scroll"));
    document.dispatchEvent(new Event("scroll"));
    expect(reported).toHaveLength(0);
  });
});
