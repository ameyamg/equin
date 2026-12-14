import { describe, expect, test } from "bun:test";
import { mergeStates, type ReachedState } from "./views";

const state = (keys: string[], label: string): ReachedState => ({
  newKinds: keys.map((key) => ({ key, display: key, sample: "" })),
  via: [{ label, display: "button" }],
});

describe("mergeStates", () => {
  test("two clicks reaching mostly the same new kinds are one state", () => {
    const merged = mergeStates([
      state(["list", "row", "head.tag"], "Films"),
      state(["list", "row", "head.artist"], "Alkan"),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.via.map((v) => v.label).sort()).toEqual([
      "Alkan",
      "Films",
    ]);
    expect(merged[0]!.newKinds.map((k) => k.key).sort()).toEqual([
      "head.artist",
      "head.tag",
      "list",
      "row",
    ]);
  });

  test("views sharing no new kinds stay apart", () => {
    const merged = mergeStates([
      state(["inbox.h1", "inbox.row", "inbox.tabs"], "Inbox"),
      state(["explore.h1", "explore.stat", "explore.heat"], "Explore"),
      state(["toast"], "Autoplay"),
    ]);
    expect(merged.map((m) => m.via[0]!.label).sort()).toEqual([
      "Autoplay",
      "Explore",
      "Inbox",
    ]);
  });
});
