import { describe, expect, test } from "bun:test";
import type { NamedTagNode } from "@plugins/tag-tree/plugins/engine/core";
import { namesAll, rankSongs, searchWhere, searchWords } from "./search-terms";

describe("searchWords", () => {
  test("lowercases and splits on spaces", () => {
    expect(searchWords("  Chill  Gonzales ")).toEqual(["chill", "gonzales"]);
    expect(searchWords("   ")).toEqual([]);
  });
});

describe("namesAll", () => {
  test("needs every word", () => {
    expect(namesAll("Chilly Gonzales", ["chill", "gon"])).toBe(true);
    expect(namesAll("Chilly Gonzales", ["chill", "zz"])).toBe(false);
  });
});

function tag(id: string, name: string, parentId: string | null): NamedTagNode {
  return { id, name, parentId, color: null, childColors: null, rank: id };
}

describe("searchWhere", () => {
  test("nothing for no word", () => {
    expect(searchWhere([], [])).toBeNull();
  });
  test("each word in the title, the artist or a tag it names", () => {
    const tags = [
      tag("t1", "Chill", null),
      tag("t2", "Rap", null),
      tag("t3", "Lofi", "t1"),
    ];
    expect(searchWhere(["chill", "x"], tags)).toEqual({
      and: [
        {
          or: [
            { column: "title", op: "contains", operand: "chill" },
            { column: "artist", op: "contains", operand: "chill" },
            { column: "tags", op: "hasAny", operand: ["t1", "t3"] },
          ],
        },
        {
          or: [
            { column: "title", op: "contains", operand: "x" },
            { column: "artist", op: "contains", operand: "x" },
          ],
        },
      ],
    });
  });
});

describe("rankSongs", () => {
  test("title start, word start, in title, artist, then as read", () => {
    const songs = [
      { title: "Tag only", artist: null },
      { title: "By artist", artist: "Chilly" },
      { title: "Pochill", artist: null },
      { title: "Very chill", artist: null },
      { title: "Chillance", artist: null },
    ];
    expect(rankSongs(songs, ["chill"]).map((s) => s.title)).toEqual([
      "Chillance",
      "Very chill",
      "Pochill",
      "By artist",
      "Tag only",
    ]);
  });
});
