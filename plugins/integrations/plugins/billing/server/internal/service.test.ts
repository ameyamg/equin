/**
 * The metered client against a real Postgres (db-test-fixture, the REAL
 * migration chain): counting before the request, the blocking refusal (typed,
 * nothing sent, nothing counted), allow-overage, and the crossing reports —
 * each line filed once per period, at the increment that crossed it.
 *
 * Run: `./equin test plugins/integrations/plugins/billing`
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { sql } from "drizzle-orm";
import type { ServerReport } from "@plugins/framework/plugins/server-core/core";
import { type TestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";
import { createMigratedTestDb } from "@plugins/database/plugins/db-test-fixture/plugins/migrated/server/testing";
import { day, month, quota } from "../../core";
import { CallNotSentError, defineExternalService } from "./service";

let t: TestDb;
let sent: Request[];
let reports: ServerReport[];
let now: Date;

beforeAll(async () => {
  t = await createMigratedTestDb({ prefix: "billing_service" });
});

afterAll(async () => {
  await t.drop();
});

beforeEach(async () => {
  await t.db.execute(sql.raw("DELETE FROM billing_counts"));
  sent = [];
  reports = [];
  now = new Date("2026-12-11T12:00:00Z");
});

const deps = () => ({
  db: t.db,
  fetch: async (request: Request) => {
    sent.push(request);
    return new Response("{}", { status: 200 });
  },
  now: () => now,
  report: (r: ServerReport) => {
    reports.push(r);
  },
  catalogue: () => ["mail", "maps", "free-api", "own-sites"],
});

const mail = () =>
  defineExternalService(
    {
      id: "mail",
      provider: "acme",
      account: "team",
      hosts: ["api.acme.test"],
      consoleUrl: "https://acme.test/billing",
      billing: {
        meters: {
          month: quota({
            label: "Test quota",
            unit: "emails",
            limit: 100,
            period: month("UTC"),
            onLimit: "block",
          }),
          day: quota({
            label: "Test quota",
            unit: "emails",
            limit: 5,
            period: day("UTC"),
            onLimit: "block",
          }),
        },
      },
    },
    deps(),
  );

const req = () => new Request("https://api.acme.test/send", { method: "POST" });
const both = [
  { meter: "month", units: 1 },
  { meter: "day", units: 1 },
] as const;

async function counts(): Promise<Record<string, number>> {
  const rows = await t.db.execute<{ count_key: string; units: number }>(
    sql.raw("SELECT count_key, units FROM billing_counts"),
  );
  return Object.fromEntries(
    rows.rows.map((r) => [r.count_key, Number(r.units)]),
  );
}

describe("service.fetch", () => {
  test("counts every charged meter, then sends", async () => {
    const res = await mail().fetch(req(), { charge: both });
    expect(res.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(await counts()).toEqual({
      "mail.month@2026-12": 1,
      "mail.day@2026-12-11": 1,
    });
  });

  test("a count crossing warn files one report; the next increment in the period none", async () => {
    const s = mail();
    for (let i = 0; i < 3; i++) await s.fetch(req(), { charge: both });
    expect(reports).toEqual([]);
    await s.fetch(req(), { charge: both }); // day: 3 → 4 crosses ceil(0.8 × 5) = 4
    expect(
      reports.map((r) => [r.kind, (r.data as { crossing: string }).crossing]),
    ).toEqual([["billing-quota", "warn"]]);
    expect(reports[0]!.data).toMatchObject({
      meter: "mail.day",
      periodKey: "2026-12-11",
      used: 4,
      limit: 5,
      resetsAt: "2026-12-12T00:00:00.000Z",
    });
    await s.fetch(req(), { charge: both }); // 4 → 5: the limit
    expect(
      reports.map((r) => (r.data as { crossing: string }).crossing),
    ).toEqual(["warn", "limit"]);
  });

  test("a blocking quota refuses past its limit: typed, nothing sent, nothing counted", async () => {
    const s = mail();
    for (let i = 0; i < 5; i++) await s.fetch(req(), { charge: both });
    const before = await counts();
    sent = [];
    const res = await s.fetch(req(), { charge: both });
    expect(res).toEqual({
      ok: false,
      refused: "quota",
      meter: "mail.day",
      resetsAt: "2026-12-12T00:00:00.000Z",
    });
    expect(sent).toEqual([]);
    expect(await counts()).toEqual(before);
    // The refusal files the limit line again (same fingerprint as its crossing).
    expect(reports.at(-1)!.data).toMatchObject({
      meter: "mail.day",
      crossing: "limit",
      used: 5,
    });
  });

  test("a refusal rolls back the charges counted before it", async () => {
    // The month is spent; the day (counted first, in meter-id order) is not.
    await t.db.execute(
      sql.raw(
        "INSERT INTO billing_counts (count_key, meter, period_key, units) VALUES ('mail.month@2026-12', 'mail.month', '2026-12', 100)",
      ),
    );
    const res = await mail().fetch(req(), { charge: both });
    expect(res).toMatchObject({ ok: false, meter: "mail.month" });
    expect(await counts()).toEqual({ "mail.month@2026-12": 100 });
  });

  test("a charge the quota cannot take is refused and reported, though the limit line was never crossed", async () => {
    const s = mail();
    for (let i = 0; i < 3; i++) await s.fetch(req(), { charge: both });
    reports = [];
    const res = await s.fetch(req(), {
      charge: [{ meter: "day", units: 3 }],
    });
    expect(res).toMatchObject({ ok: false, meter: "mail.day" });
    expect(reports.map((r) => r.data)).toMatchObject([
      { meter: "mail.day", crossing: "limit", used: 3, limit: 5 },
    ]);
  });

  test("calls racing for the last unit: exactly one gets it", async () => {
    const s = mail();
    for (let i = 0; i < 4; i++) await s.fetch(req(), { charge: both });
    sent = [];
    const results = await Promise.all(
      Array.from({ length: 6 }, () => s.fetch(req(), { charge: both })),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect((await counts())["mail.day@2026-12-11"]).toBe(5);
    expect((await counts())["mail.month@2026-12"]).toBe(5);
  });

  test("a service no plugin lists in the catalogue is refused loudly", async () => {
    const stray = defineExternalService(
      {
        id: "stray",
        provider: "acme",
        account: "x",
        hosts: ["stray.test"],
        consoleUrl: "https://stray.test",
        billing: { free: "test" },
      },
      deps(),
    );
    expect(() => stray.fetch(new Request("https://stray.test/"))).toThrow(
      /no plugin contributes it/,
    );
  });

  test("declarations are checked where they are written", () => {
    expect(() =>
      quota({
        label: "Test quota",
        unit: "x",
        limit: 1,
        period: day("Mars/Olympus"),
        onLimit: "block",
      }),
    ).toThrow();
    expect(() =>
      defineExternalService({
        id: "bad",
        provider: "p",
        account: "a",
        hosts: ["bad.test"],
        consoleUrl: "https://bad.test",
        billing: {
          meters: {
            "a.b": quota({
              label: "Test quota",
              unit: "x",
              limit: 1,
              period: day("UTC"),
              onLimit: "block",
            }),
          },
        },
      }),
    ).toThrow(/meter "a.b"/);
  });

  test("the next period starts over", async () => {
    const s = mail();
    for (let i = 0; i < 5; i++) await s.fetch(req(), { charge: both });
    now = new Date("2026-12-12T00:00:01Z");
    const res = await s.fetch(req(), { charge: both });
    expect(res.ok).toBe(true);
    expect((await counts())["mail.day@2026-12-12"]).toBe(1);
  });

  test("allow-overage lets the call through and files a critical report once", async () => {
    const s = defineExternalService(
      {
        id: "maps",
        provider: "google",
        account: "equin",
        hosts: ["maps.test"],
        consoleUrl: "https://console.test",
        billing: {
          meters: {
            loads: quota({
              label: "Test quota",
              unit: "loads",
              limit: 2,
              period: month("UTC"),
              onLimit: "allow-overage",
            }),
          },
        },
      },
      deps(),
    );
    const r = () => new Request("https://maps.test/x");
    for (let i = 0; i < 4; i++)
      expect(
        (await s.fetch(r(), { charge: [{ meter: "loads", units: 1 }] })).ok,
      ).toBe(true);
    expect(sent).toHaveLength(4);
    expect(reports.map((x) => x.kind)).toEqual([
      "billing-quota", // warn (2 of 2 crosses ceil(1.6) = 2 too)
      "billing-quota", // limit
      "billing-overage",
    ]);
  });

  test("a host the service does not declare is refused loudly", async () => {
    const thrown = await mail()
      .fetch(new Request("https://elsewhere.test/"), { charge: both })
      .then(
        () => null,
        (err: unknown) => err,
      );
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toMatch(/does not declare/);
    expect(sent).toEqual([]);
    expect(await counts()).toEqual({});
  });

  test("a runtime-hosts service asks its plugin before each call, and refuses any other host", async () => {
    const own = defineExternalService(
      {
        id: "own-sites",
        provider: "self",
        account: "own",
        hosts: {
          runtime: "the user's deployed sites",
          allows: (host) => Promise.resolve(host === "site.test"),
        },
        consoleUrl: "https://own.test",
        billing: { free: "the user's own sites" },
      },
      deps(),
    );
    expect(own.entry.hosts).toEqual([]);
    expect(own.entry.runtimeHosts).toBe("the user's deployed sites");
    expect((await own.fetch(new Request("https://site.test/"))).status).toBe(
      200,
    );
    const thrown = await own.fetch(new Request("https://elsewhere.test/")).then(
      () => null,
      (err: unknown) => err,
    );
    expect(thrown).toBeInstanceOf(CallNotSentError);
    expect((thrown as Error).message).toMatch(/does not declare/);
  });

  test("a free service takes no charge", async () => {
    const free = defineExternalService(
      {
        id: "free-api",
        provider: "acme",
        account: "public",
        hosts: ["free.test"],
        consoleUrl: "https://free.test",
        billing: { free: "a public API with no quota" },
      },
      deps(),
    );
    expect((await free.fetch(new Request("https://free.test/"))).status).toBe(
      200,
    );
    const freeReq = new Request("https://free.test/");
    // @ts-expect-error — a free service's fetch has no charge parameter
    void (() => free.fetch(freeReq, { charge: both }));
    // @ts-expect-error — a metered call without a charge has no spelling
    void (() => mail().fetch(req()));
    // @ts-expect-error — nor with an empty one
    void (() => mail().fetch(req(), { charge: [] }));
    // @ts-expect-error — a meter the service does not declare
    void (() => mail().fetch(req(), { charge: [{ meter: "week", units: 1 }] }));
  });
});
