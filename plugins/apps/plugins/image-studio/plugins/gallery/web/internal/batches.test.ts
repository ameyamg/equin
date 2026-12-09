import { describe, expect, test } from "bun:test";
import { batchesOf } from "./batches";

const e = (key: string, batch: string, index: number) => ({
  key,
  row: { batch, index },
});
const batchOf = (row: unknown) => (row as { batch: string }).batch;
const byIndex = (a: unknown, b: unknown) =>
  (a as { index: number }).index - (b as { index: number }).index;

describe("batchesOf", () => {
  test("consecutive rows of one batch go together, in batch order", () => {
    const out = batchesOf(
      [e("a1", "A", 1), e("a0", "A", 0), e("b0", "B", 0)],
      batchOf,
      byIndex,
    );
    expect(out.map((b) => b.entries.map((x) => x.key))).toEqual([
      ["a0", "a1"],
      ["b0"],
    ]);
  });
  test("a batch the sort splits stays two batches, in place, with distinct keys", () => {
    const out = batchesOf(
      [e("a0", "A", 0), e("b0", "B", 0), e("a1", "A", 1)],
      batchOf,
    );
    expect(out.map((b) => b.entries.map((x) => x.key))).toEqual([
      ["a0"],
      ["b0"],
      ["a1"],
    ]);
    expect(new Set(out.map((b) => b.key)).size).toBe(3);
  });
  test("no rows, no batches", () => {
    expect(batchesOf([], batchOf)).toEqual([]);
  });
});
