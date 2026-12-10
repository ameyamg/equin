import { describe, expect, test } from "bun:test";
import { standingFailures } from "./failing";
import type { ProjectRun } from "./records";
import {
  projectRunFailedFingerprint,
  projectRunFailedMessage,
  renderProjectRunFailedTask,
} from "./report";
import { projectRunIdKind } from "./id-kind";

const at = new Date("2026-12-10T10:00:00Z");

function run(over: Partial<ProjectRun>): ProjectRun {
  return {
    id: projectRunIdKind.parse("prun-1796000000-aaaaaa"),
    projectId: "game",
    command: "check",
    commandLine: "scripts/check.sh",
    target: "main",
    purpose: "manual",
    attemptId: null,
    conversationId: null,
    checkout: "/repos/game",
    headSha: "0123456789abcdef",
    landedSha: null,
    status: "failed",
    exitCode: 1,
    opSlug: "repo-game-main",
    opId: null,
    logPath: "/data/prun/log",
    result: null,
    message: "Failed (exit 1)",
    startedAt: at,
    finishedAt: at,
    ...over,
  };
}

describe("standingFailures", () => {
  const registered = new Set(["game"]);

  test("a failing, timed-out or crashed latest main run stands", () => {
    for (const status of ["failed", "timed-out", "crashed"] as const)
      expect(standingFailures([run({ status })], registered)).toHaveLength(1);
  });

  test("a passing run, an attempt's run, an unfinished run and an unregistered project do not", () => {
    expect(standingFailures([run({ status: "passed" })], registered)).toEqual(
      [],
    );
    expect(standingFailures([run({ target: "attempt" })], registered)).toEqual(
      [],
    );
    expect(
      standingFailures(
        [run({ status: "running", finishedAt: null })],
        registered,
      ),
    ).toEqual([]);
    expect(standingFailures([run({})], new Set(["other"]))).toEqual([]);
  });

  test("the result's summary names the failure; one report per project and command", () => {
    const [failure] = standingFailures(
      [
        run({
          result: {
            summary: "gdUnit4: 3 tests failed",
            tests: { passed: 10, failed: 3 },
          },
        }),
      ],
      registered,
    );
    expect(failure).toBeDefined();
    expect(projectRunFailedMessage(failure!)).toBe(
      "game · check fails on main: gdUnit4: 3 tests failed",
    );
    expect(projectRunFailedFingerprint(failure!)).toBe(
      "project-run-failed:game:check",
    );
    const task = renderProjectRunFailedTask(
      { count: 1, firstSeenAt: at, lastSeenAt: at },
      failure!,
    );
    expect(task.description).toContain("Tests: 10 passed, 3 failed.");
    expect(task.description).toContain("/data/prun/log");
  });
});
