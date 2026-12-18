import { describe, expect, test } from "bun:test";
import { parseTestRunRecord } from "@plugins/framework/plugins/cli/plugins/test/plugins/record/core";
import { project } from "./records";

const file = (path: string) => ({
  path,
  runner: "bun:test",
  digest: `d-${path}`,
  outcome: "failed",
  cases: 2,
  failedCases: 1,
  durationMs: 10,
  slowCases: [],
});
const record = {
  v: 2,
  opId: "op-1",
  repo: "/r",
  slug: "s",
  origin: "agent",
  scope: "paths",
  head: null,
  treeHash: "t",
  startedAt: "2026-12-18T00:00:00.000Z",
  finishedAt: "2026-12-18T00:00:01.000Z",
  digestVersion: "1",
  runners: [{ runner: "bun:test", exitCode: 1, files: 3, unattributed: false }],
  files: [file("a.test.ts"), file("b.test.ts"), { path: "c.test.ts" }],
  failures: [
    { path: "a.test.ts", caseId: "x", message: "m", detail: "d" },
    { path: "b.test.ts", caseId: "y", message: "m", detail: "d" },
  ],
};

describe("project", () => {
  test("keeps only the asked files' entries, and the record still parses", () => {
    const parsed = parseTestRunRecord(project(record, new Set(["a.test.ts"])));
    expect(parsed.kind).toBe("record");
    if (parsed.kind !== "record") return;
    expect(parsed.record.files.map((f) => f.path)).toEqual(["a.test.ts"]);
    expect(parsed.record.failures.map((f) => f.caseId)).toEqual(["x"]);
  });

  test("a malformed entry of an asked file still makes the record malformed", () => {
    const parsed = parseTestRunRecord(project(record, new Set(["c.test.ts"])));
    expect(parsed.kind).toBe("malformed");
  });

  test("a value that is not a record is handed through to be refused", () => {
    expect(parseTestRunRecord(project(null, new Set())).kind).toBe("malformed");
    expect(parseTestRunRecord(project({ v: 2 }, new Set())).kind).toBe(
      "malformed",
    );
  });
});
