import { describe, expect, test } from "bun:test";
import { ghFailure, NO_GH_DETAIL } from "./gh";
import {
  actionsComputeReading,
  NEEDS_USER_SCOPE_DETAIL,
  PLAN_ALLOWANCES,
  planAllowance,
  spendReading,
  storageReading,
  UsageReportSchema,
  type MonthWindow,
} from "./usage";

const WINDOW: MonthWindow = {
  start: new Date("2026-12-01T00:00:00Z"),
  end: new Date("2027-01-01T00:00:00Z"),
  // 240 hours into the month.
  now: new Date("2026-12-11T00:00:00Z"),
};

/** Items as the REST schema lists them (the docs give no example). */
const REPORT = UsageReportSchema.parse({
  usageItems: [
    {
      date: "2026-12-02T00:00:00Z",
      product: "Actions",
      sku: "actions_linux",
      quantity: 500,
      unitType: "Minutes",
      pricePerUnit: 0.006,
      grossAmount: 3,
      discountAmount: 3,
      netAmount: 0,
      repositoryName: "me/app",
    },
    {
      date: "2026-12-03T00:00:00Z",
      product: "actions",
      sku: "actions_macos",
      quantity: 100,
      unitType: "minutes",
      pricePerUnit: 0.062,
      grossAmount: 6.2,
      discountAmount: 6.2,
      netAmount: 0,
    },
    {
      date: "2026-12-03T00:00:00Z",
      product: "actions",
      sku: "actions_storage",
      quantity: 120,
      unitType: "GigabyteHours",
      pricePerUnit: 0.0003,
      grossAmount: 0.04,
      discountAmount: 0.04,
      netAmount: 0,
    },
    {
      date: "2026-12-03T00:00:00Z",
      product: "packages",
      sku: "packages_storage",
      quantity: 120,
      unitType: "gigabyte-hours",
      pricePerUnit: 0.0003,
      grossAmount: 0.04,
      discountAmount: 0.04,
      netAmount: 0,
    },
    {
      date: "2026-12-03T00:00:00Z",
      product: "actions",
      sku: "actions_cache_storage",
      quantity: 2400,
      unitType: "GigabyteHours",
      pricePerUnit: 0.0001,
      grossAmount: 0.2,
      discountAmount: 0.2,
      netAmount: 0,
    },
    {
      date: "2026-12-04T00:00:00Z",
      product: "copilot",
      sku: "copilot_premium_request",
      quantity: 10,
      unitType: "Requests",
      pricePerUnit: 0.04,
      grossAmount: 0.4,
      discountAmount: 0,
      netAmount: 0.4,
    },
  ],
}).usageItems!;

describe("planAllowance", () => {
  test("Free and Pro, by name", () => {
    expect(planAllowance({ login: "me", plan: { name: "free" } })).toEqual({
      ok: true,
      allowance: PLAN_ALLOWANCES.free,
    });
    expect(planAllowance({ login: "me", plan: { name: "pro" } })).toEqual({
      ok: true,
      allowance: PLAN_ALLOWANCES.pro,
    });
  });

  test("no plan (a token without the user scope) is no-credential, naming the fix", () => {
    expect(planAllowance({ login: "me", plan: null })).toMatchObject({
      ok: false,
      reason: "no-credential",
      detail: expect.stringContaining("gh auth refresh -h github.com -s user"),
    });
  });

  test("another plan is unparseable, naming it", () => {
    expect(
      planAllowance({ login: "me", plan: { name: "business_plus" } }),
    ).toMatchObject({
      ok: false,
      reason: "unparseable",
      detail: expect.stringContaining("business_plus"),
    });
  });
});

describe("actionsComputeReading", () => {
  test("every runner's list price, in cents, against the plan's included amount", () => {
    expect(
      actionsComputeReading(REPORT, PLAN_ALLOWANCES.free, WINDOW, () => 2800),
    ).toEqual({
      ok: true,
      reading: {
        kind: "quota",
        used: 920,
        limit: 1200,
        unit: "¢",
        resetsAt: "2027-01-01T00:00:00.000Z",
        forecastAtReset: 2800,
      },
    });
  });
});

describe("storageReading", () => {
  test("artifacts and packages, averaged over the hours so far, cache left out", () => {
    // 240 GB-hours over 240 hours = 1 GB.
    expect(storageReading(REPORT, PLAN_ALLOWANCES.pro, WINDOW)).toMatchObject({
      ok: true,
      reading: { kind: "quota", used: 1024, limit: 1024, unit: "MB" },
    });
  });

  test("an Actions item in an unknown unit is unparseable, naming it", () => {
    const odd = [{ ...REPORT[0]!, sku: "actions_gpu", unitType: "Cycles" }];
    expect(storageReading(odd, PLAN_ALLOWANCES.free, WINDOW)).toMatchObject({
      ok: false,
      reason: "unparseable",
      detail: expect.stringContaining("actions_gpu (Cycles)"),
    });
  });
});

describe("spendReading", () => {
  test("the net of every item, any product", () => {
    expect(spendReading(REPORT)).toEqual({
      ok: true,
      reading: {
        kind: "spend",
        amount: { micros: 400_000, currency: "USD" },
        budget: null,
      },
    });
  });

  test("an empty month is a zero spend", () => {
    expect(spendReading([])).toMatchObject({
      ok: true,
      reading: { amount: { micros: 0 } },
    });
  });
});

describe("ghFailure", () => {
  test("the missing user scope (GitHub's 404, measured) says how to add it", () => {
    expect(
      ghFailure(
        'gh: Not Found (HTTP 404)\ngh: This API operation needs the "user" scope. To request it, run:  gh auth refresh -h github.com -s user',
      ),
    ).toEqual({
      ok: false,
      reason: "no-credential",
      detail: NEEDS_USER_SCOPE_DETAIL,
    });
  });

  test("signed out says to sign in; anything else is a fault (null)", () => {
    expect(
      ghFailure("To get started with GitHub CLI, please run:  gh auth login"),
    ).toEqual({ ok: false, reason: "no-credential", detail: NO_GH_DETAIL });
    expect(ghFailure("gh: Server Error (HTTP 502)")).toBeNull();
  });
});
