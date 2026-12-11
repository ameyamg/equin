import { describe, expect, test } from "bun:test";
import { readBalanceAnswer } from "./balance";

describe("readBalanceAnswer", () => {
  test("getDetails' balance (the docs' example) is a USD balance with no total", () => {
    const body = {
      data: [
        {
          taskType: "accountManagement",
          taskUUID: "f4dd3dfe-955f-49d5-a785-7e3b633d6e7a",
          operation: "getDetails",
          organizationName: "Acme Corporation",
          balance: 2450.75,
          usage: { today: { credits: 35.8, requests: 1850 } },
        },
      ],
    };
    expect(readBalanceAnswer(200, JSON.stringify(body))).toEqual({
      ok: true,
      reading: {
        kind: "balance",
        left: { micros: 2_450_750_000, currency: "USD" },
        total: null,
        expiresAt: null,
      },
    });
  });

  test("401 and 403 are refused, in Runware's words", () => {
    const body = JSON.stringify({
      errors: [{ code: "invalidApiKey", message: "Invalid API key." }],
    });
    const r401 = readBalanceAnswer(401, body);
    expect(r401).toMatchObject({ ok: false, reason: "refused" });
    expect(!r401.ok && r401.detail).toContain("invalidApiKey");
    expect(readBalanceAnswer(403, body)).toMatchObject({
      ok: false,
      reason: "refused",
    });
  });

  test("an unknown shape, a non-JSON body or a negative balance is unparseable", () => {
    expect(readBalanceAnswer(200, JSON.stringify({ data: [] }))).toMatchObject({
      ok: false,
      reason: "unparseable",
    });
    expect(readBalanceAnswer(200, "<html/>")).toMatchObject({
      ok: false,
      reason: "unparseable",
    });
    expect(
      readBalanceAnswer(
        200,
        JSON.stringify({
          data: [{ taskType: "accountManagement", balance: -1 }],
        }),
      ),
    ).toMatchObject({ ok: false, reason: "unparseable" });
  });

  test("429 and 5xx throw: Runware cannot answer now, which is no reading", () => {
    expect(() => readBalanceAnswer(503, "<html/>")).toThrow(/HTTP 503/);
    expect(() =>
      readBalanceAnswer(
        429,
        JSON.stringify({ errors: [{ code: "x", message: "slow down" }] }),
      ),
    ).toThrow(/HTTP 429/);
  });
});
