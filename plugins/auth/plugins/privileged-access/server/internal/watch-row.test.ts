import { describe, expect, test } from "bun:test";
import type { MainWriteWatchEvent } from "../../core";
import { USER_AGENT_MAX } from "../../core";
import { watchRow } from "./watch-row";

const at = new Date("2026-12-04T10:00:00Z");
const event = (
  over: Partial<MainWriteWatchEvent> = {},
): MainWriteWatchEvent => ({
  method: "POST",
  route: "POST /api/things/:id",
  path: "/api/things/42",
  caller: "tool",
  userAgent: "curl/8.7.1",
  at,
  ...over,
});

describe("watchRow", () => {
  test("a first sighting: count 1, first and last seen at the event", () => {
    expect(watchRow(event())).toEqual({
      key: JSON.stringify([
        "POST",
        "POST /api/things/:id",
        "tool",
        "curl/8.7.1",
      ]),
      method: "POST",
      route: "POST /api/things/:id",
      caller: "tool",
      userAgent: "curl/8.7.1",
      count: 1,
      firstSeenAt: at,
      lastSeenAt: at,
      lastPath: "/api/things/42",
    });
  });

  test("the path is not part of the key: one row per route", () => {
    expect(watchRow(event({ path: "/api/things/7" })).key).toBe(
      watchRow(event()).key,
    );
  });

  test("caller and user agent each key a row of their own", () => {
    const keys = new Set([
      watchRow(event()).key,
      watchRow(event({ caller: "unknown" })).key,
      watchRow(event({ userAgent: "Bun/1.3.2" })).key,
      watchRow(event({ userAgent: null })).key,
      watchRow(event({ userAgent: "" })).key,
    ]);
    expect(keys.size).toBe(5);
  });

  test("a long user agent is cut, and keys by its cut form", () => {
    const long = "x".repeat(USER_AGENT_MAX + 50);
    const row = watchRow(event({ userAgent: long }));
    expect(row.userAgent).toBe("x".repeat(USER_AGENT_MAX));
    expect(row.key).toBe(
      watchRow(event({ userAgent: "x".repeat(USER_AGENT_MAX) })).key,
    );
  });
});
