import { describe, expect, test } from "bun:test";
import type { JsonValue } from "../types";
import { deepMerge, pairRows } from "./deep-merge";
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
    expect(out.reasons).toEqual([]);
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
        kind: "yours-won",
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
          kind: "yours-won",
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
        kind: "yours-won",
        path: ["items", "[label:Views]", "collapsed"],
        base: false,
        yours: true,
        theirs: null,
      },
    ]);
  });
});
