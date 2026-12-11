import { describe, expect, test } from "bun:test";
import type { ServerReport } from "@plugins/framework/plugins/server-core/core";
import type { ServiceEntry } from "../../server/internal/service";
import { createAuditedFetch } from "./audit";

const entry = (id: string, hosts: string[], paid: boolean): ServiceEntry => ({
  id,
  provider: id,
  account: "a",
  transport: "http",
  hosts,
  consoleUrl: "https://console.dev",
  cost: paid ? { meters: [] } : { free: "test" },
  limits: { uncounted: "60 requests an hour" },
  meters: {},
});
const catalogue = [
  entry("paid", ["api.paid.dev"], true),
  entry("free", ["registry.free.dev"], false),
];

function harness(answer: () => Response, inScope: string | null = null) {
  const reports: ServerReport[] = [];
  const sent: string[] = [];
  const audited = createAuditedFetch(
    (async (input: Parameters<typeof fetch>[0]) => {
      sent.push(String(input instanceof Request ? input.url : input));
      return answer();
    }) as typeof fetch,
    {
      catalogue,
      inScope: () => inScope,
      report: (r) => reports.push(r),
      now: () => new Date("2026-12-11T10:00:00Z"),
    },
  );
  return { audited, reports, sent };
}

const kinds = (reports: ServerReport[]) => reports.map((r) => r.kind);

describe("the audited fetch records refusals made around every client", () => {
  test("a raw call to a free declared host refused with 429 files billing-refused for its service", async () => {
    const h = harness(() => new Response("slow down", { status: 429 }));
    const res = await h.audited("https://registry.free.dev/pkg?key=secret", {
      method: "post",
    });
    // The caller still reads the whole answer.
    expect(await res.text()).toBe("slow down");
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0]).toMatchObject({
      kind: "billing-refused",
      data: {
        service: "free",
        day: "2026-12-11",
        status: 429,
        endpoint: "POST registry.free.dev/pkg",
        declared: "limits not counted: 60 requests an hour",
      },
    });
    // The caller is the module that called fetch, never the audit.
    const caller = (h.reports[0]!.data as { caller: string }).caller;
    expect(caller).not.toBe("client");
    expect(caller).toContain("audit.test.ts");
  });

  test("a refusal from a host no service declares is filed for the host", async () => {
    const h = harness(() => new Response("", { status: 429 }));
    await h.audited(new Request("https://api.unknown.dev/v1"));
    expect(kinds(h.reports)).toEqual([
      "egress-undeclared-host",
      "billing-refused",
    ]);
    expect(h.reports[1]).toMatchObject({
      message:
        "api.unknown.dev was refused for rate or quota (429) on 2026-12-11",
      data: {
        service: null,
        declared: null,
        consoleUrl: null,
        endpoint: "GET api.unknown.dev/v1",
      },
    });
  });

  test("a paid host reached around its client files the bypass and the refusal", async () => {
    const h = harness(
      () =>
        new Response(
          JSON.stringify({ error: { errors: [{ reason: "quotaExceeded" }] } }),
          { status: 403 },
        ),
    );
    await h.audited("https://api.paid.dev/x");
    expect(kinds(h.reports)).toEqual(["egress-bypass", "billing-refused"]);
    expect(h.reports[1]!.data).toMatchObject({ service: "paid", status: 403 });
  });

  test("a 403 for permission and a 200 are not refusals", async () => {
    let status = 403;
    const h = harness(
      () => new Response("Insufficient Permission", { status }),
    );
    await h.audited("https://registry.free.dev/a");
    status = 200;
    await h.audited("https://registry.free.dev/b");
    expect(h.reports).toEqual([]);
    expect(h.sent).toHaveLength(2);
  });

  test("a call through its client is left to the client: no second report", async () => {
    const h = harness(() => new Response("", { status: 429 }), "free");
    await h.audited("https://registry.free.dev/a");
    expect(h.reports).toEqual([]);
  });

  test("internal hosts are never read", async () => {
    const h = harness(() => new Response("", { status: 429 }));
    await h.audited("http://equin.localhost:1234/api");
    await h.audited("http://127.0.0.1/x");
    expect(h.reports).toEqual([]);
  });

  test("a safeFetch dial pinned to an IP is judged by its Host when a service declares it", async () => {
    const h = harness(() => new Response("", { status: 429 }));
    await h.audited("https://93.184.216.34/pkg", {
      headers: { host: "registry.free.dev" },
    });
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0]).toMatchObject({
      kind: "billing-refused",
      data: { service: "free", endpoint: "GET registry.free.dev/pkg" },
    });
  });

  test("a pinned dial to a host no service declares stays internal (a user-given URL)", async () => {
    const h = harness(() => new Response("", { status: 429 }));
    await h.audited("https://93.184.216.34/page", {
      headers: { host: "someones-blog.example" },
    });
    expect(h.reports).toEqual([]);
  });
});
