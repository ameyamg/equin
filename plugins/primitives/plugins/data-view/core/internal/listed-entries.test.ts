import { describe, expect, it } from "bun:test";
import { listedEntries } from "./listed-entries";
import type { DataViewRowEntry, DataViewSection } from "./types";

type Entry = DataViewRowEntry<unknown>;
const entry = (key: string, extra: Partial<Entry> = {}): Entry => ({
  key,
  row: { id: key },
  ...extra,
});
const section = (...entries: Entry[]): DataViewSection<unknown> => ({
  key: null,
  count: { kind: "exact", n: entries.length },
  entries,
});

describe("listedEntries", () => {
  it("lists entries, attached rows and aggregate members", () => {
    const listed = listedEntries([
      section(
        entry("a", { children: [entry("a1")] }),
        entry("g", { members: [{}, {}], memberKeys: ["g", "g2"] }),
      ),
    ]);
    for (const key of ["a", "a1", "g", "g2"])
      expect(listed.has(key)).toBe(true);
    expect(listed.has("x")).toBe(false);
  });

  it("a held entry listed as a member of another entry is not drawn", () => {
    // A group's representative changed (a fork): its old row is now a member
    // of the entry keyed by the new one — not leaving.
    const listed = listedEntries([
      section(
        entry("new", { memberKeys: ["new", "old"], children: [entry("c")] }),
      ),
    ]);
    expect(listed.held(entry("old", { children: [entry("c")] }))).toBeNull();
  });

  it("a held entry draws only the attached rows not listed now", () => {
    const listed = listedEntries([
      section(entry("p2", { children: [entry("c1")] })),
    ]);
    const held = entry("p", {
      children: [entry("c1"), entry("c2", { children: [entry("c1")] })],
    });
    const kept = listed.held(held)!;
    expect(kept.children!.map((c) => c.key)).toEqual(["c2"]);
    expect(kept.children![0]!.children).toEqual([]);
  });

  it("gives the same objects back when nothing in them is listed", () => {
    const listed = listedEntries([section(entry("x"))]);
    const held = entry("p", { children: [entry("c")] });
    expect(listed.held(held)).toBe(held);
    const s = section(held);
    expect(listed.heldSection(s)).toBe(s);
  });
});
