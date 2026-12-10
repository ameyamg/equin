import { describe, expect, test } from "bun:test";
import { MESSAGE_LINES_SHOWN } from "./entities";
import {
  GATHER_WINDOW_MS,
  nextMessageAt,
  renderEventLine,
  renderEventMessage,
  renderHiddenLines,
} from "./message";

const MIN = 60_000;
const now = new Date("2026-11-14T13:45:00Z");

describe("nextMessageAt", () => {
  const at = (iso: string) => new Date(`2026-11-14T${iso}Z`);
  const gapMs = 10 * MIN;

  test("the first event after a quiet period waits out the gathering window", () => {
    expect(
      nextMessageAt({ lastMessageAt: null, gapMs, firstPendingAt: now, now }),
    ).toEqual(new Date(now.getTime() + GATHER_WINDOW_MS));
    expect(
      nextMessageAt({
        lastMessageAt: at("13:30:00"),
        gapMs,
        firstPendingAt: now,
        now,
      }),
    ).toEqual(new Date(now.getTime() + GATHER_WINDOW_MS));
  });

  test("a later event of the burst keeps the window its first one opened", () => {
    const first = new Date(now.getTime() - 3_000);
    expect(
      nextMessageAt({ lastMessageAt: null, gapMs, firstPendingAt: first, now }),
    ).toEqual(new Date(first.getTime() + GATHER_WINDOW_MS));
  });

  test("once the window is over, it goes at once", () => {
    expect(
      nextMessageAt({
        lastMessageAt: null,
        gapMs,
        firstPendingAt: at("13:44:00"),
        now,
      }),
    ).toEqual(now);
  });

  test("inside the quiet period, it waits for the period's end", () => {
    expect(
      nextMessageAt({
        lastMessageAt: at("13:40:00"),
        gapMs,
        firstPendingAt: at("13:41:00"),
        now,
      }),
    ).toEqual(at("13:50:00"));
  });

  test("nothing waiting and no quiet period: now", () => {
    expect(
      nextMessageAt({
        lastMessageAt: at("13:30:00"),
        gapMs,
        firstPendingAt: null,
        now,
      }),
    ).toEqual(now);
  });
});

describe("renderEventMessage", () => {
  const lines = [
    {
      streamId: "errors",
      kind: "endpoint-errors",
      title: "deadline exceeded",
      ref: "report-1",
      count: 16,
      waited: false,
    },
    {
      streamId: "errors",
      kind: "crash",
      title: "Worker exited 134",
      ref: null,
      count: 2,
      waited: false,
    },
  ];

  test("one summary line per event, never the whole report", () => {
    expect(renderEventLine(lines[0]!)).toBe(
      "×16 endpoint-errors · deadline exceeded (report-1)",
    );
    expect(renderEventLine(lines[1]!)).toBe("×2 crash · Worker exited 134");
  });

  test("a header counting the events, then the lines", () => {
    const text = renderEventMessage(
      lines,
      () => "Error reports",
      new Date("2026-11-14T13:40:00Z"),
      "sevmsg-1",
    );
    expect(text.split("\n")).toEqual([
      "Error reports — 18 events · 2 distinct since 13:40 UTC",
      "- ×16 endpoint-errors · deadline exceeded (report-1)",
      "- ×2 crash · Worker exited 134",
    ]);
  });

  test("past the shown lines, the rest are named by title, one line per kind, and where to read them", () => {
    const many = Array.from({ length: MESSAGE_LINES_SHOWN + 3 }, (_, i) => ({
      streamId: "errors",
      kind: i % 2 === 0 ? "crash" : "endpoint-errors",
      title: `e${i}`,
      ref: null,
      count: 100 - i,
      waited: false,
    }));
    const text = renderEventMessage(
      many,
      () => "Error reports",
      null,
      "sevmsg-9",
    );
    const out = text.split("\n");
    expect(out).toHaveLength(1 + MESSAGE_LINES_SHOWN + 2 + 2);
    // Lines 20, 21, 22: counts 80 (crash), 79 (endpoint-errors), 78 (crash).
    expect(out.slice(-4, -2)).toEqual([
      "- +2 crash not shown (158 events): e20 ×80; e22 ×78",
      "- +1 endpoint-errors not shown (79 events): e21 ×79",
    ]);
    expect(out.at(-1)).toBe(
      "Every line, with its ref: `read_event_message` sevmsg-9",
    );
  });

  test("a one-off a person waited on outranks repeated background lines and is never hidden", () => {
    const burst = Array.from({ length: MESSAGE_LINES_SHOWN + 5 }, (_, i) => ({
      streamId: "slow",
      kind: "boot-budget",
      title: `hook ${i}`,
      ref: `report-b${i}`,
      count: 50 - i,
      waited: false,
    }));
    const click = {
      streamId: "slow",
      kind: "slow-op",
      title: "http POST /api/conversations/:id/drop-and-exit took 2244ms",
      ref: "report-click",
      count: 1,
      waited: true,
    };
    const out = renderEventMessage(
      [...burst, click],
      () => "Slow-op reports",
      null,
      "sevmsg-2",
    ).split("\n");
    expect(out[1]).toBe(
      "- ×1 slow-op · http POST /api/conversations/:id/drop-and-exit took 2244ms (report-click) · a person waited",
    );
    expect(
      out.filter((l) => l.includes("hook ") && l.startsWith("- ×")),
    ).toHaveLength(MESSAGE_LINES_SHOWN - 1);
  });

  test("every waited-on line is shown even past the cap", () => {
    const waited = Array.from({ length: MESSAGE_LINES_SHOWN + 2 }, (_, i) => ({
      streamId: "slow",
      kind: "slow-op",
      title: `click ${i}`,
      ref: null,
      count: 1,
      waited: true,
    }));
    const text = renderEventMessage(waited, () => "S", null, "sevmsg-3");
    expect(text.split("\n")).toHaveLength(1 + MESSAGE_LINES_SHOWN + 2);
  });
});

describe("renderHiddenLines", () => {
  test("cuts a long title and orders kinds by events", () => {
    const long = "x".repeat(80);
    expect(
      renderHiddenLines([
        {
          streamId: "s",
          kind: "a",
          title: "t",
          ref: null,
          count: 1,
          waited: false,
        },
        {
          streamId: "s",
          kind: "b",
          title: long,
          ref: null,
          count: 5,
          waited: false,
        },
      ]),
    ).toEqual([
      `+1 b not shown (5 events): ${"x".repeat(59)}… ×5`,
      "+1 a not shown (1 event): t ×1",
    ]);
  });
});
