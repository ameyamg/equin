import { describe, expect, test } from "bun:test";
import { NAMESPACE_RE } from "@plugins/infra/plugins/namespace/core";
import { projectOpSlug } from "./op-slug";

describe("projectOpSlug", () => {
  test("repo-<project>-<target>, a namespace", () => {
    expect(String(projectOpSlug("game", "att-1796859098-ad933n"))).toBe(
      "repo-game-att-1796859098-ad933n",
    );
    expect(String(projectOpSlug("game", "main"))).toBe("repo-game-main");
  });

  test("a long project id is cut and hashed to fit one label, distinct per id", () => {
    const a = projectOpSlug(`${"a".repeat(50)}-one`, "att-1796859098-ad933n");
    const b = projectOpSlug(`${"a".repeat(50)}-two`, "att-1796859098-ad933n");
    expect(a.length).toBeLessThanOrEqual(63);
    expect(NAMESPACE_RE.test(a)).toBe(true);
    expect(a.endsWith("-att-1796859098-ad933n")).toBe(true);
    expect(a).not.toBe(b);
  });
});
