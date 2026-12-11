import { describe, expect, test } from "bun:test";
import { savedViewFilter } from "./saved-views";

const NOW = Date.UTC(2026, 11, 11, 12);

describe("savedViewFilter", () => {
  test("this month in an earlier year", () => {
    expect(
      savedViewFilter("month", {
        now: NOW,
        recentSince: null,
      }),
    ).toEqual({
      and: [
        { column: "addedMonth", op: "eq", operand: 12 },
        { column: "addedAt", op: "lt", operand: "2026-01-01T00:00:00.000Z" },
      ],
    });
  });

  test("forgotten gems: saved before 2016", () => {
    expect(
      savedViewFilter("forgotten", {
        now: NOW,
        recentSince: null,
      }),
    ).toEqual({
      column: "addedAt",
      op: "lt",
      operand: "2016-01-01T00:00:00.000Z",
    });
  });

  test("recently saved: from the cut, or everything while the library is small", () => {
    expect(
      savedViewFilter("recent", {
        now: NOW,
        recentSince: "2024-03-01T00:00:00.000Z",
      }),
    ).toEqual({
      column: "addedAt",
      op: "gte",
      operand: "2024-03-01T00:00:00.000Z",
    });
    expect(
      savedViewFilter("recent", {
        now: NOW,
        recentSince: null,
      }),
    ).toEqual({
      and: [],
    });
  });

  test("not on YouTube: no video id", () => {
    expect(
      savedViewFilter("elsewhere", {
        now: NOW,
        recentSince: null,
      }),
    ).toEqual({ column: "youtubeId", op: "isEmpty" });
  });
});

describe("housekeeping views", () => {
  const ctx = { now: NOW, recentSince: null };
  test("deleted from YouTube: a dead verdict", () => {
    expect(savedViewFilter("dead", ctx)).toEqual({
      column: "videoStatus",
      op: "in",
      operand: ["gone", "not-embeddable"],
    });
  });
  test("saved twice: a video another song links to", () => {
    expect(savedViewFilter("twice", ctx)).toEqual({
      column: "saves",
      op: "gt",
      operand: 1,
    });
  });

  test("listening views: most played, not in a while, never played", () => {
    const ctx = { now: NOW, recentSince: null };
    expect(savedViewFilter("most", ctx)).toEqual({
      column: "playCount",
      op: "gt",
      operand: 0,
    });
    expect(savedViewFilter("stale", ctx)).toEqual({
      column: "lastPlayedAt",
      op: "lt",
      operand: "2026-11-11T12:00:00.000Z",
    });
    expect(savedViewFilter("never", ctx)).toEqual({
      column: "lastPlayedAt",
      op: "isEmpty",
    });
  });
});
