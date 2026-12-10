import { describe, expect, test } from "bun:test";
import { formatRunStillRunning, readRunStillRunning } from "./run-answer";

describe("run tool still-running answer", () => {
  test("round-trips both reasons", () => {
    for (const why of [
      { kind: "retired" } as const,
      { kind: "bound", waitedMinutes: 9 } as const,
    ]) {
      const a = {
        toolName: "land",
        runId: "land-1796894366-abcdef",
        why,
        standing: "Land land-1796894366-abcdef is still going.\nline two",
      };
      expect(readRunStillRunning(formatRunStillRunning(a))).toEqual({
        kind: "still-running",
        ...a,
      });
    }
  });

  test("another answer is not still running", () => {
    expect(readRunStillRunning("Landed: game's main is now abc")).toBeNull();
  });
});
