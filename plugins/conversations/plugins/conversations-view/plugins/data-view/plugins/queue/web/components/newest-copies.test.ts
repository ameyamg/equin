import { describe, expect, it } from "bun:test";
import { newestCopies } from "./newest-copies";

const at = (s: number) => new Date(Date.UTC(2026, 11, 15, 22, 2, s));
const ids = (rows: { id: string }[]) => rows.map((c) => c.id);

describe("newestCopies", () => {
  it("drops the live copy of a conversation the ended read holds since a later close", () => {
    const active = [
      { id: "a", statusSince: at(0) },
      { id: "b", statusSince: at(1) },
    ];
    const gone = [{ id: "b", statusSince: at(18) }];
    const merged = newestCopies(active, gone);
    expect(ids(merged.active)).toEqual(["a"]);
    expect(merged.gone).toBe(gone);
  });

  it("drops the stale ended copy of a conversation resumed since (a released Done page)", () => {
    const active = [{ id: "b", statusSince: at(30) }];
    const gone = [
      { id: "b", statusSince: at(18) },
      { id: "c", statusSince: at(5) },
    ];
    const merged = newestCopies(active, gone);
    expect(merged.active).toBe(active);
    expect(ids(merged.gone)).toEqual(["c"]);
  });

  it("keeps both arrays when nothing overlaps", () => {
    const active = [{ id: "a", statusSince: at(0) }];
    const gone = [{ id: "z", statusSince: at(1) }];
    const merged = newestCopies(active, gone);
    expect(merged.active).toBe(active);
    expect(merged.gone).toBe(gone);
  });
});
