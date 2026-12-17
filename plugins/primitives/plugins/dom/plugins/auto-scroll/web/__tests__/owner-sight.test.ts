import { describe, expect, it } from "vitest";
import { firstOnScreen } from "../internal/owner-sight";

/** A box laid out at [top, top + height) — jsdom lays nothing out. */
function box(top: number, height: number, attrs: Record<string, string> = {}) {
  const el = document.createElement("div");
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.getBoundingClientRect = () =>
    ({
      top,
      bottom: top + height,
      height,
      left: 0,
      right: 100,
      width: 100,
    }) as DOMRect;
  return el;
}

const view = { top: 0, bottom: 700 };

describe("firstOnScreen", () => {
  it("descends into a box that only starts on screen, to the row the reader sees", () => {
    // A transcript at its top: the region starts on screen and holds every
    // row; older pages land inside it, above the first row.
    const scroller = box(0, 700);
    const sentinel = box(0, 0);
    const region = box(0, 3000);
    const first = box(8, 200);
    region.append(first, box(208, 400));
    scroller.append(sentinel, region);
    expect(firstOnScreen(scroller, null, view)).toBe(first);
  });

  it("stops at a box wholly on screen", () => {
    const scroller = box(0, 700);
    const card = box(20, 300);
    card.append(box(20, 40), box(60, 260));
    scroller.append(card);
    expect(firstOnScreen(scroller, null, view)).toBe(card);
  });

  it("skips a loader: it is replaced by the content it stands for", () => {
    const scroller = box(0, 700);
    const region = box(0, 3000);
    const row = box(40, 200);
    region.append(box(0, 40, { "aria-busy": "true" }), row);
    scroller.append(region);
    expect(firstOnScreen(scroller, null, view)).toBe(row);
  });
});

describe("layoutMotionRuns", () => {
  /** A running, finite keyframe animation over `props` (jsdom has no Web
   *  Animations: the effect class is stubbed for `instanceof`). */
  class StubKeyframeEffect {
    constructor(private readonly props: string[]) {}
    getComputedTiming() {
      return { iterations: 1 };
    }
    getKeyframes() {
      return [Object.fromEntries(this.props.map((p) => [p, "0px"]))];
    }
  }

  function scrollerAnimating(props: string[]): HTMLElement {
    const el = document.createElement("div");
    el.getAnimations = () =>
      [
        { playState: "running", effect: new StubKeyframeEffect(props) },
      ] as unknown as Animation[];
    return el;
  }

  it("counts a width tween: text re-wraps, so boxes move", async () => {
    const g = globalThis as { KeyframeEffect?: unknown };
    const had = g.KeyframeEffect;
    g.KeyframeEffect = StubKeyframeEffect;
    try {
      const { layoutMotionRuns } = await import("../internal/owner-sight");
      expect(layoutMotionRuns(scrollerAnimating(["width", "minWidth"]))).toBe(
        true,
      );
      expect(layoutMotionRuns(scrollerAnimating(["height"]))).toBe(true);
      expect(layoutMotionRuns(scrollerAnimating(["opacity"]))).toBe(false);
    } finally {
      g.KeyframeEffect = had;
    }
  });
});
