import { describe, expect, test } from "bun:test";
import { extOf } from "./line-store";

describe("extOf", () => {
  test("the last dot of the file name, lowercased", () => {
    expect(extOf("src/a.ts")).toBe(".ts");
    expect(extOf("docs/README.MD")).toBe(".md");
    expect(extOf("a.test.tsx")).toBe(".tsx");
  });

  test("no dot in the file name is (none), whatever the directories hold", () => {
    expect(extOf("README")).toBe("(none)");
    expect(extOf("dir.d/Makefile")).toBe("(none)");
  });

  test("a dotfile counts under its name", () => {
    expect(extOf("x/.gitignore")).toBe(".gitignore");
  });

  test("a rename counts under the name after it", () => {
    expect(extOf("e/{a.ts => a.tsx}")).toBe(".tsx");
    expect(extOf("{research => docs}/n.md")).toBe(".md");
    expect(extOf("old.js => new/Makefile")).toBe("(none)");
    expect(extOf("old => new.py")).toBe(".py");
  });
});
