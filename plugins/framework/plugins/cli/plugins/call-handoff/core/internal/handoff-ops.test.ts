import { describe, expect, test } from "bun:test";
import { handoffOpOf } from "./handoff-ops";

describe("handoffOpOf", () => {
  test("a command path names its op exactly", () => {
    expect(handoffOpOf(["build"], "exact")).toBe("build");
    expect(handoffOpOf(["deps", "upgrade"], "exact")).toBe("upgrade");
    expect(handoffOpOf(["toolchain", "upgrade"], "exact")).toBe("upgrade");
    expect(handoffOpOf(["deps", "install"], "exact")).toBeNull();
    expect(handoffOpOf(["deps"], "exact")).toBeNull();
    // A command nested under a hand-off path is not that op.
    expect(handoffOpOf(["deps", "upgrade", "x"], "exact")).toBeNull();
  });

  test("a shell call's words may run on past the path", () => {
    expect(handoffOpOf(["deps", "upgrade", "npm", "x"], "prefix")).toBe(
      "upgrade",
    );
    expect(handoffOpOf(["check", "type-check"], "prefix")).toBe("check");
    expect(handoffOpOf(["deps", "list"], "prefix")).toBeNull();
    expect(handoffOpOf([], "prefix")).toBeNull();
  });
});
