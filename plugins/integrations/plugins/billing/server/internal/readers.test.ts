import { describe, expect, test } from "bun:test";
import { live, quota, day } from "../../core";
import { declareExternalService, defineExternalService } from "./service";
import {
  BILLING_LEVEL_REPORT_KIND,
  BILLING_READ_FAILED_REPORT_KIND,
  defineBillingReader,
  dueMeters,
  liveReports,
} from "./readers";

const svc = declareExternalService({
  id: "acme",
  provider: "acme",
  account: "main",
  transport: "none",
  consoleUrl: "https://acme.test/billing",
  billing: {
    meters: {
      balance: live({
        kind: "balance",
        label: "Acme balance",
        everyMinutes: 60,
        cadence: "t",
      }),
      minutes: live({
        kind: "quota",
        label: "Acme minutes",
        everyMinutes: 360,
        cadence: "t",
      }),
    },
  },
});

const ctx = { now: new Date(), signal: new AbortController().signal };

describe("defineBillingReader", () => {
  test("a reading of another kind is a loud error, never stored", async () => {
    const reader = defineBillingReader(svc, "balance", async () => ({
      ok: true,
      reading: {
        kind: "spend",
        amount: { micros: 1, currency: "USD" },
        budget: null,
      },
    }));
    expect(reader.meter).toBe("acme.balance");
    expect(reader.read(ctx)).rejects.toThrow(/balance meter/);
  });

  test("a failure passes through as the meter's state", async () => {
    const reader = defineBillingReader(svc, "minutes", async () => ({
      ok: false,
      reason: "no-credential",
      detail: "connect it",
    }));
    expect(await reader.read(ctx)).toEqual({
      ok: false,
      reason: "no-credential",
      detail: "connect it",
    });
  });
});

describe("dueMeters", () => {
  const now = new Date("2026-12-11T12:07:00Z");
  const decl = (everyMinutes: number) =>
    live({ kind: "balance", label: "x", everyMinutes, cadence: "t" });
  test("never read, or read a cadence ago (with slack for the hourly beat), is due", () => {
    expect(
      dueMeters(
        [
          { id: "a", meter: decl(60), live: null },
          {
            id: "b",
            meter: decl(60),
            live: { latest: { at: "2026-12-11T11:08:00Z" } },
          },
          {
            id: "c",
            meter: decl(360),
            live: { latest: { at: "2026-12-11T11:08:00Z" } },
          },
          {
            id: "d",
            meter: quota({
              label: "q",
              unit: "u",
              limit: 1,
              period: day("UTC"),
              onLimit: "block",
            }),
            live: null,
          },
        ],
        now,
      ),
    ).toEqual(["a", "b"]);
  });
});

describe("liveReports", () => {
  test("a failure files billing-read-failed", () => {
    const [r] = liveReports("acme.balance", "Acme balance", null, {
      ok: false,
      reason: "refused",
      detail: "401",
    });
    expect(r?.kind).toBe(BILLING_READ_FAILED_REPORT_KIND);
  });
  test("a quota near its limit files billing-level; an ok one files nothing", () => {
    const quotaAt = (used: number) => ({
      ok: true as const,
      reading: {
        kind: "quota" as const,
        used,
        limit: 100,
        unit: "min",
        resetsAt: "2027-01-01T00:00:00.000Z",
        forecastAtReset: null,
      },
    });
    expect(liveReports("acme.minutes", "m", null, quotaAt(10))).toEqual([]);
    const [r] = liveReports("acme.minutes", "m", null, quotaAt(85));
    expect(r?.kind).toBe(BILLING_LEVEL_REPORT_KIND);
    expect(r?.data).toMatchObject({
      level: "warn",
      edge: "2027-01-01T00:00:00.000Z",
    });
  });
});

describe("a paid service read back by a live meter", () => {
  test("its client takes no charge and sends through", async () => {
    const sent: Request[] = [];
    const s = defineExternalService(
      {
        id: "acme-api",
        provider: "acme",
        account: "main",
        hosts: ["api.acme.dev", "*.cdn.acme.dev"],
        consoleUrl: "https://acme.dev/billing",
        billing: {
          meters: {
            balance: live({
              kind: "balance",
              label: "b",
              everyMinutes: 60,
              cadence: "t",
            }),
          },
        },
      },
      {
        fetch: async (r) => {
          sent.push(r);
          return new Response("ok");
        },
        catalogue: () => ["acme-api"],
      },
    );
    const res = await s.fetch(new Request("https://img.cdn.acme.dev/x.png"));
    expect(await res.text()).toBe("ok");
    expect(sent).toHaveLength(1);
    expect(() => s.fetch(new Request("https://other.dev/"))).toThrow(
      /does not declare/,
    );
  });

  test("a host is a host name or *.domain, nothing else", () => {
    expect(() =>
      defineExternalService({
        id: "bad",
        provider: "p",
        account: "a",
        hosts: ["https://api.bad.dev"],
        consoleUrl: "https://bad.dev",
        billing: { free: "test" },
      }),
    ).toThrow(/host/);
  });
});
