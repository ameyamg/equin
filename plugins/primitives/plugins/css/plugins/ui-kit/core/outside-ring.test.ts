import { describe, expect, test } from "bun:test";
import {
  outsideRingDirectives,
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

describe("no vouch", () => {
  test("a comment above a ring vouches for nothing", () => {
    const css = `.a { /* outside-ring: the panel floats over the page */ box-shadow: 0 0 0 2px red; }`;
    expect(outsideRingsInCss(css).map((r) => r.text)).toEqual([
      "box-shadow: 0 0 0 2px red",
    ]);
  });

  test("every outside @apply token of a block is its own ring", () => {
    expect(outsideRingsInCss(`.a{ @apply ring-2 outline-2; }`)).toHaveLength(2);
  });
});

describe("outsideRingDirectives", () => {
  const rule = "ui-kit/" + "no-outside-ring";
  test("finds every directive form naming the rule", () => {
    const src = [
      `// eslint-disable-next-line ${rule} -- nothing clips it`,
      `a(); // eslint-disable-line ${rule}`,
      `/* eslint-disable ${rule} */`,
      `/* eslint-enable foo/bar, ${rule} */`,
      `/* eslint-disable`,
      `   ${rule} */`,
      `/* eslint ${rule}: "off" */`,
      `/* eslint foo/bar: 2, ${rule}: ["warn"] */`,
    ].join("\n");
    expect(outsideRingDirectives(src)).toHaveLength(7);
  });

  test("ignores other rules, a longer name and the reason", () => {
    const src = [
      `// eslint-disable-next-line ui-kit/no-button-shadow -- not ${rule}`,
      `// eslint-disable-next-line ${rule}-css`,
      `// the ${rule} lint`,
      `/* eslint foo/bar: "off" -- not ${rule} */`,
    ].join("\n");
    expect(outsideRingDirectives(src)).toEqual([]);
  });

  test("a blanket disable naming no rule silences this one too", () => {
    const off = "eslint-" + "disable";
    const src = [
      `/* ${off} */`,
      `// ${off}-next-line`,
      `a(); // ${off}-line -- a reason, no rule`,
      `/* eslint-enable */`,
    ].join("\n");
    expect(outsideRingDirectives(src)).toHaveLength(3);
  });
});
