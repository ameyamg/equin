import { ownFailure } from "./causes";
import { describe, expect, test } from "bun:test";
import { effectiveStatus } from "./acknowledgements";
import { mergeDot, standsOut, verdictOf } from "./merge";
import type { HealthStatus } from "./types";

const ackable: HealthStatus = {
  state: "attention",
  causedBy: ownFailure,
  summary: "Near its limit: Place Photos",
  acknowledge: "photos:warn@2027-01",
};

describe("effectiveStatus", () => {
  test("an acknowledged key turns the attention into a listed, uncounted info", () => {
    const s = effectiveStatus(ackable, "photos:warn@2027-01");
    expect(s).toEqual({
      state: "info",
      summary: "Near its limit: Place Photos · acknowledged",
      acknowledged: "photos:warn@2027-01",
    });
    expect(mergeDot([s], []).count).toBe(0);
    // The dot goes back to green; the row stays listed.
    expect(mergeDot([s], []).state).toBe("ok");
    expect(verdictOf([s], [])).toBe("All systems normal");
    expect(standsOut(s)).toBe(true);
  });

  test("a changed key raises it again", () => {
    expect(effectiveStatus(ackable, "photos:warn@2026-12")).toBe(ackable);
    expect(effectiveStatus(ackable, undefined)).toBe(ackable);
  });

  test("not known yet while the acknowledgements load", () => {
    expect(effectiveStatus(ackable, "loading")).toEqual({ state: "unknown" });
  });

  test("an attention without a key, and every other state, pass through", () => {
    const plain: HealthStatus = {
      state: "attention",
      causedBy: ownFailure,
      summary: "broken",
    };
    expect(effectiveStatus(plain, "loading")).toBe(plain);
    const crit: HealthStatus = {
      state: "critical",
      causedBy: ownFailure,
      summary: "down",
    };
    expect(effectiveStatus(crit, "x")).toBe(crit);
  });
});
