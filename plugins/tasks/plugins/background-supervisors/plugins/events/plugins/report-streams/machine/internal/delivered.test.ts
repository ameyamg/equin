import { describe, expect, test } from "bun:test";
import {
  DELIVERED_SHOWN,
  collectDelivered,
  deliveredMatches,
  formatDelivered,
} from "./delivered";

const line = (
  ref: string | null,
  over: Partial<{
    count: number;
    waited: boolean;
    title: string;
    streamId: string;
  }> = {},
) => ({
  streamId: over.streamId ?? "slow-op-reports",
  kind: "slow-op",
  title: over.title ?? `op ${ref}`,
  ref,
  count: over.count ?? 1,
  waited: over.waited ?? false,
});
const isReport = (r: string) => r.startsWith("report-");
const streams = new Set(["slow-op-reports"]);

describe("collectDelivered", () => {
  test("folds a report over messages, keeps the latest title, ranks waited first", () => {
    const got = collectDelivered(
      [
        {
          id: "sevmsg-1",
          sentAt: new Date("2026-11-27T01:00:00Z"),
          lines: [
            line("report-a", { count: 3, title: "old" }),
            line("report-b", { waited: true }),
          ],
        },
        {
          id: "sevmsg-2",
          sentAt: new Date("2026-11-27T02:00:00Z"),
          lines: [
            line("report-a", { count: 2, title: "new" }),
            line(null),
            line("rep-x"),
            line("report-c", { streamId: "other" }),
          ],
        },
      ],
      streams,
      isReport,
    );
    expect(got.map((r) => [r.reportId, r.count, r.title, r.messageId])).toEqual(
      [
        ["report-b", 1, "op report-b", "sevmsg-1"],
        ["report-a", 5, "new", "sevmsg-2"],
      ],
    );
  });

  test("a query matches the id, kind or title", () => {
    const [r] = collectDelivered(
      [
        {
          id: "sevmsg-1",
          sentAt: new Date(0),
          lines: [line("report-a", { title: "http POST /drop-and-exit" })],
        },
      ],
      streams,
      isReport,
    );
    expect(deliveredMatches(r!, "DROP-AND")).toBe(true);
    expect(deliveredMatches(r!, "resume")).toBe(false);
  });
});

describe("formatDelivered", () => {
  test("nothing: no section", () => {
    expect(formatDelivered([], null)).toBeNull();
  });

  test("one line per report, cut with a count past the cap", () => {
    const reports = Array.from({ length: DELIVERED_SHOWN + 2 }, (_, i) => ({
      reportId: `report-${i}`,
      kind: "slow-op",
      title: `op ${i}`,
      count: 1,
      waited: i === 0,
      messageId: "sevmsg-1",
      sentAt: new Date("2026-11-27T01:19:55Z"),
    }));
    const out = formatDelivered(reports, null)!.split("\n");
    expect(out[0]).toBe(
      `Reports delivered to you that no task has taken (${DELIVERED_SHOWN + 2}; the first ${DELIVERED_SHOWN} — pass \`query\` to find any other):`,
    );
    expect(out[1]).toBe(
      "- report-0 ×1 slow-op · op 0 · a person waited · delivered 2026-11-27 01:19 UTC (sevmsg-1)",
    );
    expect(out).toHaveLength(1 + DELIVERED_SHOWN);
  });
});
