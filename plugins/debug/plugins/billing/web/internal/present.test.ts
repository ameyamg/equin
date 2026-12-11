import { describe, expect, test } from "bun:test";
import {
  manual,
  money,
  type MeterRow,
  type Reading,
} from "@plugins/integrations/plugins/billing/core";
import { billingItems, summarize, worstStatus } from "./present";

const now = new Date("2026-12-11T12:00:00Z");

function row(id: string, reading: Reading | null): MeterRow {
  const kind = reading?.kind ?? "plan";
  return {
    id,
    label: id,
    service: "custom",
    provider: "p",
    account: "",
    kind,
    source: "manual",
    consoleUrl: null,
    meter: manual({ kind, label: id, why: "test" }),
    counted: null,
    manual:
      reading === null
        ? null
        : { reading, enteredAt: "2026-12-10T00:00:00.000Z" },
  } as MeterRow;
}

describe("summarize", () => {
  test("totals stay per currency, never converted; a yearly plan counts a twelfth", () => {
    const items = billingItems(
      [
        row("a", {
          kind: "plan",
          price: money(21.99, "EUR"),
          per: "month",
          renewsAt: "2027-01-03T00:00:00.000Z",
          extra: null,
        }),
        row("b", {
          kind: "plan",
          price: money(120, "USD"),
          per: "year",
          renewsAt: "2026-12-21T00:00:00.000Z",
          extra: null,
        }),
        row("c", {
          kind: "balance",
          left: money(1, "EUR"),
          total: money(10, "EUR"),
          expiresAt: null,
        }),
      ],
      now,
    );
    const s = summarize(items, now);
    expect(s.subscriptions).toBe("€21.99 · $10");
    expect(s.nextRenewal?.label).toBe("b");
    expect(s.credits).toBe("€1");
    // 90% of the credit is spent: near its edge.
    expect(s.attention.map((i) => i.row.id)).toEqual(["c"]);
    expect(worstStatus(items)).toBe("warn");
  });

  test("a manual meter with no value needs a look; nothing typed adds nothing", () => {
    const items = billingItems([row("x", null)], now);
    const s = summarize(items, now);
    expect(s.subscriptions).toBeNull();
    expect(s.attention.map((i) => i.status)).toEqual(["missing"]);
    expect(worstStatus(items)).toBe("missing");
  });
});
