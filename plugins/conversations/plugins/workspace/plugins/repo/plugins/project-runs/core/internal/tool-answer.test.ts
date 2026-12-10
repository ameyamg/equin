import { describe, expect, test } from "bun:test";
import { formatRunStillRunning } from "@plugins/infra/plugins/mcp/core";
import {
  formatProjectCommandAnswer,
  readProjectCommandAnswer,
  type ProjectCommandAnswer,
} from "./tool-answer";

const base = {
  kind: "finished",
  command: "check",
  commandLine: "scripts/check.sh (fast)",
  status: "failed",
  exitCode: 1,
  runId: "prun-1796895035-nnzsvc",
  logPath: "/x/project-runs/prun-1796895035-nnzsvc/log",
} as const;

describe("run_project_command answer", () => {
  test.each<ProjectCommandAnswer>([
    { ...base, detail: null, output: "boom" },
    {
      ...base,
      detail: { kind: "message", text: "exit 1" },
      output: "boom\nmore",
    },
    {
      ...base,
      status: "passed",
      exitCode: 0,
      detail: { kind: "result", text: "playthrough ok\n- step" },
      output: null,
    },
    { ...base, status: "crashed", exitCode: null, detail: null, output: null },
    { kind: "refused", message: "no check declared" },
  ])("round-trips %#", (answer) => {
    expect(
      readProjectCommandAnswer(formatProjectCommandAnswer(answer)),
    ).toEqual(answer);
  });

  test("reads an answer written before the formatter", () => {
    const text =
      "`check` (scripts/check.sh) passed (exit 0) — run prun-1796895035-nnzsvc, log /x/log.\n\nIts output (tail):\n(no output)";
    expect(readProjectCommandAnswer(text)).toMatchObject({
      kind: "finished",
      status: "passed",
      exitCode: 0,
      output: "(no output)",
      detail: null,
    });
  });

  test("still running is the run tool's", () => {
    const text = formatRunStillRunning({
      toolName: "run_project_command",
      runId: "prun-1",
      why: { kind: "retired" },
      standing: "`check` started …",
    });
    expect(readProjectCommandAnswer(text).kind).toBe("still-running");
  });
});
