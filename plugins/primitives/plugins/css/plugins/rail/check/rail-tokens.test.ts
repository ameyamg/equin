import { describe, expect, test } from "bun:test";
import { compareCounts, railTokenCount } from "./rail-tokens";

describe("railTokenCount", () => {
  test("counts classes, variables and the class builder", () => {
    expect(
      railTokenCount(
        `cn("rail-x-lg rail-follow", railClass({ owe: "sm" })); const a = "var(--rail-start, 0px)";`,
      ),
    ).toBe(4);
    expect(
      railTokenCount(`.x { --rail-owed-start: 0px; margin: var(--rail-end); }`),
    ).toBe(2);
  });

  test("the icon rail and other rails are not the spacing rail", () => {
    expect(
      railTokenCount(
        `"rail:sr-only data-rail-cell nav-rail --sidebar-rail-cell --cp-rail-icon rail-cell-fault rail-on-edge SidebarRail rail-xs-ish"`,
      ),
    ).toBe(0);
  });

  test("comments are not counted", () => {
    expect(
      railTokenCount(
        `/* a rail-bleed here */\n// rail-follow there\nconst a = 1; // --rail-start\nconst b = "rail-band";`,
      ),
    ).toBe(1);
  });
});

describe("compareCounts", () => {
  test("totals, and the files that grew", () => {
    const r = compareCounts(
      new Map([
        ["a", 3],
        ["b", 2],
      ]),
      new Map([
        ["a", 1],
        ["b", 3],
        ["c", 2],
      ]),
    );
    expect(r.before).toBe(5);
    expect(r.after).toBe(6);
    expect(r.grew).toEqual([
      { path: "c", before: 0, after: 2 },
      { path: "b", before: 2, after: 3 },
    ]);
  });
});
