import { describe, expect, test } from "bun:test";
import { readOrderComparator } from "./read-order";

type Row = { id: string; date: Date | null; rank: number };

const row = (id: string, date: number | null, rank = 0): Row => ({
  id,
  date: date === null ? null : new Date(date),
  rank,
});

describe("readOrderComparator", () => {
  const byDateDesc = readOrderComparator([["date", "desc"]], "id");

  test("orders by each column in its direction, then the id ascending", () => {
    const rows = [row("b", 1), row("a", 2), row("c", 2), row("d", 3)];
    expect([...rows].sort(byDateDesc).map((r) => r.id)).toEqual([
      "d",
      "a",
      "c",
      "b",
    ]);
  });

  test("a NULL sorts last in either direction", () => {
    const asc = readOrderComparator([["date", "asc"]], "id");
    const rows = [row("n", null), row("a", 2), row("b", 1)];
    expect([...rows].sort(byDateDesc).map((r) => r.id)).toEqual([
      "a",
      "b",
      "n",
    ]);
    expect([...rows].sort(asc).map((r) => r.id)).toEqual(["b", "a", "n"]);
  });

  test("a later column breaks a tie of an earlier one", () => {
    const cmp = readOrderComparator(
      [
        ["date", "desc"],
        ["rank", "asc"],
      ],
      "id",
    );
    expect(cmp(row("z", 1, 1), row("a", 1, 2))).toBeLessThan(0);
  });

  test("a row without an order column throws", () => {
    expect(() => byDateDesc({ id: "a" }, row("b", 1))).toThrow(/"date"/);
  });
});
