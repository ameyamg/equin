import { describe, expect, test } from "bun:test";
import { reproducesSuspect, type CaseSuspicion } from "./suspect";

const failed = (failedCaseIds: string[], cases = 12) => ({
  outcome: "failed" as const,
  failedCaseIds,
  cases,
});
const suspicion: CaseSuspicion = { baseFailing: ["base-too"], cases: 12 };

describe("reproducesSuspect", () => {
  test("a pass never reproduces", () => {
    const pass = { outcome: "passed" as const, failedCaseIds: [], cases: 12 };
    expect(reproducesSuspect(pass, undefined)).toBe(false);
    expect(reproducesSuspect(pass, suspicion)).toBe(false);
  });

  test("a whole-file suspect: any failure reproduces", () => {
    expect(reproducesSuspect(failed(["base-too"]), undefined)).toBe(true);
  });

  test("a case suspect: a run failing only cases the base fails too does not reproduce", () => {
    // The 2026-12-18 rerun: it failed only a case the base fails too.
    expect(reproducesSuspect(failed(["base-too"]), suspicion)).toBe(false);
  });

  test("a case suspect: any case the base was not seen failing reproduces, not only the first run's", () => {
    expect(reproducesSuspect(failed(["base-too", "x1"]), suspicion)).toBe(true);
    expect(reproducesSuspect(failed(["x2"]), suspicion)).toBe(true);
  });

  test("a run that ran fewer cases, or names no failing case, reproduces", () => {
    expect(reproducesSuspect(failed(["base-too"], 3), suspicion)).toBe(true);
    expect(reproducesSuspect(failed([]), suspicion)).toBe(true);
  });
});
