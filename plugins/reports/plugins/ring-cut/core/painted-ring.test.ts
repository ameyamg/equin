import { describe, expect, test } from "bun:test";
import {
  colorAlpha,
  colorIsInvisible,
  cutSides,
  paintedRingOf,
  ringBandPoints,
  type PaintedRingStyle,
} from "./painted-ring";

const NO_OUTLINE = {
  outlineStyle: "none",
  outlineWidth: "0px",
  outlineOffset: "0px",
  outlineColor: "rgb(0, 0, 0)",
};

const style = (s: Partial<PaintedRingStyle>): PaintedRingStyle => ({
  boxShadow: "none",
  ...NO_OUTLINE,
  ...s,
});

describe("paintedRingOf", () => {
  test("reads a computed spread ring — the spelling a var() or calc() resolves to", () => {
    const ring = paintedRingOf(
      style({ boxShadow: "rgb(59, 130, 246) 0px 0px 0px 2px" }),
    );
    expect(ring?.via).toBe("box-shadow");
    expect(ring?.reach).toEqual({ top: 2, right: 2, bottom: 2, left: 2 });
  });

  test("Tailwind's composed shadow stack: the transparent layers are no ring, the ring and its offset are one", () => {
    const ring = paintedRingOf(
      style({
        boxShadow:
          "rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgb(255, 255, 255) 0px 0px 0px 2px, oklch(0.6 0.2 250) 0px 0px 0px 4px, rgba(0, 0, 0, 0) 0px 0px 0px 0px",
      }),
    );
    expect(ring?.reach).toEqual({ top: 4, right: 4, bottom: 4, left: 4 });
  });

  test("an offset ring reaches further on one side", () => {
    expect(
      paintedRingOf(style({ boxShadow: "rgb(0, 0, 0) 0px 3px 0px 1px" }))
        ?.reach,
    ).toEqual({ top: 0, right: 1, bottom: 4, left: 1 });
  });

  test("inset, blurred, invisible and spreadless shadows are no ring", () => {
    for (const boxShadow of [
      "rgb(0, 0, 0) 0px 0px 0px 2px inset",
      "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px",
      "rgba(0, 0, 0, 0) 0px 0px 0px 2px",
      "oklch(0.5 0.1 200 / 0) 0px 0px 0px 2px",
      "rgb(0, 0, 0) 4px 4px 0px 0px",
      "none",
    ])
      expect(paintedRingOf(style({ boxShadow }))).toBeUndefined();
  });

  test("an outline reaches its width plus its offset", () => {
    const ring = paintedRingOf(
      style({
        outlineStyle: "solid",
        outlineWidth: "2px",
        outlineOffset: "2px",
        outlineColor: "rgb(1, 2, 3)",
      }),
    );
    expect(ring?.via).toBe("outline");
    expect(ring?.reach.top).toBe(4);
  });

  test("an outline pulled inside, or pulled back short of its width, reaches what is left", () => {
    const inside = { outlineStyle: "solid", outlineColor: "rgb(1, 2, 3)" };
    expect(
      paintedRingOf(
        style({ ...inside, outlineWidth: "2px", outlineOffset: "-2px" }),
      ),
    ).toBeUndefined();
    expect(
      paintedRingOf(
        style({ ...inside, outlineWidth: "2px", outlineOffset: "-1px" }),
      )?.reach.left,
    ).toBe(1);
  });

  test("an outline and a further-reaching shadow: the widest on each side", () => {
    const ring = paintedRingOf(
      style({
        boxShadow: "rgb(0, 0, 0) 0px 0px 0px 6px",
        outlineStyle: "solid",
        outlineWidth: "2px",
        outlineOffset: "0px",
        outlineColor: "rgb(1, 2, 3)",
      }),
    );
    expect(ring?.via).toBe("outline");
    expect(ring?.reach.top).toBe(6);
  });

  test("an outline that paints nothing is no ring", () => {
    expect(
      paintedRingOf(
        style({
          outlineStyle: "solid",
          outlineWidth: "2px",
          outlineOffset: "0px",
          outlineColor: "rgba(0, 0, 0, 0)",
        }),
      ),
    ).toBeUndefined();
    expect(
      paintedRingOf(style({ outlineWidth: "3px", outlineStyle: "none" })),
    ).toBeUndefined();
  });
});

describe("colorIsInvisible", () => {
  test("zero alpha in every computed spelling", () => {
    expect(colorIsInvisible("transparent")).toBe(true);
    expect(colorIsInvisible("rgba(0, 0, 0, 0)")).toBe(true);
    expect(colorIsInvisible("color(srgb 1 0 0 / 0)")).toBe(true);
    expect(colorIsInvisible("rgba(0, 0, 0, 0.5)")).toBe(false);
    expect(colorIsInvisible("oklab(0.5 0.1 0.1 / 0.45)")).toBe(false);
    expect(colorIsInvisible("rgb(0, 0, 0)")).toBe(false);
  });
});

describe("colorAlpha", () => {
  test("black is opaque, a wash is not", () => {
    expect(colorAlpha("rgb(0, 0, 0)")).toBe(1);
    expect(colorAlpha("rgb(30, 41, 0)")).toBe(1);
    expect(colorAlpha("rgba(0, 0, 0, 0.05)")).toBe(0.05);
    expect(colorAlpha("oklch(0.2 0 0 / 40%)")).toBe(0.4);
  });
});

describe("cutSides", () => {
  const clip = { top: 0, right: 100, bottom: 100, left: 0 };
  const reach = { top: 2, right: 2, bottom: 2, left: 2 };

  test("an element flush against the clip loses that side of its ring", () => {
    expect(
      cutSides({ top: 0, right: 50, bottom: 20, left: 10 }, reach, clip),
    ).toEqual(["top"]);
    expect(
      cutSides({ top: 10, right: 100, bottom: 100, left: 0 }, reach, clip),
    ).toEqual(["right", "bottom", "left"]);
  });

  test("an element with room for its ring is not cut", () => {
    expect(
      cutSides({ top: 2, right: 98, bottom: 98, left: 2 }, reach, clip),
    ).toEqual([]);
  });

  test("an element scrolled partly out is cut itself, not its ring", () => {
    expect(
      cutSides({ top: -10, right: 50, bottom: 20, left: 10 }, reach, clip),
    ).toEqual([]);
  });

  test("an element entirely out of the clip shows nothing", () => {
    expect(
      cutSides({ top: 200, right: 100, bottom: 220, left: 0 }, reach, clip),
    ).toEqual([]);
  });

  test("an axis the clip does not bound cuts nothing", () => {
    expect(
      cutSides({ top: 0, right: 50, bottom: 20, left: 0 }, reach, {
        top: -Infinity,
        right: 100,
        bottom: Infinity,
        left: 0,
      }),
    ).toEqual(["left"]);
  });
});

describe("ringBandPoints", () => {
  test("two points mid-band per side the ring reaches past", () => {
    const pts = ringBandPoints(
      { top: 10, right: 40, bottom: 40, left: 10 },
      { top: 2, right: 0, bottom: 0, left: 0 },
    );
    expect(pts).toEqual([
      { side: "top", x: 20, y: 9 },
      { side: "top", x: 30, y: 9 },
    ]);
  });
});
