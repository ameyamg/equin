import { describe, expect, it } from "bun:test";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  mergeDot,
  mergeHealth,
  placeRows,
  standsOut,
  verdictOf,
  type ReportedStatus,
} from "./merge";
import { explanationOf, ownFailure, viewOf } from "./causes";
import type { CauseTimeline, HealthStatus } from "./types";

const NO_CAUSES: readonly CauseTimeline[] = [];

const ok = (summary = "fine"): HealthStatus => ({ state: "ok", summary });
const attention = (summary = "look", transitioning = false): HealthStatus => ({
  state: "attention",
  causedBy: ownFailure,
  summary,
  transitioning,
});
const critical = (summary = "broken"): HealthStatus => ({
  state: "critical",
  causedBy: ownFailure,
  summary,
});
const info = (summary = "fyi", transitioning = false): HealthStatus => ({
  state: "info",
  summary,
  transitioning,
});
const notApplicable = (summary = "Not here."): HealthStatus => ({
  state: "not-applicable",
  summary,
});

describe("mergeDot", () => {
  const mark = (id: string) => ({
    id,
    icon: symbol("speed"),
    label: id,
  });
  const busy = (...ids: string[]): HealthStatus => ({
    state: "attention",
    causedBy: ownFailure,
    summary: "busy",
    ambient: ids.map(mark),
  });

  it("folds an ambient row as ok and carries its marks", () => {
    const dot = mergeDot([ok(), busy("cpu", "memory")], NO_CAUSES);
    expect(dot.state).toBe("ok");
    expect(dot.count).toBe(0);
    expect(dot.marks.map((m) => m.id)).toEqual(["cpu", "memory"]);
  });

  it("still colours the dot for every other row", () => {
    const dot = mergeDot([busy("cpu"), attention()], NO_CAUSES);
    expect(dot.state).toBe("attention");
    expect(dot.count).toBe(1);
    expect(dot.marks.map((m) => m.id)).toEqual(["cpu"]);
  });

  it("shows a marked info row as its marks, leaving the dot's colour alone", () => {
    const open: HealthStatus = {
      state: "info",
      summary: "window open",
      marks: [mark("window")],
    };
    const dot = mergeDot([ok(), open], NO_CAUSES);
    expect(dot.state).toBe("ok");
    expect(dot.count).toBe(0);
    expect(dot.marks.map((m) => m.id)).toEqual(["window"]);
    // Another info row still greys it; the report's own merge still counts it.
    expect(mergeDot([open, info()], NO_CAUSES).state).toBe("info");
    expect(mergeHealth([ok(), open], NO_CAUSES).state).toBe("info");
  });

  it("leaves the report's own merge counting the ambient row", () => {
    expect(mergeHealth([ok(), busy("cpu")], NO_CAUSES).state).toBe("attention");
    expect(verdictOf([ok(), busy("cpu")], NO_CAUSES)).toBe("busy");
  });
});

describe("info", () => {
  it("ranks below attention and unknown, above ok, and is never counted", () => {
    expect(mergeHealth([ok(), info()], NO_CAUSES)).toMatchObject({
      state: "info",
      count: 0,
    });
    expect(mergeHealth([info(), attention()], NO_CAUSES).state).toBe(
      "attention",
    );
    expect(mergeHealth([info(), { state: "unknown" }], NO_CAUSES).state).toBe(
      "unknown",
    );
    expect(mergeHealth([info(), attention()], NO_CAUSES).count).toBe(1);
  });

  it("pulses while transitioning (work under way)", () => {
    expect(mergeDot([ok(), info("Deploying", true)], NO_CAUSES)).toMatchObject({
      state: "info",
      transitioning: true,
    });
  });

  it("says the one informative row's own words, or how many", () => {
    expect(verdictOf([ok(), info("142 commits behind main")], NO_CAUSES)).toBe(
      "142 commits behind main",
    );
    expect(
      verdictOf(
        [{ state: "info", title: "equin is out of date", summary: "a → b" }],
        NO_CAUSES,
      ),
    ).toBe("equin is out of date");
    expect(verdictOf([info(), info()], NO_CAUSES)).toBe("2 things to know");
  });
});

describe("mergeHealth", () => {
  it("is ok, with nothing pending, over zero rows", () => {
    expect(mergeHealth([], NO_CAUSES)).toEqual({
      state: "ok",
      count: 0,
      transitioning: false,
      pending: false,
      causes: [],
    });
  });

  it("is ok when every row is ok", () => {
    expect(mergeHealth([ok(), ok()], NO_CAUSES).state).toBe("ok");
  });

  it("ranks critical over attention over unknown over ok", () => {
    expect(mergeHealth([ok(), attention(), critical()], NO_CAUSES).state).toBe(
      "critical",
    );
    expect(
      mergeHealth([ok(), attention(), { state: "unknown" }], NO_CAUSES).state,
    ).toBe("attention");
    expect(mergeHealth([ok(), { state: "unknown" }], NO_CAUSES).state).toBe(
      "unknown",
    );
  });

  it("lets an unreported row outrank ok, so green is never claimed early", () => {
    const merged = mergeHealth([ok(), undefined], NO_CAUSES);
    expect(merged.state).toBe("unknown");
    expect(merged.pending).toBe(true);
  });

  it("treats an unknown with a summary as unreadable, not pending", () => {
    const merged = mergeHealth(
      [ok(), { state: "unknown", summary: "This check crashed" }],
      NO_CAUSES,
    );
    expect(merged.state).toBe("unknown");
    expect(merged.pending).toBe(false);
  });

  it("counts only attention and critical rows", () => {
    expect(
      mergeHealth(
        [ok(), attention(), critical(), undefined, { state: "unknown" }],
        NO_CAUSES,
      ).count,
    ).toBe(2);
  });

  it("leaves a not-applicable row out, as if it were not registered", () => {
    expect(mergeHealth([ok(), notApplicable()], NO_CAUSES)).toEqual(
      mergeHealth([ok()], NO_CAUSES),
    );
    expect(mergeHealth([notApplicable()], NO_CAUSES)).toEqual(
      mergeHealth([], NO_CAUSES),
    );
    expect(mergeHealth([attention(), notApplicable()], NO_CAUSES).count).toBe(
      1,
    );
  });

  it("leaves an absent row out, as if it were not registered", () => {
    const absent: HealthStatus = { state: "absent" };
    expect(mergeHealth([ok(), absent], NO_CAUSES)).toEqual(
      mergeHealth([ok()], NO_CAUSES),
    );
    expect(mergeHealth([absent], NO_CAUSES)).toEqual(
      mergeHealth([], NO_CAUSES),
    );
  });

  it("is transitioning when any row is transitioning", () => {
    expect(
      mergeHealth([ok(), attention("x", true)], NO_CAUSES).transitioning,
    ).toBe(true);
    expect(
      mergeHealth([ok(), attention("x", false)], NO_CAUSES).transitioning,
    ).toBe(false);
  });
});

describe("verdictOf", () => {
  it("says all systems normal when everything is ok, and over zero rows", () => {
    expect(verdictOf([ok()], NO_CAUSES)).toBe("All systems normal");
    expect(verdictOf([], NO_CAUSES)).toBe("All systems normal");
  });

  it("says checking while a row has not reported", () => {
    expect(verdictOf([ok(), undefined], NO_CAUSES)).toBe("Checking…");
    expect(verdictOf([ok(), { state: "unknown" }], NO_CAUSES)).toBe(
      "Checking…",
    );
  });

  it("names the one unreadable row's reason once everything has reported", () => {
    expect(
      verdictOf(
        [ok(), { state: "unknown", summary: "This check crashed" }],
        NO_CAUSES,
      ),
    ).toBe("This check crashed");
    expect(
      verdictOf(
        [
          { state: "unknown", summary: "a" },
          { state: "unknown", summary: "b" },
        ],
        NO_CAUSES,
      ),
    ).toBe("2 checks can't be read right now");
  });

  it("uses the one non-green row's own summary", () => {
    expect(verdictOf([ok(), critical("Server disconnected")], NO_CAUSES)).toBe(
      "Server disconnected",
    );
    expect(verdictOf([attention("Reconnecting…"), undefined], NO_CAUSES)).toBe(
      "Reconnecting…",
    );
  });

  it("ignores not-applicable rows", () => {
    expect(verdictOf([ok(), notApplicable()], NO_CAUSES)).toBe(
      "All systems normal",
    );
    expect(verdictOf([notApplicable(), notApplicable()], NO_CAUSES)).toBe(
      "All systems normal",
    );
    expect(
      verdictOf(
        [notApplicable(), { state: "unknown", summary: "crashed" }],
        NO_CAUSES,
      ),
    ).toBe("crashed");
  });

  it("names the one row needing a look by its state's own title", () => {
    expect(
      verdictOf(
        [
          ok(),
          {
            state: "attention",
            causedBy: ownFailure,
            summary: "1.0 → 2.0",
            title: "Out of date",
          },
        ],
        NO_CAUSES,
      ),
    ).toBe("Out of date");
  });

  it("counts several non-green rows", () => {
    expect(verdictOf([attention(), critical(), ok()], NO_CAUSES)).toBe(
      "2 things need attention",
    );
  });
});

describe("standsOut", () => {
  it("is true for everything that moves the dot off green", () => {
    expect(standsOut(attention())).toBe(true);
    expect(standsOut(critical())).toBe(true);
    expect(standsOut(info())).toBe(true);
    expect(standsOut({ state: "unknown", summary: "crashed" })).toBe(true);
  });

  it("is false for a fine, inapplicable, absent or not-yet-known row", () => {
    expect(standsOut(ok())).toBe(false);
    expect(standsOut(notApplicable())).toBe(false);
    expect(standsOut({ state: "absent" })).toBe(false);
    expect(standsOut({ state: "unknown" })).toBe(false);
    expect(standsOut(undefined)).toBe(false);
  });
});

describe("placeRows", () => {
  const place = (
    rows: { id: string; status: ReportedStatus; overflow: boolean }[],
  ) => {
    const { shown, tucked } = placeRows(
      rows.map((r) => ({ row: r, overflow: r.overflow })),
      (r) => r.status,
    );
    return {
      shown: shown.map((r) => r.id),
      tucked: tucked.map((r) => r.id),
    };
  };

  it("keeps the layout order, the overflow rows behind the chevron", () => {
    expect(
      place([
        { id: "a", status: ok(), overflow: false },
        { id: "x", status: ok(), overflow: true },
        { id: "b", status: attention(), overflow: false },
        { id: "y", status: notApplicable(), overflow: true },
      ]),
    ).toEqual({ shown: ["a", "b"], tucked: ["x", "y"] });
  });

  it("brings an overflow row that stands out into view, after the placed rows", () => {
    expect(
      place([
        { id: "x", status: critical(), overflow: true },
        { id: "a", status: ok(), overflow: false },
        { id: "y", status: ok(), overflow: true },
        { id: "z", status: info(), overflow: true },
        { id: "b", status: ok(), overflow: false },
      ]),
    ).toEqual({ shown: ["a", "b", "x", "z"], tucked: ["y"] });
  });

  it("leaves an overflow row not known yet tucked", () => {
    expect(place([{ id: "x", status: undefined, overflow: true }])).toEqual({
      shown: [],
      tucked: ["x"],
    });
  });
});

describe("the cause fold", () => {
  const offline = (
    outages: CauseTimeline["outages"],
    id = "internet",
  ): CauseTimeline => ({
    id,
    label: "Offline",
    icon: symbol("wifi-off"),
    outages,
  });
  const ready = (...outages: { from: number; to?: number }[]) =>
    ({ state: "ready", outages }) as const;
  const failedAt = (at: number, cause = "internet"): HealthStatus => ({
    state: "critical",
    summary: "Unreachable",
    causedBy: { cause, at },
  });

  it("folds a failure inside a past outage: uncounted, the cause active", () => {
    const causes = [offline(ready({ from: 100, to: 200 }))];
    const dot = mergeDot([ok(), failedAt(150)], causes);
    expect(dot).toMatchObject({ state: "ok", count: 0 });
    expect(dot.causes).toEqual([
      expect.objectContaining({
        id: "internet",
        outage: { from: 100, to: 200 },
        explained: 1,
      }),
    ]);
    expect(dot.marks.map((m) => m.id)).toEqual(["cause:internet"]);
    expect(verdictOf([ok(), failedAt(150)], causes)).toBe(
      "Offline earlier · 1 check not rechecked yet",
    );
  });

  it("folds a failure inside an ongoing outage, and the cause marks the dot", () => {
    const causes = [offline(ready({ from: 100 }))];
    const dot = mergeDot([failedAt(150), failedAt(900)], causes);
    expect(dot).toMatchObject({ state: "ok", count: 0 });
    expect(dot.causes[0]).toMatchObject({
      outage: { from: 100 },
      explained: 2,
    });
    expect(verdictOf([failedAt(150)], causes)).toBe("Offline");
  });

  it("marks the dot for an ongoing outage that explains nothing", () => {
    const dot = mergeDot([ok()], [offline(ready({ from: 100 }))]);
    expect(dot.state).toBe("ok");
    expect(dot.causes[0]).toMatchObject({ explained: 0 });
    expect(dot.marks.map((m) => m.id)).toEqual(["cause:internet"]);
  });

  it("counts a failure outside every outage, and a past outage explaining nothing is inactive", () => {
    const causes = [offline(ready({ from: 100, to: 200 }))];
    const dot = mergeDot([failedAt(250)], causes);
    expect(dot).toMatchObject({
      state: "critical",
      count: 1,
    });
    expect(dot.causes).toEqual([]);
    expect(dot.marks).toEqual([]);
    expect(verdictOf([failedAt(250)], causes)).toBe("Unreachable");
  });

  it("never folds an own failure, even during an outage", () => {
    const causes = [offline(ready({ from: 100 }))];
    const own: HealthStatus = {
      state: "attention",
      summary: "Refused",
      causedBy: ownFailure,
    };
    const broken: HealthStatus = {
      state: "critical",
      summary: "Broken",
      causedBy: ownFailure,
    };
    const dot = mergeDot([own, broken, failedAt(150)], causes);
    expect(dot).toMatchObject({
      state: "critical",
      count: 2,
    });
    expect(dot.causes[0]).toMatchObject({ explained: 1 });
    // The verdict names only the failures that count.
    expect(verdictOf([own, failedAt(150)], causes)).toBe("Refused");
  });

  it("counts a failure naming a cause nobody declares", () => {
    const causes = [offline(ready({ from: 100 }))];
    const dot = mergeDot([failedAt(150, "vpn")], causes);
    expect(dot).toMatchObject({
      state: "critical",
      count: 1,
    });
  });

  it("holds a failure whose cause's outages are not known yet as not known yet", () => {
    const causes = [offline({ state: "pending" })];
    const dot = mergeDot([ok(), failedAt(150)], causes);
    expect(dot).toMatchObject({ state: "unknown", count: 0, pending: true });
    expect(verdictOf([ok(), failedAt(150)], causes)).toBe("Checking…");
  });

  it("names the latest outage that explains a failure", () => {
    const causes = [
      offline(ready({ from: 100, to: 200 }, { from: 300, to: 400 })),
    ];
    const dot = mergeDot([failedAt(350), failedAt(150)], causes);
    expect(dot.causes[0]).toMatchObject({
      outage: { from: 300, to: 400 },
      explained: 2,
    });
  });
});

describe("the cause fold, with ambient and the panel's view", () => {
  const causes: CauseTimeline[] = [
    {
      id: "internet",
      label: "Offline",
      icon: symbol("wifi-off"),
      outages: { state: "ready", outages: [{ from: 100 }] },
    },
  ];

  it("lists an explained ambient attention under its cause, not as a mark", () => {
    const status: HealthStatus = {
      state: "attention",
      summary: "busy",
      ambient: [{ id: "cpu", icon: symbol("speed"), label: "cpu" }],
      causedBy: { cause: "internet", at: 150 },
    };
    const dot = mergeDot([status], causes);
    expect(dot.causes[0]).toMatchObject({ explained: 1 });
    expect(dot.marks.map((m) => m.id)).toEqual(["cause:internet"]);
    expect(mergeHealth([status], causes).causes[0]).toMatchObject({
      explained: 1,
    });
  });

  it("views a failure grey when explained, not known yet while its cause is pending", () => {
    const failure: HealthStatus = {
      state: "critical",
      summary: "Unreachable",
      title: "Site down",
      causedBy: { cause: "internet", at: 150 },
    };
    expect(viewOf(failure, explanationOf(failure, causes))).toEqual({
      state: "info",
      summary: "Unreachable",
      title: "Site down",
    });
    const pending: CauseTimeline[] = [
      { ...causes[0]!, outages: { state: "pending" } },
    ];
    expect(viewOf(failure, explanationOf(failure, pending))).toEqual({
      state: "unknown",
    });
    expect(viewOf(failure, explanationOf(failure, []))).toBe(failure);
  });
});
