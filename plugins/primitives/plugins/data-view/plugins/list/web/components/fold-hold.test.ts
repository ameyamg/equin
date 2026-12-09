import { describe, expect, test } from "bun:test";
import type { DataViewSection } from "@plugins/primitives/plugins/data-view/web";
import { foldHoldOf, holdFoldPlace, sameFoldHold } from "./fold-hold";

type Section = DataViewSection<unknown>;

const NO_STAND_IN = { standIn: false };

function section(key: string | null, keys: string[]): Section {
  return {
    key,
    label: key ?? "",
    count: { kind: "exact", n: keys.length },
    entries: keys.map((k) => ({ key: k, row: k })),
  } as unknown as Section;
}

const keysOf = (sections: Section[]) =>
  sections.map((s) => [s.key, s.entries.map((e) => e.key), s.count.n]);

describe("holdFoldPlace", () => {
  test("its head leaving within the section: the row stays where it was", () => {
    // Open at index 1 (after a); the head left, so the read places it after b.
    const hold = foldHoldOf([section("today", ["a", "F", "b"])], "F")!;
    const now = [section("today", ["a", "b", "F", "c"])];
    expect(keysOf(holdFoldPlace(now, hold, NO_STAND_IN))).toEqual([
      ["today", ["a", "F", "b", "c"], 4],
    ]);
  });

  test("its head leaving to an older day: the row stays in its day", () => {
    const hold = foldHoldOf(
      [section("today", ["a", "F", "b"]), section("yesterday", ["c"])],
      "F",
    )!;
    const now = [
      section("today", ["a", "b"]),
      section("yesterday", ["c", "F"]),
    ];
    expect(keysOf(holdFoldPlace(now, hold, NO_STAND_IN))).toEqual([
      ["today", ["a", "F", "b"], 3],
      ["yesterday", ["c"], 1],
    ]);
  });

  test("the row above it gone too: anchors on the next one up, else the head", () => {
    const hold = foldHoldOf([section(null, ["a", "b", "F", "c"])], "F")!;
    expect(
      keysOf(
        holdFoldPlace([section(null, ["a", "c", "F"])], hold, NO_STAND_IN),
      ),
    ).toEqual([[null, ["a", "F", "c"], 3]]);
    expect(
      keysOf(holdFoldPlace([section(null, ["c", "F"])], hold, NO_STAND_IN)),
    ).toEqual([[null, ["F", "c"], 2]]);
  });

  test("a section left empty by the row is dropped", () => {
    const hold = foldHoldOf([section("today", ["a", "F"])], "F")!;
    const now = [section("today", ["a"]), section("yesterday", ["F"])];
    expect(keysOf(holdFoldPlace(now, hold, NO_STAND_IN))).toEqual([
      ["today", ["a", "F"], 2],
    ]);
  });

  test("nothing to move returns the sections themselves", () => {
    const sections = [section(null, ["a", "F", "b"])];
    const hold = foldHoldOf(sections, "F")!;
    expect(holdFoldPlace(sections, hold, NO_STAND_IN)).toBe(sections);
    // The group left: nothing drawn to hold.
    const gone = [section(null, ["a", "b"])];
    expect(holdFoldPlace(gone, hold, NO_STAND_IN)).toBe(gone);
    // Its section is not drawn any more: never minted.
    const other = [section("x", ["F"])];
    expect(holdFoldPlace(other, hold, NO_STAND_IN)).toBe(other);
  });

  test("a stand-in draws the held row where the read has none of it", () => {
    const hold = foldHoldOf([section("today", ["a", "F", "b"])], "F")!;
    const now = [section("today", ["a", "b"])];
    expect(keysOf(holdFoldPlace(now, hold, { standIn: true }))).toEqual([
      ["today", ["a", "F", "b"], 3],
    ]);
    // Without one, a row the read lost is not minted.
    expect(holdFoldPlace(now, hold, NO_STAND_IN)).toBe(now);
  });

  test("sameFoldHold compares by value", () => {
    const drawn = [section(null, ["a", "F"])];
    const a = foldHoldOf(drawn, "F");
    expect(sameFoldHold(a, foldHoldOf(drawn, "F"))).toBe(true);
    // Its entry redrawn (a new head, a new count): a new hold.
    expect(sameFoldHold(a, foldHoldOf([section(null, ["a", "F"])], "F"))).toBe(
      false,
    );
    expect(sameFoldHold(a, null)).toBe(false);
    expect(sameFoldHold(null, null)).toBe(true);
  });
});
