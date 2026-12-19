import { describe, expect, test } from "bun:test";
import { matchRanges } from "./highlight";

describe("matchRanges", () => {
  test("marks each word once, case-insensitively", () => {
    expect(matchRanges("Chilly Gonzales", "gon CHILL")).toEqual([
      [0, 5],
      [7, 10],
    ]);
  });
  test("merges overlapping words", () => {
    expect(matchRanges("Pochill", "chi hill")).toEqual([[2, 7]]);
  });
  test("nothing for an empty query or no match", () => {
    expect(matchRanges("Pochill", " ")).toEqual([]);
    expect(matchRanges("Pochill", "zz")).toEqual([]);
  });
});
