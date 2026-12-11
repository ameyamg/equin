import { describe, expect, test } from "bun:test";
import {
  costOfPages,
  costReportQuery,
  costWindowEnd,
  readCostReportPage,
  type CostReportPage,
} from "./cost-report";

/** The docs' sample page (get-cost-report), trimmed to the fields read. */
const SAMPLE = {
  data: [
    {
      starting_at: "2025-08-01T00:00:00Z",
      ending_at: "2025-08-02T00:00:00Z",
      results: [
        {
          amount: "123.78912",
          currency: "USD",
          cost_type: "tokens",
          description: "Claude Opus 5.5 Usage - Input Tokens",
          model: "some-model",
          workspace_id: "wrkspc_01AbCdEfGhJkLmNpQrStUvWx",
        },
      ],
    },
  ],
  has_more: true,
  next_page: "page_MjAyNS0wNS0xNFQwMDowMDowMFo=",
};

function page(p: object): CostReportPage {
  const r = readCostReportPage(200, JSON.stringify(p));
  if (!r.ok) throw new Error(r.detail);
  return r.page;
}

describe("readCostReportPage", () => {
  test("the docs' sample parses", () => {
    const p = page(SAMPLE);
    expect(p.has_more).toBe(true);
    expect(p.data[0]?.results[0]?.amount).toBe("123.78912");
  });

  test("401 and 403 are refused", () => {
    const body = JSON.stringify({
      type: "error",
      error: { type: "authentication_error", message: "invalid x-api-key" },
    });
    expect(readCostReportPage(401, body)).toMatchObject({
      ok: false,
      reason: "refused",
    });
    expect(readCostReportPage(403, body)).toMatchObject({
      ok: false,
      reason: "refused",
    });
  });

  test("another shape, a non-numeric amount or a 400 is unparseable", () => {
    expect(readCostReportPage(200, JSON.stringify({ data: [] }))).toMatchObject(
      { ok: false, reason: "unparseable" },
    );
    const bad = structuredClone(SAMPLE);
    bad.data[0]!.results[0]!.amount = "$1.23";
    expect(readCostReportPage(200, JSON.stringify(bad))).toMatchObject({
      ok: false,
      reason: "unparseable",
    });
    expect(
      readCostReportPage(
        400,
        JSON.stringify({
          error: { type: "invalid_request_error", message: "bad" },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "unparseable" });
  });

  test("429 and 5xx throw: no reading, not a failure of the meter", () => {
    expect(() => readCostReportPage(529, "overloaded")).toThrow(/HTTP 529/);
    expect(() => readCostReportPage(429, "{}")).toThrow(/HTTP 429/);
  });
});

describe("costOfPages", () => {
  test("amounts are cents: the sum over every bucket and page, in micros", () => {
    const first = page(SAMPLE);
    const second = page({
      data: [
        {
          starting_at: "2025-08-02T00:00:00Z",
          ending_at: "2025-08-03T00:00:00Z",
          results: [
            { amount: "100", currency: "USD" },
            { amount: "0.5", currency: "USD" },
          ],
        },
        { starting_at: "x", ending_at: "y", results: [] },
      ],
      has_more: false,
      next_page: null,
    });
    // 123.78912 + 100 + 0.5 cents = $2.2428912
    expect(costOfPages([first, second])).toEqual({
      ok: true,
      reading: {
        kind: "spend",
        amount: { micros: 2_242_891, currency: "USD" },
        budget: null,
      },
    });
  });

  test("no cost at all is a zero spend (the month had none)", () => {
    expect(
      costOfPages([page({ data: [], has_more: false, next_page: null })]),
    ).toMatchObject({ ok: true, reading: { amount: { micros: 0 } } });
  });

  test("a currency other than USD is unparseable, never converted", () => {
    const p = page({
      data: [
        {
          starting_at: "a",
          ending_at: "b",
          results: [{ amount: "1", currency: "EUR" }],
        },
      ],
      has_more: false,
      next_page: null,
    });
    expect(costOfPages([p])).toMatchObject({
      ok: false,
      reason: "unparseable",
    });
  });
});

describe("the window", () => {
  test("ends at the end of today's UTC bucket, never past the month", () => {
    const monthEnd = new Date("2027-01-01T00:00:00Z");
    expect(
      costWindowEnd(new Date("2026-12-11T15:00:00Z"), monthEnd).toISOString(),
    ).toBe("2026-12-12T00:00:00.000Z");
    expect(
      costWindowEnd(new Date("2026-12-31T23:00:00Z"), monthEnd).toISOString(),
    ).toBe("2027-01-01T00:00:00.000Z");
  });

  test("the query asks for daily buckets, a month at most per page", () => {
    const q = costReportQuery(
      new Date("2026-12-01T00:00:00Z"),
      new Date("2026-12-12T00:00:00Z"),
      "page_x",
    );
    expect(q.get("bucket_width")).toBe("1d");
    expect(q.get("limit")).toBe("31");
    expect(q.get("starting_at")).toBe("2026-12-01T00:00:00.000Z");
    expect(q.get("page")).toBe("page_x");
  });
});
