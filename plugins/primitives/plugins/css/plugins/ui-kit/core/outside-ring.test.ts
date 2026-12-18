import { describe, expect, test } from "bun:test";
import {
  judgeCssRings,
  outsideRingClass,
  outsideRingsInCss,
  ringLayerOf,
} from "./outside-ring";

describe("ringLayerOf", () => {
  test("finds a zero-blur spread layer", () => {
    expect(
      ringLayerOf(
        "0 0 0 1px color-mix(in oklab, #e0ad80 45%, transparent), 0 30px 70px -26px rgba(0, 0, 0, 0.9)",
      ),
    ).toBe("0 0 0 1px color-mix(in oklab, #e0ad80 45%, transparent)");
    expect(ringLayerOf("0 0 0 0.5px rgba(0,0,0,0.12)")).toBeDefined();
  });

  test("passes drops, hard offsets, inset lines and unresolved values", () => {
    expect(
      ringLayerOf("0 24px 60px -28px rgba(0, 0, 0, 0.85)"),
    ).toBeUndefined();
    expect(ringLayerOf("4px 4px 0px 0px oklch(0 0 0 / 1)")).toBeUndefined();
    expect(
      ringLayerOf("inset 0 0 0 1px rgb(255 255 255 / 0.04)"),
    ).toBeUndefined();
    expect(ringLayerOf("0 1px 3px 0px oklch(0 0 0 / 0.10)")).toBeUndefined();
    expect(ringLayerOf("var(--shadow-sm)")).toBeUndefined();
    expect(ringLayerOf("0 0 #0000")).toBeUndefined();
  });
});

describe("outsideRingClass", () => {
  test("judges one element's classes together", () => {
    expect(outsideRingClass(["ring-2", "ring-primary"])).toBe("ring-2");
    expect(outsideRingClass(["ring-2", "ring-inset"])).toBeUndefined();
    expect(outsideRingClass(["outline-2"])).toBe("outline-2");
    expect(
      outsideRingClass(["outline-2", "-outline-offset-2"]),
    ).toBeUndefined();
    expect(outsideRingClass(["state-ring", "outline-primary"])).toBeUndefined();
  });

  test("reads an arbitrary shadow's value", () => {
    expect(outsideRingClass(["hover:shadow-[0_0_0_2px_var(--ring)]"])).toBe(
      "hover:shadow-[0_0_0_2px_var(--ring)]",
    );
    expect(
      outsideRingClass(["shadow-[inset_0_0_0_2px_var(--ring)]"]),
    ).toBeUndefined();
    expect(
      outsideRingClass(["shadow-[0_8px_24px_rgba(0,0,0,0.2)]"]),
    ).toBeUndefined();
  });
});

describe("outsideRingsInCss", () => {
  const lines = (css: string) =>
    outsideRingsInCss(css).map((r) => css.slice(0, r.index).split("\n").length);

  test("finds ring shadows and outward outlines, one per block", () => {
    const css = [
      ".a { box-shadow: 0 0 0 2px red; }", // 1
      ".b:focus-visible {", // 2
      "  outline: 2px solid var(--ring);", // 3
      "}",
      ".c { outline: 2px solid red; outline-offset: 2px; }", // 5
      ".d { outline-offset: 3px; }", // 6
      ".e { @apply ring-2 ring-primary; }", // 7
    ].join("\n");
    expect(lines(css)).toEqual([1, 3, 5, 6, 7]);
  });

  test("passes inside rings, removed outlines, comments and nested drops", () => {
    const css = [
      "/* .x { box-shadow: 0 0 0 2px red } */",
      ".a { box-shadow: inset 0 0 0 2px red; }",
      ".b { outline: 2px solid var(--ring); outline-offset: -2px; }",
      ".c { outline: none; outline-offset: 0; }",
      ".d { outline: 0; }",
      ".e { outline-offset: var(--gap); outline: 2px solid; }",
      "@media (hover: hover) { .f { box-shadow: 0 4px 8px black; } }",
      ".g { @apply ring-2 ring-inset; }",
      ".h { --peek-ring: 0 0 0 2px red; }",
    ].join("\n");
    expect(lines(css)).toEqual([]);
  });

  test("reads a bare declaration list (CSS in a string)", () => {
    expect(lines("box-shadow: 0 0 0 1px red")).toEqual([1]);
    expect(
      lines("color: red; outline: 1px solid; outline-offset: -1px"),
    ).toEqual([]);
  });
});

describe("judgeCssRings", () => {
  test("a marker vouches for the one declaration right after it", () => {
    const css = `
.badge {
  /* outside-ring: the panel floats over the page, where nothing clips it */
  box-shadow: 0 0 0 2px var(--popover);
}
.other { box-shadow: 0 0 0 3px red; }
`;
    const v = judgeCssRings(css);
    expect(v.unvouched.map((r) => r.text)).toEqual([
      "box-shadow: 0 0 0 3px red",
    ]);
    expect(v.stale).toEqual([]);
    expect(v.noReason).toEqual([]);
  });

  test("a marker not directly before a ring is stale, and does not vouch", () => {
    const css = `.a { /* outside-ring: why */ color: red; box-shadow: 0 0 0 2px red; }`;
    const v = judgeCssRings(css);
    expect(v.unvouched).toHaveLength(1);
    expect(v.stale).toEqual([css.indexOf("/*")]);
  });

  test("a marker drawn over a ring moved inside is stale", () => {
    const v = judgeCssRings(
      `.a { /* outside-ring: why */ box-shadow: inset 0 0 0 2px red; }`,
    );
    expect(v.stale).toHaveLength(1);
  });

  test("a marker must say why", () => {
    const v = judgeCssRings(
      `.a { /* outside-ring:  */ box-shadow: 0 0 0 2px red; }`,
    );
    expect(v.unvouched).toEqual([]);
    expect(v.noReason).toHaveLength(1);
  });

  test("an ordinary comment vouches for nothing", () => {
    const v = judgeCssRings(
      `.a { /* the badge's ring */ box-shadow: 0 0 0 2px red; }`,
    );
    expect(v.unvouched).toHaveLength(1);
  });

  test("a marker vouches for one ring, not a second ring in its block", () => {
    const v = judgeCssRings(
      `.a{/* outside-ring: ok */box-shadow:0 0 0 2px red; outline:2px solid red; outline-offset:2px}`,
    );
    expect(v.unvouched.map((r) => r.text)).toEqual([
      "outline: 2px solid red; outline-offset: 2px",
    ]);
  });

  test("an outline ring's marker may sit above its offset", () => {
    const v = judgeCssRings(
      `.a{/* outside-ring: ok */outline-offset:2px; outline:2px solid red}`,
    );
    expect(v.unvouched).toEqual([]);
    expect(v.stale).toEqual([]);
  });

  test("every outside @apply token of a block is its own ring", () => {
    const v = judgeCssRings(`.a{ @apply ring-2 outline-2; }`);
    expect(v.unvouched).toHaveLength(2);
  });
});
