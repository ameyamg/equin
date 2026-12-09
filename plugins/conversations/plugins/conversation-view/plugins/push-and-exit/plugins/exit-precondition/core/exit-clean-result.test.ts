import { describe, expect, test } from "bun:test";
import {
  formatExitCleanResult,
  readExitCleanResult,
} from "./exit-clean-result";

describe("exit_clean result", () => {
  test("an accepted close reads back as closing", () => {
    expect(
      readExitCleanResult(formatExitCleanResult({ outcome: "closing" })),
    ).toEqual({ outcome: "closing" });
  });

  test("a refusal reads back with its refusals, and the agent reads them", () => {
    const text = formatExitCleanResult({
      outcome: "refused",
      refusals: ["Sidequest A still waiting.", "Op b still running."],
    });
    expect(text).toContain("Refused: settle this first");
    expect(text).toContain("Op b still running.");
    expect(readExitCleanResult(text)).toEqual({
      outcome: "refused",
      refusals: ["Sidequest A still waiting.", "Op b still running."],
    });
  });

  test("a close written before the outcome was typed reads as closing", () => {
    expect(
      readExitCleanResult(
        JSON.stringify({ ok: true, deferred: "close on end_turn" }),
      ),
    ).toEqual({ outcome: "closing" });
  });

  test("an untyped refusal is unknown, never closing", () => {
    expect(
      readExitCleanResult(
        "Refused: settle this first, then call exit_clean again.\n\nx",
      ),
    ).toEqual({ outcome: "unknown" });
  });
});
