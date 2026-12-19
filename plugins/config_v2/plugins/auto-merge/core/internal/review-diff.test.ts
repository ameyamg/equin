import { describe, expect, test } from "bun:test";
import {
  withValueAtMergePath,
  type ConfigMergeRecord,
} from "@plugins/config_v2/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { listField } from "@plugins/fields/plugins/list/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import {
  PAIR_COLUMNS,
  prepareReviewDiff,
  reviewDiffRows,
  THREE_COLUMNS,
  UPDATE_COLUMNS,
  type ReviewCell,
  type ReviewRow,
} from "./review-diff";

function record(
  partial: Pick<ConfigMergeRecord, "inputs" | "result" | "decisions">,
): ConfigMergeRecord {
  return {
    version: 1,
    id: "rec",
    mergedAt: "2026-11-24T09:20:00.000Z",
    engine: "deep-v2",
    fromHash: "a",
    toHash: "b",
    undo: {
      override: { content: {}, hash: null },
      ancestor: { content: {}, hash: null },
    },
    placement: { status: "not-needed" },
    resolutions: [],
    ...partial,
  };
}

const auto = (_: string, a: boolean) => a;
const all = () => true;

/** A row's cells as text: absent `·`, gap `_`, a note `!…`. */
function text(cell: ReviewCell): string {
  if (cell.kind === "absent") return "·";
  if (cell.kind === "gap") return "_";
  if (cell.kind === "note") return `!${cell.text}`;
  return cell.segs.map((s) => s.t).join("");
}
const lines = (rows: ReviewRow[]) =>
  rows.map((r) =>
    r.kind === "subhead" ? "--sub--" : r.cells.map(text).join(" | "),
  );

const autopilotFields = {
  model: textField({ label: "Model" }),
  prompt: textField({ label: "Prompt" }),
  atOnce: intField({ label: "At once", default: 2 }),
  total: intField({ label: "In total", default: 20 }),
  launchList: listField({
    label: "Launch list",
    itemFields: {
      label: textField({ label: "Label" }),
      icon: textField({ label: "Icon" }),
      enabled: boolField({ label: "Enabled", default: true }),
    },
  }),
};

const base = {
  model: "sonnet",
  prompt: "Pick the smallest.\nRun the tests.\nStop after one push.",
  atOnce: 2,
  launchList: [
    { id: "lint", label: "Lint fixes", icon: "rule" },
    { id: "docs", label: "Docs", icon: "book" },
  ],
};
const autopilot = record({
  inputs: {
    base,
    yours: { model: "opus" },
    theirs: {
      ...base,
      model: "haiku",
      prompt:
        "Pick the oldest.\nRun the tests.\nFile a follow-up.\nStop after one push.",
      total: 30,
    },
  },
  result: {
    model: "opus",
    prompt:
      "Pick the oldest.\nRun the tests.\nFile a follow-up.\nStop after one push.",
    atOnce: 2,
    total: 30,
    launchList: base.launchList,
  },
  decisions: [
    {
      kind: "picked",
      cause: "both-changed",
      inUse: "yours",
      path: ["model"],
      base: "sonnet",
      yours: "opus",
      theirs: "haiku",
    },
  ],
});

test("removing a key that is not there changes nothing", () => {
  expect(withValueAtMergePath({ a: 1 }, ["x", "y"], undefined)).toEqual({
    a: 1,
  });
});

describe("the review diff", () => {
  test("rows line up by key; a both-changed value carries the update's own change", () => {
    const prepared = prepareReviewDiff(autopilot, autopilotFields);
    expect(prepared.counts).toEqual({ both: 1, adopted: 0, dropped: 0 });
    const rows = reviewDiffRows(prepared, PAIR_COLUMNS, auto);
    const out = lines(rows);
    expect(out[0]).toBe('model: "opus" | model: "opus"');
    expect(rows[0]).toMatchObject({ attn: { kind: "both", adopted: false } });
    // The update's own change, old default → new default, right under it.
    expect(out.slice(1, 3)).toEqual([
      "--sub--",
      'model: "sonnet" | model: "haiku"',
    ]);
    expect(rows[2]).toMatchObject({ sub: true, subEnd: true });
    // The field's declared label rides on its row.
    expect(rows[0]).toMatchObject({ label: "Model" });
  });

  test("a value equal to the field's default is no change; a field the update added reads as added", () => {
    const rows = reviewDiffRows(
      prepareReviewDiff(autopilot, autopilotFields),
      PAIR_COLUMNS,
      auto,
    );
    // `total` is in neither the old default nor yours: the update added it.
    // It must not read as its new default 20 on your side (that hid every
    // field an update added — the Supervisors merge's two new prompts).
    const total = rows.find(
      (r) => r.kind === "line" && text(r.cells[1]!).startsWith("total"),
    );
    expect(total?.kind === "line" && total.cells).toEqual([
      { kind: "absent" },
      {
        kind: "value",
        segs: [{ t: "total", key: true }, { t: ": " }, { t: "30", hl: "add" }],
        tint: "add",
      },
    ]);
    // `atOnce` equals its default on both sides: unchanged, not tinted.
    const atOnce = rows.find(
      (r) => r.kind === "line" && text(r.cells[0]!).startsWith("atOnce"),
    );
    expect(atOnce?.kind === "line" && atOnce.cells[1]).toEqual({
      kind: "value",
      segs: [{ t: "atOnce", key: true }, { t: ": " }, { t: "2" }],
    });
  });

  test("a multi-line string is a line diff with word marks, an inserted line on its own row", () => {
    const rows = reviewDiffRows(
      prepareReviewDiff(autopilot, autopilotFields),
      PAIR_COLUMNS,
      auto,
    );
    const at = rows.findIndex(
      (r) => r.kind === "line" && text(r.cells[0]!) === "prompt: ",
    );
    expect(lines(rows.slice(at + 1, at + 5))).toEqual([
      "Pick the smallest. | Pick the oldest.",
      "Run the tests. | Run the tests.",
      "_ | File a follow-up.",
      "Stop after one push. | Stop after one push.",
    ]);
    const first = rows[at + 1];
    expect(first?.kind === "line" && first.cells[1]).toMatchObject({
      tint: "add",
      segs: [{ t: "Pick the " }, { t: "oldest", hl: "add" }, { t: "." }],
    });
  });

  test("unchanged lists start folded with a preview, and every node opens on Expand all", () => {
    const rec = record({
      inputs: {
        base: { views: [{ id: "a", label: "A" }], title: "x" },
        yours: { title: "y" },
        theirs: { views: [{ id: "a", label: "A" }], title: "x" },
      },
      result: {
        views: [{ id: "a", label: "A" }],
        title: "y",
      },
      decisions: [],
    });
    const prepared = prepareReviewDiff(rec, {});
    expect(lines(reviewDiffRows(prepared, PAIR_COLUMNS, auto))).toEqual([
      "views: [ 1 item ] | views: [ 1 item ]",
      'title: "y" | title: "y"',
    ]);
    expect(lines(reviewDiffRows(prepared, PAIR_COLUMNS, all))).toEqual([
      "views: [ | views: [",
      "{ | {",
      'id: "a" | id: "a"',
      'label: "A" | label: "A"',
      "} | }",
      "] | ]",
      'title: "y" | title: "y"',
    ]);
  });

  test("a moved row is one row marked moved; seeded ids never read as changes", () => {
    const rec = record({
      inputs: {
        base: {
          items: ["a", "b", "c"],
          rows: [{ id: "auto-0123456789ab", label: "L" }],
        },
        yours: { items: ["c", "a", "b"] },
        theirs: { items: ["a", "b", "c"], rows: [{ label: "L" }] },
      },
      result: {
        items: ["c", "a", "b"],
        rows: [{ id: "auto-ba9876543210", label: "L" }],
      },
      decisions: [],
    });
    // Yours and the result agree: the list starts folded.
    expect(
      lines(reviewDiffRows(prepareReviewDiff(rec, {}), PAIR_COLUMNS, auto))[0],
    ).toBe("items: [ 3 items ] | items: [ 3 items ]");
    const rows = reviewDiffRows(prepareReviewDiff(rec, {}), PAIR_COLUMNS, all);
    expect(lines(rows).slice(0, 5)).toEqual([
      "items: [ | items: [",
      '"c" | "c"',
      '"a" | "a"',
      '"b" | "b"',
      "] | ]",
    ]);
    // The update's order differs from yours: against it, "c" moved.
    const three = reviewDiffRows(
      prepareReviewDiff(rec, {}),
      THREE_COLUMNS,
      all,
    );
    const c = three[1];
    // Tinted like any change, and saying where it sits in the update: last.
    expect(c?.kind === "line" && c.cells[2]).toMatchObject({
      moved: { after: '"b"' },
      tint: "info",
    });
    const moved = rows
      .slice(1, 4)
      .map(
        (r) =>
          r.kind === "line" &&
          r.cells.map((c) => c.kind === "value" && c.moved !== undefined),
      );
    // Against the result, yours is in the same order: nothing moved.
    expect(moved).toEqual([
      [false, false],
      [false, false],
      [false, false],
    ]);
  });

  test("a renamed field is one row whose key changes; a dropped one says why", () => {
    const rec = record({
      inputs: {
        base: { intervalMinutes: 5, legacyImap: true },
        yours: { intervalMinutes: 2, legacyImap: false },
        theirs: { syncEveryMinutes: 5 },
      },
      result: { syncEveryMinutes: 2 },
      decisions: [
        {
          kind: "removed-renamed",
          path: ["intervalMinutes"],
          to: ["syncEveryMinutes"],
          yours: 2,
        },
        {
          kind: "removed-dropped",
          path: ["legacyImap"],
          yours: false,
          reason: "IMAP sync is gone",
        },
      ],
    });
    const prepared = prepareReviewDiff(rec, {
      syncEveryMinutes: intField({ label: "Sync every (minutes)" }),
    });
    expect(prepared.counts).toEqual({ both: 0, adopted: 0, dropped: 1 });
    const rows = reviewDiffRows(prepared, PAIR_COLUMNS, auto);
    expect(lines(rows)).toEqual([
      "intervalMinutes: 2 | syncEveryMinutes: 2",
      "legacyImap: false | !Dropped — IMAP sync is gone",
    ]);
    const renamed = rows[0];
    const keyed = renamed?.kind === "line" ? renamed.cells[0] : undefined;
    expect(keyed?.kind === "value" && keyed.segs[0]).toEqual({
      t: "intervalMinutes",
      hl: "del",
      key: true,
    });
  });

  test("three columns add the update's new default; the attention row has no sub-diff", () => {
    const rows = reviewDiffRows(
      prepareReviewDiff(autopilot, autopilotFields),
      THREE_COLUMNS,
      auto,
    );
    expect(lines(rows)[0]).toBe(
      'model: "opus" | model: "opus" | model: "haiku"',
    );
    expect(rows.some((r) => r.kind === "subhead")).toBe(false);
  });

  test("a merge that left your file as it was shows the update itself", () => {
    // The update made the change you had already made: yours and the result
    // agree, so only the update's own columns hold a difference.
    const rec = record({
      inputs: {
        base: { prompt: "Then exit." },
        yours: { prompt: "Then exit. Otherwise, flag." },
        theirs: { prompt: "Then exit. Otherwise, flag." },
      },
      result: { prompt: "Then exit. Otherwise, flag." },
      decisions: [],
    });
    const prepared = prepareReviewDiff(rec, {});
    const pair = reviewDiffRows(prepared, PAIR_COLUMNS, auto);
    expect(
      pair.every(
        (r) =>
          r.kind === "line" &&
          r.cells.every((c) => c.kind !== "value" || !c.tint),
      ),
    ).toBe(true);
    const rows = reviewDiffRows(prepared, UPDATE_COLUMNS, auto);
    expect(lines(rows)).toEqual([
      'prompt: "Then exit. Otherwise, flag." | prompt: "Then exit. Otherwise, flag." | prompt: "Then exit." | prompt: "Then exit. Otherwise, flag."',
    ]);
    const cells = rows[0]?.kind === "line" ? rows[0].cells : [];
    expect(cells.map((c) => (c.kind === "value" ? c.tint : undefined))).toEqual(
      // The old default lost no words: only the new default is marked.
      [undefined, undefined, undefined, "add"],
    );
  });

  test("a both-changed value the review took the update's for reads adopted", () => {
    const adopted = {
      ...autopilot,
      result: { ...autopilot.result, model: "haiku" },
      resolutions: [
        {
          path: ["model"],
          choice: "new-default" as const,
          at: "2026-12-19T00:00:00.000Z",
        },
      ],
    };
    const prepared = prepareReviewDiff(adopted, autopilotFields);
    const rows = reviewDiffRows(prepared, PAIR_COLUMNS, auto);
    expect(rows[0]).toMatchObject({ attn: { kind: "both", adopted: true } });
    expect(prepared.counts).toEqual({ both: 1, adopted: 1, dropped: 0 });
  });

  test("a sub-diff folds and keys apart from the rows above it; keys are unique", () => {
    const rec = record({
      inputs: {
        base: { o: { a: 1, n: { x: 1 } } },
        yours: { o: { a: 2, n: { x: 1 } } },
        theirs: { o: { a: 3, n: { x: 2 } } },
      },
      result: { o: { a: 2, n: { x: 1 } } },
      decisions: [
        {
          kind: "picked",
          cause: "both-changed",
          inUse: "yours",
          path: ["o"],
          base: {},
          yours: {},
          theirs: {},
        },
      ],
    });
    const rows = reviewDiffRows(prepareReviewDiff(rec, {}), PAIR_COLUMNS, auto);
    const toggles = rows.flatMap((r) =>
      r.kind === "line" && r.toggle ? [r.toggle.id] : [],
    );
    expect(new Set(toggles).size).toBe(toggles.length);
    const keys = rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
