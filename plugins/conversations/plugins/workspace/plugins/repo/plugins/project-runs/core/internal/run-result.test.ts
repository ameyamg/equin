import { describe, expect, test } from "bun:test";
import { describeProjectRunResult, parseProjectRunResult } from "./run-result";

describe("parseProjectRunResult", () => {
  test("a summary alone is a result; steps, tests and artifacts are optional", () => {
    expect(parseProjectRunResult(JSON.stringify({ summary: "ok" }))).toEqual({
      kind: "ok",
      result: { summary: "ok" },
    });
    const full = {
      summary: "2 of 3 steps passed",
      steps: [
        { name: "import", ok: true },
        { name: "tests", ok: false, detail: "test_jump failed" },
      ],
      tests: { passed: 41, failed: 1, skipped: 2 },
      artifacts: [{ path: "build/web/index.html", label: "Web build" }],
    };
    expect(parseProjectRunResult(JSON.stringify(full))).toEqual({
      kind: "ok",
      result: full,
    });
  });

  test("anything else is refused with the reason", () => {
    expect(parseProjectRunResult("not json").kind).toBe("invalid");
    expect(parseProjectRunResult(JSON.stringify({})).kind).toBe("invalid");
    expect(
      parseProjectRunResult(JSON.stringify({ summary: "x", verdict: "pass" }))
        .kind,
    ).toBe("invalid");
  });
});

describe("describeProjectRunResult", () => {
  test("the summary, the test counts, then each failed step", () => {
    const text = describeProjectRunResult({
      summary: "tests failed",
      steps: [
        { name: "import", ok: true },
        { name: "tests", ok: false, detail: "test_jump failed" },
      ],
      tests: { passed: 41, failed: 1 },
    });
    expect(text).toContain("tests failed");
    expect(text).toContain("41 passed, 1 failed");
    expect(text).toContain("tests");
    expect(text).toContain("test_jump failed");
    expect(text).not.toContain("import");
  });
});
