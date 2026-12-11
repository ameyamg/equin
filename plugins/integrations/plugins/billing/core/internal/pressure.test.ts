import { describe, expect, test } from "bun:test";
import { money } from "./money";
import type { QuotaReading } from "./meters";
import { meterLevel, pressure, quotaCrossings } from "./pressure";

const q = (
  used: number,
  limit: number,
  forecastAtReset: number | null = null,
): QuotaReading => ({
  kind: "quota",
  used,
  limit,
  unit: "emails",
  resetsAt: null,
  forecastAtReset,
});

describe("pressure / meterLevel", () => {
  test("a quota warns from 80% and is at its limit at 100%", () => {
    expect(meterLevel(q(79, 100))).toBe("ok");
    expect(meterLevel(q(80, 100))).toBe("warn");
    expect(meterLevel(q(99, 100))).toBe("warn");
    expect(meterLevel(q(100, 100))).toBe("limit");
    expect(meterLevel(q(130, 100))).toBe("limit");
  });

  test("a forecast past the limit warns before the 80% line", () => {
    expect(meterLevel(q(10, 100, 150))).toBe("warn");
    expect(meterLevel(q(10, 100, 90))).toBe("ok");
  });

  test("a balance's pressure is its spent share", () => {
    const b = {
      kind: "balance" as const,
      left: money(1, "EUR"),
      total: money(10, "EUR"),
      expiresAt: null,
    };
    expect(pressure(b)).toBeCloseTo(0.9);
    expect(meterLevel(b)).toBe("warn");
  });

  test("a spend with no budget and a plan with no limit have no edge", () => {
    expect(
      pressure({ kind: "spend", amount: money(5, "USD"), budget: null }),
    ).toBeNull();
    const plan = {
      kind: "plan" as const,
      price: money(21.99, "EUR"),
      renewsAt: null,
      extra: null,
    };
    expect(pressure(plan)).toBeNull();
    expect(meterLevel(plan)).toBe("ok");
    expect(meterLevel({ ...plan, extra: q(100, 100) })).toBe("limit");
  });
});

describe("quotaCrossings", () => {
  test("an increment crosses a line when before < line ≤ after", () => {
    expect(quotaCrossings(100, 78, 79)).toEqual([]);
    expect(quotaCrossings(100, 79, 80)).toEqual(["warn"]);
    expect(quotaCrossings(100, 80, 81)).toEqual([]);
    expect(quotaCrossings(100, 99, 100)).toEqual(["limit"]);
    expect(quotaCrossings(100, 100, 101)).toEqual(["overage"]);
  });

  test("one large increment crosses every line it jumps", () => {
    expect(quotaCrossings(100, 0, 150)).toEqual(["warn", "limit", "overage"]);
  });

  test("the warn line rounds up: 80% of 3,000 is 2,400", () => {
    expect(quotaCrossings(3000, 2399, 2400)).toEqual(["warn"]);
    expect(quotaCrossings(5, 3, 4)).toEqual(["warn"]);
  });
});
