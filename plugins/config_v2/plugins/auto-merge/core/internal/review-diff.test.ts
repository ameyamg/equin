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
  MERGE_COLUMNS,
  prepareReviewDiff,
  reviewColumns,
  reviewDiffRows,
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
    r.kind === "conflict" ? `## ${r.label}` : r.cells.map(text).join(" | "),
  );
const tints = (row: ReviewRow | undefined) =>
  row?.kind === "line"
    ? row.cells.map((c) => (c.kind === "value" ? c.tint : c.kind))
    : [];
const lineAt = (rows: ReviewRow[], startsWith: string, col = 0) =>
  rows.find(
    (r) => r.kind === "line" && text(r.cells[col]!).startsWith(startsWith),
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

describe("the three-way review", () => {
  test("a conflict is its value's own row under a head; no value is drawn twice", () => {
    const prepared = prepareReviewDiff(autopilot, autopilotFields);
    expect(prepared.counts).toEqual({ open: 1, chosen: 0, dropped: 0 });
    const rows = reviewDiffRows(prepared, MERGE_COLUMNS, auto);
    const out = lines(rows);
    expect(out.slice(0, 2)).toEqual([
      "## Model",
      'model: "opus" | model: "opus" | model: "haiku"',
    ]);
    expect(rows[0]).toMatchObject({
      kind: "conflict",
      conflict: {
        path: ["model"],
        cause: "both-changed",
        inUse: "yours",
        chosen: false,
        canBoth: false,
      },
    });
    expect(rows[1]).toMatchObject({ conflictRow: true, conflictEnd: true });
    // Each column against the origin ("sonnet"), in its own colour.
    expect(tints(rows[1])).toEqual(["mine", "merged", "theirs"]);
    expect(out.filter((l) => l.includes('"haiku"'))).toHaveLength(1);
    expect(out.filter((l) => l.includes('"sonnet"'))).toHaveLength(0);
  });

  test("the common origin adds a column on the left, marking nothing", () => {
    const rows = reviewDiffRows(
      prepareReviewDiff(autopilot, autopilotFields),
      reviewColumns(true),
      auto,
    );
    expect(lines(rows)[1]).toBe(
      'model: "sonnet" | model: "opus" | model: "opus" | model: "haiku"',
    );
    expect(tints(rows[1])).toEqual([undefined, "mine", "merged", "theirs"]);
  });

  test("a value equal to the field's default is no change; a field the update added reads as added", () => {
    const rows = reviewDiffRows(
      prepareReviewDiff(autopilot, autopilotFields),
      MERGE_COLUMNS,
      auto,
    );
    // `total` is in neither the old default nor yours: the update added it.
    const total = lineAt(rows, "total", 1);
    expect(total?.kind === "line" && total.cells).toEqual([
      { kind: "absent" },
      {
        kind: "value",
        segs: [
          { t: "total", key: true },
          { t: ": " },
          { t: "30", hl: "merged" },
        ],
        tint: "merged",
      },
      {
        kind: "value",
        segs: [
          { t: "total", key: true },
          { t: ": " },
          { t: "30", hl: "theirs" },
        ],
        tint: "theirs",
      },
    ]);
    // `atOnce` equals its default everywhere: unchanged, not tinted.
    expect(tints(lineAt(rows, "atOnce"))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("a multi-line string lines up on the merge, each line marked against the origin's", () => {
    const rows = reviewDiffRows(
      prepareReviewDiff(autopilot, autopilotFields),
      MERGE_COLUMNS,
      auto,
    );
    const at = rows.findIndex(
      (r) => r.kind === "line" && text(r.cells[0]!) === "prompt: ",
    );
    expect(lines(rows.slice(at + 1, at + 5))).toEqual([
      "Pick the smallest. | Pick the oldest. | Pick the oldest.",
      "Run the tests. | Run the tests. | Run the tests.",
      "_ | File a follow-up. | File a follow-up.",
      "Stop after one push. | Stop after one push. | Stop after one push.",
    ]);
    const first = rows[at + 1];
    // Yours is the origin's line: unmarked. The merge's, against the
    // hidden origin's line it pairs with: one word.
    expect(first?.kind === "line" && first.cells[0]).toEqual({
      kind: "value",
      segs: [{ t: "Pick the smallest." }],
    });
    expect(first?.kind === "line" && first.cells[1]).toMatchObject({
      tint: "merged",
      segs: [{ t: "Pick the " }, { t: "oldest", hl: "merged" }, { t: "." }],
    });
    expect(tints(rows[at + 3])).toEqual(["gap", "merged", "theirs"]);
  });

  test("unchanged lists start folded with a preview, and every node opens on Expand all", () => {
    const rec = record({
      inputs: {
        base: { views: [{ id: "a", label: "A" }], title: "x" },
        yours: { title: "y" },
        theirs: { views: [{ id: "a", label: "A" }], title: "x" },
      },
      result: { views: [{ id: "a", label: "A" }], title: "y" },
      decisions: [],
    });
    const prepared = prepareReviewDiff(rec, {});
    expect(lines(reviewDiffRows(prepared, MERGE_COLUMNS, auto))).toEqual([
      "views: [ 1 item ] | views: [ 1 item ] | views: [ 1 item ]",
      'title: "y" | title: "y" | title: "x"',
    ]);
    expect(lines(reviewDiffRows(prepared, MERGE_COLUMNS, all))).toHaveLength(7);
  });

  test("a change both sides made alike starts open, though the three columns agree", () => {
    const rec = record({
      inputs: {
        base: { views: [{ id: "a", label: "A" }] },
        yours: { views: [{ id: "a", label: "B" }] },
        theirs: { views: [{ id: "a", label: "B" }] },
      },
      result: { views: [{ id: "a", label: "B" }] },
      decisions: [],
    });
    const rows = reviewDiffRows(
      prepareReviewDiff(rec, {}),
      MERGE_COLUMNS,
      auto,
    );
    expect(lines(rows)).toContain('label: "B" | label: "B" | label: "B"');
    expect(tints(lineAt(rows, "label"))).toEqual(["mine", "merged", "theirs"]);
  });

  test("a moved row is one row marked moved against the origin; seeded ids never read as changes", () => {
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
    const rows = reviewDiffRows(
      prepareReviewDiff(rec, {}),
      MERGE_COLUMNS,
      auto,
    );
    expect(lines(rows).slice(0, 5)).toEqual([
      "items: [ | items: [ | items: [",
      '"c" | "c" | "c"',
      '"a" | "a" | "a"',
      '"b" | "b" | "b"',
      "] | ] | ]",
    ]);
    // Yours and the merge moved "c" first; the update kept the origin's order.
    const c = rows[1];
    expect(c?.kind === "line" && c.cells[0]).toMatchObject({
      moved: { after: null },
      tint: "mine",
    });
    expect(c?.kind === "line" && c.cells[2]).toEqual({
      kind: "value",
      segs: [{ t: '"c"' }],
    });
    // A seeded id is no change: the rows list stays folded.
    expect(lines(rows)).toContain(
      "rows: [ 1 item ] | rows: [ 1 item ] | rows: [ 1 item ]",
    );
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
    expect(prepared.counts).toEqual({ open: 0, chosen: 0, dropped: 1 });
    const rows = reviewDiffRows(prepared, MERGE_COLUMNS, auto);
    expect(lines(rows)).toEqual([
      "intervalMinutes: 2 | syncEveryMinutes: 2 | syncEveryMinutes: 5",
      "legacyImap: false | !Dropped — IMAP sync is gone | ·",
    ]);
    expect(rows[1]).toMatchObject({ dropped: true });
    // The rename is the update's: the merge's and the update's key are marked.
    const keyOf = (col: number) => {
      const cell = rows[0]?.kind === "line" ? rows[0].cells[col] : undefined;
      return cell?.kind === "value" ? cell.segs[0] : undefined;
    };
    expect(keyOf(0)).toEqual({ t: "intervalMinutes", key: true });
    expect(keyOf(1)).toEqual({
      t: "syncEveryMinutes",
      hl: "merged",
      key: true,
    });
  });

  test("a pick a review chose reads chosen, with the side now in use", () => {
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
    expect(prepared.counts).toEqual({ open: 0, chosen: 1, dropped: 0 });
    const rows = reviewDiffRows(prepared, MERGE_COLUMNS, auto);
    expect(rows[0]).toMatchObject({
      kind: "conflict",
      conflict: { inUse: "theirs", chosen: true },
    });
    // The merged column holds the update's value now; still one row.
    expect(lines(rows)[1]).toBe(
      'model: "opus" | model: "haiku" | model: "haiku"',
    );
  });

  test("Keep confirms the merge's pick: chosen, still the pick's side", () => {
    const kept = {
      ...autopilot,
      resolutions: [
        {
          path: ["model"],
          choice: "keep" as const,
          at: "2026-12-19T00:00:00.000Z",
        },
      ],
    };
    const rows = reviewDiffRows(
      prepareReviewDiff(kept, autopilotFields),
      MERGE_COLUMNS,
      auto,
    );
    expect(rows[0]).toMatchObject({
      conflict: { inUse: "yours", chosen: true },
    });
  });

  test("a row the update removed and you changed: the merge's cell is empty, the head names the row", () => {
    const needs = { id: "needs", name: "Needs you", type: "view", sort: "a" };
    const rec = record({
      inputs: {
        base: { views: [{ id: "inbox", label: "Inbox" }, needs] },
        yours: {
          views: [
            { id: "inbox", label: "Inbox" },
            { ...needs, sort: "b" },
          ],
        },
        theirs: { views: [{ id: "inbox", label: "Inbox" }] },
      },
      result: { views: [{ id: "inbox", label: "Inbox" }] },
      decisions: [
        {
          kind: "picked",
          cause: "delete-modify",
          inUse: "theirs",
          path: ["views", "[id:needs]"],
          base: needs,
          yours: { ...needs, sort: "b" },
          theirs: undefined,
        },
      ],
    });
    const rows = reviewDiffRows(
      prepareReviewDiff(rec, {}),
      MERGE_COLUMNS,
      auto,
    );
    const head = rows.findIndex((r) => r.kind === "conflict");
    expect(rows[head]).toMatchObject({
      label: "Needs you view",
      conflict: { cause: "delete-modify", inUse: "theirs", chosen: false },
    });
    const value = rows[head + 1];
    expect(value?.kind === "line" && value.cells.map((c) => c.kind)).toEqual([
      "value",
      "absent",
      "absent",
    ]);
    expect(value).toMatchObject({ conflictRow: true });
    // The conflict's rows end at the row's closing brace.
    const end = rows.findIndex((r) => r.kind === "line" && r.conflictEnd);
    expect(lines(rows)[end]).toBe("} | · | ·");
    const keys = rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("a conflict on a moved list row: the move marks its value row, not its head", () => {
    const rec = record({
      inputs: {
        base: { items: [{ id: "a" }, { id: "c" }, { id: "b", n: 1 }] },
        yours: { items: [{ id: "b", n: 2 }, { id: "a" }, { id: "c" }] },
        theirs: { items: [{ id: "a" }, { id: "c" }, { id: "b", n: 3 }] },
      },
      result: { items: [{ id: "b", n: 2 }, { id: "a" }, { id: "c" }] },
      decisions: [
        {
          kind: "picked",
          cause: "both-changed",
          inUse: "yours",
          path: ["items", "[id:b]"],
          base: { id: "b", n: 1 },
          yours: { id: "b", n: 2 },
          theirs: { id: "b", n: 3 },
        },
      ],
    });
    const rows = reviewDiffRows(
      prepareReviewDiff(rec, {}),
      MERGE_COLUMNS,
      auto,
    );
    const head = rows.findIndex((r) => r.kind === "conflict");
    expect(lines(rows)[head]).toBe("## items › b");
    const b = rows[head + 1];
    expect(b?.kind === "line" && b.cells[0]).toMatchObject({
      moved: { after: null },
      tint: "mine",
    });
  });

  test("lines the merge lacks pair with the origin's by content, not by place", () => {
    // You added M; the update removed L1 and L2; the merge is A / M / B.
    const rec = record({
      inputs: {
        base: { p: "A\nL1 alpha\nL2 beta\nB" },
        yours: { p: "A\nM new stuff\nL1 alpha\nL2 beta\nB" },
        theirs: { p: "A\nB" },
      },
      result: { p: "A\nM new stuff\nB" },
      decisions: [],
    });
    const prepared = prepareReviewDiff(rec, {});
    const body = (cols: ReturnType<typeof reviewColumns>) => {
      const rows = reviewDiffRows(prepared, cols, auto);
      return { rows, out: lines(rows).slice(1) };
    };
    const hidden = body(MERGE_COLUMNS);
    expect(hidden.out).toEqual([
      "A | A | A",
      "M new stuff | M new stuff | _",
      "L1 alpha | _ | _",
      "L2 beta | _ | _",
      "B | B | B",
    ]);
    // Yours kept L1 and L2 as the origin had them: unmarked.
    expect(tints(hidden.rows[3])).toEqual([undefined, "gap", "gap"]);
    const shown = body(reviewColumns(true));
    expect(shown.out).toEqual([
      "A | A | A | A",
      "_ | M new stuff | M new stuff | _",
      "L1 alpha | L1 alpha | _ | _",
      "L2 beta | L2 beta | _ | _",
      "B | B | B | B",
    ]);
  });

  test("text under a row the merge removed lines up on the origin", () => {
    const row = (p: string) => ({ id: "r", p });
    const rec = record({
      inputs: {
        base: { rows: [row("one\ntwo\nthree")] },
        yours: { rows: [row("zero\none\ntwo\nthree")] },
        theirs: { rows: [] },
      },
      result: { rows: [] },
      decisions: [
        {
          kind: "picked",
          cause: "delete-modify",
          inUse: "theirs",
          path: ["rows", "[id:r]"],
          base: row("one\ntwo\nthree"),
          yours: row("zero\none\ntwo\nthree"),
          theirs: undefined,
        },
      ],
    });
    const rows = reviewDiffRows(prepareReviewDiff(rec, {}), MERGE_COLUMNS, all);
    const at = rows.findIndex(
      (r) => r.kind === "line" && text(r.cells[0]!) === "p: ",
    );
    expect(lines(rows.slice(at + 1, at + 5))).toEqual([
      "zero | · | ·",
      "one | · | ·",
      "two | · | ·",
      "three | · | ·",
    ]);
    // Only the line you added is yours.
    expect(rows.slice(at + 1, at + 5).map((r) => tints(r)[0])).toEqual([
      "mine",
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("a choice at an order pick reorders the list: the row picks inside keep their own state", () => {
    const rec = record({
      inputs: {
        base: { items: [{ id: "a", n: 1 }, { id: "b" }, { id: "c" }] },
        yours: { items: [{ id: "c" }, { id: "a", n: 2 }, { id: "b" }] },
        theirs: { items: [{ id: "b" }, { id: "a", n: 3 }, { id: "c" }] },
      },
      result: { items: [{ id: "b" }, { id: "a", n: 2 }, { id: "c" }] },
      decisions: [
        {
          kind: "picked",
          cause: "order",
          inUse: "yours",
          path: ["items"],
          base: ["id:a", "id:b", "id:c"],
          yours: ["id:c", "id:a", "id:b"],
          theirs: ["id:b", "id:a", "id:c"],
        },
        {
          kind: "picked",
          cause: "both-changed",
          inUse: "yours",
          path: ["items", "[id:a]"],
          base: { id: "a", n: 1 },
          yours: { id: "a", n: 2 },
          theirs: { id: "a", n: 3 },
        },
      ],
      // Use the update's, on the order.
    });
    const chosen = {
      ...rec,
      resolutions: [
        {
          path: ["items"],
          choice: "new-default" as const,
          at: "2026-12-19T00:00:00.000Z",
        },
      ],
    };
    const prepared = prepareReviewDiff(chosen, {});
    expect(prepared.counts).toEqual({ open: 1, chosen: 1, dropped: 0 });
    const rows = reviewDiffRows(prepared, MERGE_COLUMNS, auto);
    const heads = rows.flatMap((r) => (r.kind === "conflict" ? [r] : []));
    expect(
      heads.map((h) => [h.conflict.cause, h.conflict.inUse, h.conflict.chosen]),
    ).toEqual([
      ["order", "theirs", true],
      ["both-changed", "yours", false],
    ]);
    // The inner conflict ends with the outer one: one end rule, at the list's close.
    const ends = rows.flatMap((r, i) =>
      r.kind === "line" && r.conflictEnd ? [i] : [],
    );
    expect(ends).toEqual([rows.length - 1]);
    expect(lines(rows).at(-1)).toBe("] | ] | ]");
  });
});
