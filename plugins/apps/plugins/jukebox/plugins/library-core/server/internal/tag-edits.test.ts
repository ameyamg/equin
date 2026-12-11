import { describe, expect, test } from "bun:test";
import { replaceDeletedTag } from "./tag-edits";

describe("replaceDeletedTag", () => {
  test("the parent takes the deleted tag's place", () => {
    expect(replaceDeletedTag(["a", "b"], "a", "p")).toEqual(["p", "b"]);
  });
  test("a deleted root is dropped", () => {
    expect(replaceDeletedTag(["a", "b"], "a", null)).toEqual(["b"]);
  });
  test("a parent the song already holds is not duplicated", () => {
    expect(replaceDeletedTag(["a", "p"], "a", "p")).toEqual(["p"]);
  });
});
