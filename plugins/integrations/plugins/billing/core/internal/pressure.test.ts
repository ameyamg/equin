import { describe, expect, test } from "bun:test";
import { money } from "./money";
import {
  BalanceReadingSchema,
  live,
  manual,
  SpendReadingSchema,
  type BalanceReading,
  type QuotaReading,
} from "./meters";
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

/** A declaration with no floor: the reading alone decides. */
const plain = manual({ kind: "quota", label: "q", why: "test" });

describe("pressure / meterLevel", () => {
  test("a quota warns from 80% and is at its limit at 100%", () => {
    expect(meterLevel(plain, q(79, 100))).toBe("ok");
    expect(meterLevel(plain, q(80, 100))).toBe("warn");
    expect(meterLevel(plain, q(99, 100))).toBe("warn");
    expect(meterLevel(plain, q(100, 100))).toBe("limit");
    expect(meterLevel(plain, q(130, 100))).toBe("limit");
  });

  test("a forecast past the limit does not warn: only what is used does", () => {
    expect(meterLevel(plain, q(10, 100, 150))).toBe("ok");
    expect(meterLevel(plain, q(80, 100, 90))).toBe("warn");
  });

  test("a balance's pressure is its spent share", () => {
    const b = {
      kind: "balance" as const,
      left: money(1, "EUR"),
      total: money(10, "EUR"),
      expiresAt: null,
    };
    expect(pressure(b)).toBeCloseTo(0.9);
    expect(meterLevel(plain, b)).toBe("warn");
  });

  test("a spend with no budget and a plan with no limit have no edge", () => {
    expect(
      pressure({ kind: "spend", amount: money(5, "USD"), budget: null }),
    ).toBeNull();
    const plan = {
      kind: "plan" as const,
      price: money(21.99, "EUR"),
      per: "month" as const,
      renewsAt: null,
      extra: null,
    };
    expect(pressure(plan)).toBeNull();
    expect(meterLevel(plain, plan)).toBe("ok");
    expect(meterLevel(plain, { ...plan, extra: q(100, 100) })).toBe("limit");
  });
});

describe("a live balance's floor", () => {
  const decl = live({
    kind: "balance",
    label: "Acme balance",
    lowBelow: money(5, "USD"),
    everyMinutes: 360,
    cadence: "t",
  });
  const left = (usd: number, total: number | null = null): BalanceReading => ({
    kind: "balance",
    left: money(usd, "USD"),
    total: total === null ? null : money(total, "USD"),
    expiresAt: null,
  });

  test("a balance with no total warns at its floor and is at its limit at nothing left", () => {
    expect(meterLevel(decl, left(20))).toBe("ok");
    expect(meterLevel(decl, left(5.01))).toBe("ok");
    expect(meterLevel(decl, left(5))).toBe("warn");
    expect(meterLevel(decl, left(0.5))).toBe("warn");
    expect(meterLevel(decl, left(0))).toBe("limit");
  });

  test("with a total, the worse of its spent share and its floor", () => {
    // 4 of 100 left: 96% spent is warn already; the floor agrees.
    expect(meterLevel(decl, left(4, 100))).toBe("warn");
    // 6 of 10 left: 40% spent, above the floor.
    expect(meterLevel(decl, left(6, 10))).toBe("ok");
    // 4 of 10 left: 60% spent, but under the floor.
    expect(meterLevel(decl, left(4, 10))).toBe("warn");
  });

  test("a floor in another currency than the balance is a loud error", () => {
    expect(() =>
      meterLevel(decl, { ...left(1), left: money(1, "EUR") }),
    ).toThrow(/floor/);
  });

  test("a floor on a kind that has none does not compile", () => {
    const plan = live({
      kind: "plan",
      label: "x",
      everyMinutes: 60,
      cadence: "t",
      // @ts-expect-error -- only a balance has a floor
      lowBelow: money(1, "USD"),
    });
    expect(plan.kind).toBe("plan");
  });

  test("a live balance declares its floor, a live spend its period", () => {
    expect(() =>
      live({
        kind: "balance",
        label: "x",
        everyMinutes: 60,
        cadence: "t",
      } as never),
    ).toThrow();
    expect(() =>
      live({
        kind: "spend",
        label: "x",
        everyMinutes: 60,
        cadence: "t",
      } as never),
    ).toThrow();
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

describe("readings refuse values that would mislead", () => {
  test("a balance with more left than its total, or two currencies, is refused", () => {
    const base = { kind: "balance", expiresAt: null } as const;
    expect(
      BalanceReadingSchema.safeParse({
        ...base,
        left: money(11, "EUR"),
        total: money(10, "EUR"),
      }).success,
    ).toBe(false);
    expect(
      BalanceReadingSchema.safeParse({
        ...base,
        left: money(1, "USD"),
        total: money(10, "EUR"),
      }).success,
    ).toBe(false);
    expect(
      BalanceReadingSchema.safeParse({
        ...base,
        left: money(1, "EUR"),
        total: money(10, "EUR"),
      }).success,
    ).toBe(true);
  });

  test("negative money is refused", () => {
    expect(
      SpendReadingSchema.safeParse({
        kind: "spend",
        amount: money(-1, "EUR"),
        budget: null,
      }).success,
    ).toBe(false);
  });
});
