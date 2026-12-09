import { describe, expect, test } from "bun:test";
import { appSelectorOf, normalizeBoxShadow } from "./part-metrics";
import { familyKey } from "./values";

const REAL =
  "rgba(0, 0, 0, 0.42) 0px 16px 44px 0px, rgba(255, 255, 255, 0.12) 0px 1px 0px 0px inset";
const PLACEHOLDER = "rgba(0, 0, 0, 0) 0px 0px 0px 0px";

describe("normalizeBoxShadow", () => {
  test("drops transparent placeholder layers", () => {
    const app = `${[PLACEHOLDER, PLACEHOLDER, PLACEHOLDER, PLACEHOLDER].join(", ")}, ${REAL}`;
    expect(normalizeBoxShadow(app)).toBe(normalizeBoxShadow(REAL));
    expect(normalizeBoxShadow(REAL)).toBe(REAL);
  });
  test("nothing visible reads none", () => {
    expect(normalizeBoxShadow(`${PLACEHOLDER}, ${PLACEHOLDER}`)).toBe("none");
    expect(normalizeBoxShadow("none")).toBe("none");
  });
  test("modern colour functions with a slash alpha", () => {
    expect(normalizeBoxShadow("oklab(0 0 0 / 0) 0px 0px 0px 0px")).toBe("none");
    expect(normalizeBoxShadow("oklab(0 0 0 / 0.3) 0px 2px 4px 0px")).toBe(
      "oklab(0 0 0 / 0.3) 0px 2px 4px 0px",
    );
  });
});

describe("familyKey", () => {
  test("a variable font's file name is the same family", () => {
    expect(familyKey("Inter Variable")).toBe(familyKey("Inter"));
    expect(familyKey("Inter VF")).toBe(familyKey("inter"));
  });
  test("different families stay apart", () => {
    expect(familyKey("Inter")).not.toBe(familyKey("Geist"));
    expect(familyKey("Variable Sans")).toBe("variable sans");
  });
});

describe("appSelectorOf", () => {
  test("a part, a slot, or a selector names the app side", () => {
    expect(appSelectorOf({ part: "dv.search", mock: ".s" })).toBe(
      '[data-part~="dv.search"]',
    );
    expect(appSelectorOf({ slot: "slider", mock: ".z input" })).toBe(
      '[data-slot="slider"]',
    );
    expect(
      appSelectorOf({ label: "composer", mock: ".c", app: ".studio-composer" }),
    ).toBe(".studio-composer");
  });
  test("an app selector beside a slot replaces its default", () => {
    expect(
      appSelectorOf({
        slot: "segmented-control-item",
        mock: ".on",
        app: '[data-slot="segmented-control-item"][aria-checked="true"]',
      }),
    ).toBe('[data-slot="segmented-control-item"][aria-checked="true"]');
  });
});
