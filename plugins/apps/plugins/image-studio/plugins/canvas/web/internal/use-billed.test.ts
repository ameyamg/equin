import { describe, expect, test } from "bun:test";
import { billedOf, billedWords } from "./use-billed";

const row = (
  state: "queued" | "running" | "done" | "failed",
  costUsd: number | null,
  estimatedUsd = 0.05,
) => ({ state, costUsd, estimatedUsd });

describe("billedOf", () => {
  test("sums what every settled request billed, failed ones included", () => {
    const b = billedOf([row("done", 0.04), row("failed", 0.01)]);
    expect(b.kind === "known" && b.usd).toBeCloseTo(0.05);
    expect(b.kind === "known" && b.estimated).toBe(false);
  });
  test("pending while one is not settled", () => {
    expect(billedOf([row("done", 0.04), row("running", null)])).toEqual({
      kind: "pending",
    });
    expect(billedOf([])).toEqual({ kind: "pending" });
  });
  test("a request with no billed figure counts its estimate, marked", () => {
    const b = billedOf([row("done", 0.04), row("failed", null, 0.02)]);
    expect(b.kind === "known" && b.usd).toBeCloseTo(0.06);
    expect(b.kind === "known" && b.estimated).toBe(true);
    expect(billedWords(b)).toBe("~$0.060");
  });
  test("a failed read is said, not hidden", () => {
    expect(billedWords({ kind: "error", message: "boom" })).toBe(
      "cost unavailable",
    );
  });
});
