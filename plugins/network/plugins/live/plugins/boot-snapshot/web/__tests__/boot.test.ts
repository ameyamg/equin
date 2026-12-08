/**
 * The boot snapshot's client half: every default-tuple resource and every
 * enumerated tuple is hydrated before first paint, each in isolation — one
 * entry its client schema rejects is reported and skipped, never the end of
 * hydration for the entries after it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const hydrated: [string, unknown, unknown][] = [];
const reports: { message: string }[] = [];
let snapshot: unknown;
let pageFetches = 0;
const fetchedPaths: string[] = [];
// Answers the page transport gives before the snapshot, in order.
const nextAnswers: (() => Promise<Response>)[] = [];

vi.mock(
  "@plugins/primitives/plugins/networking/plugins/page-transport/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    pageTransport: {
      fetch: async (path: string) => {
        pageFetches += 1;
        fetchedPaths.push(path);
        const next = nextAnswers.shift();
        return next ? next() : Response.json(snapshot);
      },
    },
  }),
);
vi.mock(
  "@plugins/primitives/plugins/perfs/plugins/boot-trace/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    recordBootSpan: () => {},
  }),
);
// The probe asks again at once: the tests pin what is asked, not the pacing.
vi.mock("@plugins/packages/plugins/retry/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  withJitter: () => () => 0,
}));
vi.mock("@plugins/reports/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  report: async (r: { message: string }) => {
    reports.push(r);
  },
}));
vi.mock(
  "@plugins/network/plugins/live/plugins/live-state/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    resourceDescriptorByKey: (key: string) =>
      key === "unknown" ? undefined : { key, defaultParams: undefined },
    hydrateResource: (d: { key: string }, params: unknown, value: unknown) => {
      if (value === "BAD") throw new Error("schema rejected");
      hydrated.push([d.key, params, value]);
    },
  }),
);

const { runBootSnapshot } = await import("../internal/boot");
const { HEAD_REQUEST_GLOBAL } = await import("../../shared/head-request");

describe("boot snapshot hydration", () => {
  beforeEach(() => {
    hydrated.length = 0;
    reports.length = 0;
    pageFetches = 0;
    fetchedPaths.length = 0;
    nextAnswers.length = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("hydrates default tuples and every enumerated tuple with its params", async () => {
    snapshot = {
      resources: { plain: 1 },
      tuples: {
        docs: [
          { params: { path: "a" }, value: 2 },
          { params: { path: "a", scopeId: "s" }, value: 3 },
        ],
      },
      timings: {},
    };
    await runBootSnapshot();
    expect(hydrated).toEqual([
      ["plain", undefined, 1],
      ["docs", { path: "a" }, 2],
      ["docs", { path: "a", scopeId: "s" }, 3],
    ]);
    expect(reports).toEqual([]);
  });

  it("a rejected entry is reported and skipped; the entries after it still hydrate", async () => {
    snapshot = {
      resources: { broken: "BAD", plain: 1 },
      tuples: {
        docs: [
          { params: { path: "a" }, value: "BAD" },
          { params: { path: "b" }, value: 4 },
        ],
      },
      timings: {},
    };
    await runBootSnapshot();
    expect(hydrated).toEqual([
      ["plain", undefined, 1],
      ["docs", { path: "b" }, 4],
    ]);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.message).toMatch(/hydrate failed for broken .*docs/);
  });

  it("an unresolved key is reported, enumerated or not", async () => {
    snapshot = {
      resources: {},
      tuples: { unknown: [{ params: { id: "x" }, value: 1 }] },
      timings: {},
    };
    await runBootSnapshot();
    expect(hydrated).toEqual([]);
    expect(reports[0]!.message).toMatch(
      /unresolved descriptor key\(s\): unknown/,
    );
  });

  it("reads the request the shell's head started, once; a second boot asks afresh", async () => {
    snapshot = { resources: { plain: 1 }, tuples: {}, timings: {} };
    Reflect.set(globalThis, HEAD_REQUEST_GLOBAL, {
      response: Promise.resolve(
        Response.json({ resources: { early: 0 }, tuples: {}, timings: {} }),
      ),
      startMs: 0,
      app: "apps/plugins/mail/",
    });
    await runBootSnapshot();
    expect(pageFetches).toBe(0);
    expect(hydrated).toEqual([["early", undefined, 0]]);
    expect(Reflect.get(globalThis, HEAD_REQUEST_GLOBAL)).toBeUndefined();

    // The second boot (Retry) asks for the app the head asked for.
    await runBootSnapshot();
    expect(pageFetches).toBe(1);
    expect(fetchedPaths[0]).toContain("app=apps%2Fplugins%2Fmail%2F");
    expect(hydrated).toEqual([
      ["early", undefined, 0],
      ["plain", undefined, 1],
    ]);
  });

  it("a head request that got no answer waits for the server, then boots on", async () => {
    snapshot = { resources: { plain: 1 }, tuples: {}, timings: {} };
    Reflect.set(globalThis, HEAD_REQUEST_GLOBAL, {
      response: Promise.reject(new TypeError("Failed to fetch")),
      startMs: 0,
    });
    // Still nothing on the first ask again.
    nextAnswers.push(() => Promise.reject(new TypeError("Load failed")));
    const serverNotAnswering = vi.fn();
    await runBootSnapshot({ serverNotAnswering });
    expect(serverNotAnswering).toHaveBeenCalledTimes(2);
    expect(pageFetches).toBe(2);
    expect(hydrated).toEqual([["plain", undefined, 1]]);
    expect(reports).toEqual([]);
  });

  it("Cloudflare's 522 page means waiting: once the server answers, the boot continues; nothing is reported", async () => {
    snapshot = { resources: { plain: 1 }, tuples: {}, timings: {} };
    Reflect.set(globalThis, HEAD_REQUEST_GLOBAL, {
      response: Promise.resolve(
        new Response(
          "<!DOCTYPE html><html><title>Connection timed out</title></html>",
          {
            status: 522,
            headers: { "content-type": "text/html; charset=UTF-8" },
          },
        ),
      ),
      startMs: 0,
    });
    // The box is up, its gateway not yet: Caddy's empty 502, then 503.
    nextAnswers.push(() =>
      Promise.resolve(new Response(null, { status: 502 })),
    );
    nextAnswers.push(() => Promise.resolve(new Response("", { status: 503 })));
    const serverNotAnswering = vi.fn();
    await runBootSnapshot({ serverNotAnswering });
    expect(serverNotAnswering).toHaveBeenCalledTimes(3);
    // The head's 522, then the 502, the 503 and the snapshot.
    expect(pageFetches).toBe(3);
    expect(hydrated).toEqual([["plain", undefined, 1]]);
    expect(reports).toEqual([]);
  });

  it("equin's own broken answer still fails the boot task (reported by the boot screen), and is not asked again", async () => {
    Reflect.set(globalThis, HEAD_REQUEST_GLOBAL, {
      response: Promise.resolve(new Response("not json", { status: 200 })),
      startMs: 0,
    });
    const serverNotAnswering = vi.fn();
    await expect(runBootSnapshot({ serverNotAnswering })).rejects.toThrow();
    expect(serverNotAnswering).not.toHaveBeenCalled();
    expect(pageFetches).toBe(0);
  });

  it("the gateway's own worded 502 (a backend whose boot failed) still fails the boot task", async () => {
    Reflect.set(globalThis, HEAD_REQUEST_GLOBAL, {
      response: Promise.resolve(
        new Response("backend unavailable: boot failed", { status: 502 }),
      ),
      startMs: 0,
    });
    const serverNotAnswering = vi.fn();
    await expect(runBootSnapshot({ serverNotAnswering })).rejects.toThrow(
      /502.*backend unavailable/,
    );
    expect(serverNotAnswering).not.toHaveBeenCalled();
    expect(pageFetches).toBe(0);
  });

  it("equin's own refusal (a 500) still fails the boot task", async () => {
    Reflect.set(globalThis, HEAD_REQUEST_GLOBAL, {
      response: Promise.resolve(
        Response.json({ error: "boom" }, { status: 500 }),
      ),
      startMs: 0,
    });
    const serverNotAnswering = vi.fn();
    await expect(runBootSnapshot({ serverNotAnswering })).rejects.toThrow(
      /500/,
    );
    expect(serverNotAnswering).not.toHaveBeenCalled();
  });

  it("a held backend's answer sends the tab to the held page, keeping its address; nothing hydrates", async () => {
    const replace = vi.fn();
    const original = window.location;
    Reflect.defineProperty(window, "location", {
      configurable: true,
      value: { pathname: "/pages/x", search: "?a=1", hash: "#h", replace },
    });
    try {
      Reflect.set(globalThis, HEAD_REQUEST_GLOBAL, {
        response: Promise.resolve(
          new Response("held: Migrating PostgreSQL 18 → 19", {
            status: 503,
            headers: { "X-Equin-Held": "1" },
          }),
        ),
        startMs: 0,
      });
      let settled = false;
      void runBootSnapshot().finally(() => {
        settled = true;
      });
      await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
      expect(replace).toHaveBeenCalledWith(
        "/_gateway/hold/page?return=%2Fpages%2Fx%3Fa%3D1%23h",
      );
      await new Promise((r) => setTimeout(r, 20));
      // The page is leaving: the boot neither fails (no error screen, no
      // report) nor goes on.
      expect(settled).toBe(false);
      expect(hydrated).toEqual([]);
      expect(reports).toEqual([]);
    } finally {
      Reflect.defineProperty(window, "location", {
        configurable: true,
        value: original,
      });
    }
  });
});
