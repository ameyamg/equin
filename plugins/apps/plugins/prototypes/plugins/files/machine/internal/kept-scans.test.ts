import { describe, expect, test } from "bun:test";
import { topLevelNames } from "./kept-scans";

// The journal's paths as the folders a restart re-lists.

const root = "/data/tree";

describe("topLevelNames", () => {
  test("names each top-level entry a path falls under, once", () => {
    expect(
      topLevelNames(root, [
        `${root}/proto-a/index.html`,
        `${root}/proto-a/.tmp`,
        `${root}/.proto-b.staging/index.html`,
        `${root}/proto-b`,
        `${root}/..bak`,
      ]),
    ).toEqual({
      kind: "changed",
      names: new Set(["proto-a", ".proto-b.staging", "proto-b", "..bak"]),
    });
  });

  test("the root itself named is a change the names cannot say", () => {
    expect(topLevelNames(root, [root]).kind).toBe("unknown");
  });

  test("a path outside the root is a broken journal, thrown", () => {
    expect(() => topLevelNames(root, ["/data/elsewhere/f"])).toThrow(
      /outside it/,
    );
  });
});
