import { describe, expect, test } from "bun:test";
import { padderCount, paddersWithoutReset } from "./padders";

const START = "--part-out-fill-start: 0px; --part-out-edge-start: 0px;";
const END = "--part-out-fill-end: 0px; --part-out-edge-end: 0px;";
const RESET = `${START} ${END}`;

describe("paddersWithoutReset", () => {
  test("an inline padder that resets passes", () => {
    const css = `@utility px-md { padding-left: 1rem; padding-right: 1rem; ${RESET} }`;
    expect(paddersWithoutReset(css)).toEqual([]);
    expect(padderCount(css)).toBe(1);
  });

  test("an inline padder without the reset is named", () => {
    expect(
      paddersWithoutReset(
        `@utility p-card { padding: var(--pad-card); }\n@utility pl-x { padding-inline-start: 2px; }`,
      ),
    ).toEqual(["p-card", "pl-x"]);
  });

  test("half a reset is not a reset", () => {
    expect(
      paddersWithoutReset(
        `@utility px-md { padding-inline: 1rem; --part-out-fill-start: 0px; --part-out-fill-end: 0px; }`,
      ),
    ).toEqual(["px-md"]);
  });

  test("a one-sided padder answers for its own side only", () => {
    expect(
      paddersWithoutReset(
        `@utility pl-md { padding-left: 1rem; ${START} }\n@utility pr-md { padding-inline-end: 1rem; ${END} }`,
      ),
    ).toEqual([]);
    // The other side's reset does not answer for the side padded.
    expect(
      paddersWithoutReset(`@utility pl-md { padding-left: 1rem; ${END} }`),
    ).toEqual(["pl-md"]);
    // A both-sided padder with one side's reset.
    expect(
      paddersWithoutReset(`@utility px-md { padding-inline: 1rem; ${START} }`),
    ).toEqual(["px-md"]);
  });

  test("a shorthand pads the sides its values say", () => {
    // top right bottom left: the end is 0, the start pads.
    expect(
      paddersWithoutReset(
        `@utility odd { padding: 1px 0 2px calc(1px + 2px); ${START} }`,
      ),
    ).toEqual([]);
    expect(
      paddersWithoutReset(
        `@utility odd { padding: 1px 0 2px calc(1px + 2px); ${END} }`,
      ),
    ).toEqual(["odd"]);
    expect(
      paddersWithoutReset(`@utility odd { padding-inline: 0 1rem; ${END} }`),
    ).toEqual([]);
  });

  test("a rail region class publishes its rail instead of resetting", () => {
    const region = `--rail-start: 1rem; --rail-end: 1rem; padding-inline: var(--rail-start) var(--rail-end);`;
    expect(
      paddersWithoutReset(
        `@utility rail-lg { ${region} --part-out-fill-start: 0px; --part-out-fill-end: 0px; --part-out-edge-start: var(--rail-start); --part-out-edge-end: var(--rail-end); }`,
      ),
    ).toEqual([]);
    // Any other number is not a publication.
    expect(
      paddersWithoutReset(
        `@utility rail-lg { ${region} --part-out-fill-start: 0px; --part-out-fill-end: 0px; --part-out-edge-start: 1rem; --part-out-edge-end: var(--rail-end); }`,
      ),
    ).toEqual(["rail-lg"]);
    // Nor is the other side's rail.
    expect(
      paddersWithoutReset(
        `@utility rail-lg { ${region} --part-out-fill-start: 0px; --part-out-fill-end: 0px; --part-out-edge-start: var(--rail-end); --part-out-edge-end: var(--rail-end); }`,
      ),
    ).toEqual(["rail-lg"]);
  });

  test("block-only padding and a comment about padding are not padders", () => {
    const css = `@utility py-md { padding-block: 1rem; padding-top: 1px; }\n@utility note { /* the padding: here is prose */ color: red; }`;
    expect(paddersWithoutReset(css)).toEqual([]);
    expect(padderCount(css)).toBe(0);
  });

  test("a padder that pads zero need not reset", () => {
    const css = `@utility px-none { padding-left: 0; padding-right: 0; }\n@utility p-none { padding: 0; }`;
    expect(paddersWithoutReset(css)).toEqual([]);
    expect(padderCount(css)).toBe(0);
  });

  test("the reset must sit in the block that pads", () => {
    expect(
      paddersWithoutReset(
        `@utility odd {\n  padding-inline: 1rem;\n  &:hover { ${RESET} }\n}`,
      ),
    ).toEqual(["odd"]);
    expect(
      paddersWithoutReset(
        `@utility fine {\n  color: red;\n  &[data-x] { padding-inline-start: 1rem; ${START} }\n}`,
      ),
    ).toEqual([]);
  });

  test("a padding in a nested rule belongs to its utility", () => {
    expect(
      paddersWithoutReset(
        `@utility cp-group {\n  &[data-inline] {\n    padding-inline-start: 1rem;\n  }\n}\n@utility after { color: red; }`,
      ),
    ).toEqual(["cp-group"]);
  });
});
