import { describe, expect, test } from "bun:test";
import type { JsonValue } from "../types";
import { deepMerge, pairRows, threeWay } from "./deep-merge";
import tasksDecisions from "./tasks-decisions.fixture.json";
import { chainDecisions } from "./merge-chain";
import {
  valueAtMergePath,
  withListOrder,
  withValueAtMergePath,
} from "./placement";

const VIEWS = [
  "apps.jukebox.library:view-month",
  "apps.jukebox.library:view-forgotten",
  "apps.jukebox.library:view-recent",
];
const header = (extra: Record<string, JsonValue>, items: string[]) => ({
  type: "header",
  label: "Views",
  collapsed: false,
  items,
  ...extra,
});
const sidebar = (views: JsonValue) => ({
  items: ["apps.jukebox.listen:listen", views, "apps.jukebox.library:tags"],
});

// The merge of main's jukebox sidebar on 2026-12-18 (the record
// gens/02748d39e092a1ff/apps/jukebox/shell/sidebar.merge.jsonc, trimmed): the
// layout editor had stamped an `id` on the user's Views header, the update
// inserted view-dead at its top.
describe("a row one side gave an id is still the row the other side keys by label", () => {
  const base = sidebar(header({}, VIEWS));
  const yours = sidebar(header({ id: "0fb28546" }, VIEWS));
  const theirs = sidebar(
    header({}, ["apps.jukebox.library:view-dead", ...VIEWS]),
  );

  test("both the user's id and the update's new item survive", () => {
    const out = deepMerge(base, yours, theirs);
    expect(out.decisions).toEqual([]);
    expect(out.merged).toEqual(
      sidebar(
        header({ id: "0fb28546" }, [
          "apps.jukebox.library:view-dead",
          ...VIEWS,
        ]),
      ),
    );
  });

  test("the same key changed on both sides is still the user's", () => {
    const out = deepMerge(
      base,
      sidebar(header({ id: "0fb28546", collapsed: true }, VIEWS)),
      sidebar({ ...header({}, VIEWS), label: "Views", collapsed: null }),
    );
    expect(out.decisions).toEqual([
      {
        kind: "picked",
        cause: "both-changed",
        inUse: "yours",
        path: ["items", "[label:Views]", "collapsed"],
        base: false,
        yours: true,
        theirs: null,
      },
    ]);
  });

  test("a merge path by label names the id-stamped row on every side", () => {
    const path = ["items", "[label:Views]", "collapsed"];
    expect(valueAtMergePath(yours, path)).toBe(false);
    expect(valueAtMergePath(base, path)).toBe(false);
  });

  test("a placement names the merged rows by their own keys", () => {
    const out = deepMerge(
      { items: [header({}, VIEWS), "x"] },
      { items: ["x", header({ id: "h" }, VIEWS)] },
      { items: [header({}, VIEWS), "n", "x"] },
    );
    expect(out.placements).toEqual([
      { path: ["items"], order: ["s:x", "id:h", "s:n"], movable: ["s:n"] },
    ]);
    const doc = out.merged as { [key: string]: JsonValue };
    expect(withListOrder(doc, ["items"], ["s:n", "s:x", "id:h"]).items).toEqual(
      ["n", "x", header({ id: "h" }, VIEWS)],
    );
  });
});

describe("pairRows", () => {
  test("rows with different ids are different rows, even with one label", () => {
    const paired = pairRows([
      [{ id: "a", label: "V" }],
      [{ id: "b", label: "V" }],
    ]);
    expect(paired?.map((m) => [...m.keys()])).toEqual([["id:a"], ["id:b"]]);
  });

  test("a label-only row matching two ids of another side cannot be paired", () => {
    expect(
      pairRows([
        [{ label: "V" }],
        [
          { id: "a", label: "V" },
          { id: "b", label: "V" },
        ],
      ]),
    ).toBeNull();
  });

  test("two sides giving the same label-keyed row different ids cannot be paired", () => {
    expect(
      pairRows([
        [{ label: "V" }],
        [{ id: "a", label: "V" }],
        [{ id: "b", label: "V" }],
      ]),
    ).toBeNull();
  });

  test("a key twice on one side cannot be paired", () => {
    expect(pairRows([["a", "a"]])).toBeNull();
  });
});

describe("a merge path on a list edited since the merge", () => {
  const path = ["items", "[label:Views]", "items"];
  const edited = {
    items: [header({ id: "u" }, VIEWS), header({ id: "v" }, [])],
  };
  test("a read names no row when several now carry its key", () => {
    expect(valueAtMergePath(edited, path)).toBeUndefined();
  });
  test("a write there is refused", () => {
    expect(() => withValueAtMergePath(edited, path, [])).toThrow(
      /several rows carry label:Views/,
    );
  });
});

describe("a chain spells a row by the key every state of it carries", () => {
  test("an origin header that gained an id between two updates", () => {
    const b0 = sidebar(header({}, VIEWS));
    const y0 = sidebar(header({ collapsed: true }, VIEWS));
    const t2 = sidebar(header({ id: "o", collapsed: null }, VIEWS));
    // Merge 2 paired over (t1, result1, t2), all carrying id "o".
    const chained = chainDecisions(
      { decisions: [], inputs: { base: b0, yours: y0, theirs: t2 } } as never,
      [
        {
          kind: "picked",
          cause: "both-changed",
          inUse: "yours",
          path: ["items", "[id:o]", "collapsed"],
          base: false,
          yours: true,
          theirs: null,
        },
      ],
      t2,
    );
    expect(chained).toEqual([
      {
        kind: "picked",
        cause: "both-changed",
        inUse: "yours",
        path: ["items", "[label:Views]", "collapsed"],
        base: false,
        yours: true,
        theirs: null,
      },
    ]);
  });
});

describe("what the merge cannot decide is a provisional pick, never a conflict", () => {
  test("delete-modify: the update's removal is in use, your edit is recorded", () => {
    const base = {
      rows: [
        { id: "a", n: 1 },
        { id: "b", n: 1 },
      ],
    };
    const yours = {
      rows: [
        { id: "a", n: 2 },
        { id: "b", n: 1 },
      ],
    };
    const theirs = { rows: [{ id: "b", n: 1 }] };
    const out = deepMerge(base, yours, theirs);
    expect(out.merged).toEqual({ rows: [{ id: "b", n: 1 }] });
    expect(out.decisions).toEqual([
      {
        kind: "picked",
        cause: "delete-modify",
        path: ["rows", "[id:a]"],
        inUse: "theirs",
        base: { id: "a", n: 1 },
        yours: { id: "a", n: 2 },
        theirs: undefined,
      },
    ]);
  });

  test("order: your order is in use; non-clashing moves combine as both", () => {
    const ids = (xs: string[]) => xs.map((id) => ({ id }));
    const out = deepMerge(
      { l: ids(["a", "b", "c", "d", "e", "f"]) },
      { l: ids(["b", "a", "c", "d", "e", "f"]) },
      { l: ids(["a", "b", "c", "d", "f", "e"]) },
    );
    expect(out.merged).toEqual({ l: ids(["b", "a", "c", "d", "e", "f"]) });
    expect(out.decisions).toEqual([
      {
        kind: "picked",
        cause: "order",
        path: ["l"],
        inUse: "yours",
        base: ["id:a", "id:b", "id:c", "id:d", "id:e", "id:f"],
        yours: ["id:b", "id:a", "id:c", "id:d", "id:e", "id:f"],
        theirs: ["id:a", "id:b", "id:c", "id:d", "id:f", "id:e"],
        both: ["id:b", "id:a", "id:c", "id:d", "id:f", "id:e"],
      },
    ]);
  });

  test("unkeyed-list: your list is in use; a clash has no both", () => {
    const out = deepMerge(
      { l: [{ n: "x" }] },
      { l: [{ n: "x" }, { n: "mine" }] },
      { l: [{ n: "theirs" }] },
    );
    expect(out.merged).toEqual({ l: [{ n: "x" }, { n: "mine" }] });
    expect(out.decisions).toEqual([
      {
        kind: "picked",
        cause: "unkeyed-list",
        path: ["l"],
        inUse: "yours",
        base: [{ n: "x" }],
        yours: [{ n: "x" }, { n: "mine" }],
        theirs: [{ n: "theirs" }],
      },
    ]);
  });

  test("both-changed text: lines changed apart combine as both; yours stays in use", () => {
    const out = deepMerge(
      { p: "one\ntwo\nthree" },
      { p: "ONE\ntwo\nthree" },
      { p: "one\ntwo\nTHREE" },
    );
    expect(out.merged).toEqual({ p: "ONE\ntwo\nthree" });
    expect(out.decisions).toEqual([
      {
        kind: "picked",
        cause: "both-changed",
        path: ["p"],
        inUse: "yours",
        base: "one\ntwo\nthree",
        yours: "ONE\ntwo\nthree",
        theirs: "one\ntwo\nTHREE",
        both: "ONE\ntwo\nTHREE",
      },
    ]);
    // The same line changed on both sides: no both.
    const clash = deepMerge({ p: "a" }, { p: "b" }, { p: "c" });
    expect(clash.decisions[0]).not.toHaveProperty("both");
  });

  test("an object whose keys a save reordered is unchanged", () => {
    const out = deepMerge(
      { rows: [{ id: "a", x: 1, y: 2 }] },
      { rows: [{ id: "a", y: 2, x: 1 }] },
      { rows: [] },
    );
    expect(out.merged).toEqual({ rows: [] });
    expect(out.decisions).toEqual([]);
  });

  // Main's tasks.decisions inbox on 2026-12-19 (gens/e3fba3cf81473f14): the
  // user's only change is a `properties` list on the needs view (and a save
  // that moved `source` after `view` in every row); the update removed the
  // needs, sent and fyi views and added inbox and answered.
  test("main's tasks.decisions inbox merges, the edited needs view a pick", () => {
    const { base, yours, theirs } = tasksDecisions as unknown as Record<
      "base" | "yours" | "theirs",
      { views: { id: string; view: Record<string, JsonValue> }[] }
    >;
    const out = deepMerge(
      base as unknown as JsonValue,
      yours as unknown as JsonValue,
      theirs as unknown as JsonValue,
    );
    expect(out.merged).toEqual(theirs as unknown as JsonValue);
    expect(
      out.decisions.map((d) => [d.kind, "cause" in d ? d.cause : null, d.path]),
    ).toEqual([["picked", "delete-modify", ["views", "[id:needs]"]]]);
    const [needs] = out.decisions;
    expect(needs).toMatchObject({
      inUse: "theirs",
      yours: yours.views.find((v) => v.id === "needs"),
      theirs: undefined,
    });
  });
});

describe("Use both never takes a row twice", () => {
  test("one row both sides inserted at different places has no both", () => {
    const out = deepMerge(
      { l: [{ n: 1 }, { n: 2 }, { n: 3 }] },
      { l: [{ n: 1 }, { n: "N" }, { n: 2 }, { n: 3 }] },
      { l: [{ n: 1 }, { n: 2 }, { n: "N" }, { n: 3 }] },
    );
    expect(out.decisions).toHaveLength(1);
    expect(out.decisions[0]).not.toHaveProperty("both");
  });
});

describe("threeWay", () => {
  const same = (a: string, b: string) => a === b;
  test("insertions at different places both land", () => {
    expect(
      threeWay(["a", "b"], ["x", "a", "b"], ["a", "b", "y"], same),
    ).toEqual(["x", "a", "b", "y"]);
  });
  test("the same change on both sides is taken once", () => {
    expect(threeWay(["a"], ["b"], ["b"], same)).toEqual(["b"]);
  });
  test("different changes to one stretch clash", () => {
    expect(threeWay(["a"], ["b"], ["c"], same)).toBeNull();
  });
  test("a deletion beside an edit elsewhere", () => {
    expect(
      threeWay(
        ["a", "b", "c", "d"],
        ["a", "c", "d"],
        ["a", "b", "c", "D"],
        same,
      ),
    ).toEqual(["a", "c", "D"]);
  });
  test("changes touching adjacent items clash", () => {
    expect(
      threeWay(["a", "b", "c"], ["a", "c"], ["a", "b", "C"], same),
    ).toBeNull();
  });
});
