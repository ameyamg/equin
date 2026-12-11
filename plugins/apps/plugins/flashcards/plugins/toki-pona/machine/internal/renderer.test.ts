import { describe, expect, test } from "bun:test";
import { themeableSvg } from "./renderer";

describe("themeableSvg", () => {
  test("drops the <style>, turns inline styles into attributes, spells white #FFF", () => {
    const svg =
      '<svg style="overflow: visible;"><style>path{stroke:#000}</style>' +
      '<path style="fill:#FFFFFF;;stroke-linecap:round;" d="M0 0"/>' +
      '<circle style="stroke: none;" r="2" fill="#fff"/>' +
      '<path fill="#FFF" style="fill:none;stroke-miterlimit:10;" d="M1 1"/></svg>';
    expect(themeableSvg(svg)).toBe(
      '<svg overflow="visible">' +
        '<path d="M0 0" fill="#FFF" stroke-linecap="round"/>' +
        '<circle r="2" fill="#FFF" stroke="none"/>' +
        '<path d="M1 1" fill="none" stroke-miterlimit="10"/></svg>',
    );
  });

  test("an inline style it does not map fails loudly", () => {
    expect(() => themeableSvg('<path style="opacity:0.5"/>')).toThrow(
      /opacity/,
    );
  });
});
