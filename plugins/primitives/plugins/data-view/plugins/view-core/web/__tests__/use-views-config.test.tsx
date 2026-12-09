import { symbol } from "@plugins/ui/plugins/icons/core";
import { useEffect } from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { SealContributions } from "@plugins/framework/plugins/web-sdk/core";
import type { ConfigDescriptor } from "@plugins/config_v2/core";
import type { VariantValue } from "@plugins/fields/plugins/variant/core";
import { useViewsConfig } from "../internal/use-views-config";
import type { ViewConfigRow, ViewSourceEntry, ViewTypeMeta } from "../../core";

// The engine reads rows off `useConfigResult(descriptor)` — the readiness-carrying
// read — and persists via `useSetConfig(descriptor)(key, value)`. Mock both:
// `useConfigResult` returns a fixed settled result (so the reconcile effect's JSON
// identity stays stable and the optimistic mirror is the source of truth for
// assertions), `useSetConfig` a spy. `configPending` flips it to the not-yet-known
// arm, which is what the loading tests exercise.
const setConfigSpy = vi.fn();
let configDoc: { views: unknown[] } = { views: [] };
let configPending = false;
let configFailure: Error | null = null;
// The committed layer ships no rows: every view is one the user made.
const NO_COMMITTED_ROWS = vi.hoisted(() => ({
  status: "ready" as const,
  data: { views: [] },
  refetch: async () => {},
}));
vi.mock("@plugins/config_v2/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useConfigResult: () =>
    configFailure !== null
      ? {
          status: "error",
          error: configFailure,
          refetch: async () => {},
        }
      : configPending
        ? {
            status: "loading",
            refetch: async () => {},
          }
        : {
            status: "ready",
            data: configDoc,
            refetch: async () => {},
          },
  useSetConfig: () => setConfigSpy,
  useCommittedConfigResult: () => NO_COMMITTED_ROWS,
}));

const viewIcon = symbol("view-list");

// Minimal view-type contributions so `buildInstanceFromRow` resolves each row.
const contributions = [
  { type: "table", title: "Table", icon: viewIcon },
  { type: "gallery", title: "Gallery", icon: viewIcon },
] as unknown as SealContributions<ViewTypeMeta>[];

// The implicit sole source — the single-source case every existing DataView is.
const singleSource: ViewSourceEntry<ViewTypeMeta>[] = [{ contributions }];

// A multi-source entry list (named sources) plus the implicit one.
const multiSource: ViewSourceEntry<ViewTypeMeta>[] = [
  { contributions },
  { id: "queue", title: "Queue", contributions },
];

const descriptorMap = new Map<string, ConfigDescriptor>([
  ["k", {} as ConfigDescriptor],
]);

beforeEach(() => {
  setConfigSpy.mockClear();
  configPending = false;
});

function renderViews(
  views: unknown[],
  entries: ViewSourceEntry<ViewTypeMeta>[] = singleSource,
) {
  configDoc = { views };
  return renderHook(() =>
    useViewsConfig<ViewTypeMeta>("k", descriptorMap, entries),
  );
}

function ids(result: { current: ReturnType<typeof useViewsConfig> }): string[] {
  return result.current.instances.map((i) => i.instance.id);
}

/** The last persisted `views` rows (flushed on unmount). */
function flushedRows(unmount: () => void): ViewConfigRow[] {
  unmount();
  const last = setConfigSpy.mock.calls.at(-1);
  expect(last?.[0]).toBe("views");
  return last?.[1] as ViewConfigRow[];
}

describe("useViewsConfig — array-order (no rank)", () => {
  it("renders rows in authored array order", () => {
    const { result } = renderViews([
      { id: "a", name: "A", view: { type: "table" } },
      { id: "b", name: "B", view: { type: "table" } },
      { id: "c", name: "C", view: { type: "table" } },
    ]);
    expect(ids(result)).toEqual(["a", "b", "c"]);
  });

  it("moveView moves a row down, before its new neighbour", () => {
    const { result } = renderViews([
      { id: "a", name: "A", view: { type: "table" } },
      { id: "b", name: "B", view: { type: "table" } },
      { id: "c", name: "C", view: { type: "table" } },
      { id: "d", name: "D", view: { type: "table" } },
    ]);
    // Move A before D → lands after C.
    act(() => result.current.moveView("a", { before: "d" }));
    expect(ids(result)).toEqual(["b", "c", "a", "d"]);
  });

  it("moveView moves a row up; before null is the end", () => {
    const { result } = renderViews([
      { id: "a", name: "A", view: { type: "table" } },
      { id: "b", name: "B", view: { type: "table" } },
      { id: "c", name: "C", view: { type: "table" } },
      { id: "d", name: "D", view: { type: "table" } },
    ]);
    act(() => result.current.moveView("d", { before: "b" }));
    expect(ids(result)).toEqual(["a", "d", "b", "c"]);
    act(() => result.current.moveView("a", { before: null }));
    expect(ids(result)).toEqual(["d", "b", "c", "a"]);
  });

  it("addView appends to the end", () => {
    const { result } = renderViews([
      { id: "a", name: "A", view: { type: "table" } },
    ]);
    let newIdReturned = "";
    act(() => {
      newIdReturned = result.current.addView("gallery");
    });
    const order = ids(result);
    expect(order).toHaveLength(2);
    expect(order[0]).toBe("a");
    expect(order[1]).toBe(newIdReturned);
  });

  it("duplicateView inserts the clone immediately after the source", () => {
    const { result } = renderViews([
      { id: "a", name: "A", view: { type: "table" } },
      { id: "b", name: "B", view: { type: "table" } },
      { id: "c", name: "C", view: { type: "table" } },
    ]);
    let cloneId = "";
    act(() => {
      cloneId = result.current.duplicateView("b");
    });
    const order = ids(result);
    // Clone lands directly after "b".
    expect(order).toEqual(["a", "b", cloneId, "c"]);
  });
});

describe("useViewsConfig — mergeView key omission (Part B)", () => {
  it("drops keys whose merged value is undefined instead of persisting them", () => {
    const { result } = renderViews([
      {
        id: "a",
        name: "A",
        view: { type: "table", sort: [{ fieldId: "x", direction: "asc" }] },
      },
    ]);
    // A host clears the sort by passing `sort: undefined`.
    act(() => {
      result.current.updateView(
        "a",
        { sort: undefined } as unknown as VariantValue,
        { merge: true },
      );
    });
    const view = result.current.viewFor("a");
    expect(view).toBeDefined();
    // The key is GONE — not persisted as `sort: []` / `sort: null` / `sort: undefined`.
    expect(view && "sort" in view).toBe(false);
    // Other keys survive the merge.
    expect(view?.type).toBe("table");
  });
});

describe("useViewsConfig — source preservation through every mutator", () => {
  const mixedRows = [
    { id: "q", name: "Queue", view: { type: "table" }, source: "queue" },
    { id: "a", name: "All", view: { type: "table" } },
  ];

  it("resolves sourceful rows through their entry and carries source on instances", () => {
    const { result } = renderViews(mixedRows, multiSource);
    expect(ids(result)).toEqual(["q", "a"]);
    expect(result.current.instances[0]!.instance.source).toBe("queue");
    expect("source" in result.current.instances[1]!.instance).toBe(false);
  });

  it("renameView preserves source AND leaves source-less rows bare on write", () => {
    const { result, unmount } = renderViews(mixedRows, multiSource);
    act(() => {
      result.current.renameView("q", "Q2");
      result.current.renameView("a", "A2");
    });
    const rows = flushedRows(unmount);
    expect(rows[0]!.source).toBe("queue");
    // Byte-identity: the source-less row must not gain a `source` key.
    expect("source" in rows[1]!).toBe(false);
  });

  it("moveView preserves source", () => {
    const { result, unmount } = renderViews(mixedRows, multiSource);
    act(() => result.current.moveView("q", { before: null }));
    const rows = flushedRows(unmount);
    expect(rows.map((r) => r.id)).toEqual(["a", "q"]);
    expect(rows[1]!.source).toBe("queue");
    expect("source" in rows[0]!).toBe(false);
  });

  it("deleteView keeps the surviving row's source intact", () => {
    const { result, unmount } = renderViews(mixedRows, multiSource);
    act(() => result.current.deleteView("a"));
    const rows = flushedRows(unmount);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.source).toBe("queue");
  });

  it("duplicateView copies source explicitly (and stays bare for bare rows)", () => {
    const { result, unmount } = renderViews(mixedRows, multiSource);
    act(() => {
      result.current.duplicateView("q");
      result.current.duplicateView("a");
    });
    const rows = flushedRows(unmount);
    expect(rows).toHaveLength(4);
    expect(rows[1]!.source).toBe("queue"); // clone of q
    expect("source" in rows[3]!).toBe(false); // clone of a
  });

  it("updateView (merge) preserves source", () => {
    const { result, unmount } = renderViews(mixedRows, multiSource);
    act(() => {
      result.current.updateView(
        "q",
        {
          sort: [{ fieldId: "x", direction: "asc" }],
        } as unknown as VariantValue,
        { merge: true },
      );
    });
    const rows = flushedRows(unmount);
    expect(rows[0]!.source).toBe("queue");
  });

  it("addView(type, sourceId) stamps source on the seed row; without sourceId it stays bare", () => {
    const { result, unmount } = renderViews([], multiSource);
    let sourcefulId = "";
    let bareId = "";
    act(() => {
      sourcefulId = result.current.addView("table", "queue");
    });
    act(() => {
      bareId = result.current.addView("gallery");
    });
    const rows = flushedRows(unmount);
    expect(rows.map((r) => r.id)).toEqual([sourcefulId, bareId]);
    expect(rows[0]!.source).toBe("queue");
    expect(rows[0]!.name).toBe("Table"); // seed title from the source's contributions
    expect("source" in rows[1]!).toBe(false);
  });

  it("addView() takes the default source and its first usable type", () => {
    const { result, unmount } = renderViews([], multiSource);
    let id = "";
    act(() => {
      id = result.current.addView();
    });
    const rows = flushedRows(unmount);
    expect(rows.map((r) => r.id)).toEqual([id]);
    // The implicit source is the default: no `source` stamped, first type.
    expect((rows[0]!.view as { type: string }).type).toBe("table");
    expect("source" in rows[0]!).toBe(false);
    // No filter: a blank view.
    expect("filter" in (rows[0]!.view as object)).toBe(false);
  });

  it("setViewSource keeps a type the new source offers, coerces one it lacks, and drops what names the old source's fields", () => {
    const galleryOnly = [
      { type: "gallery", title: "Gallery", icon: viewIcon },
    ] as unknown as SealContributions<ViewTypeMeta>[];
    const entries: ViewSourceEntry<ViewTypeMeta>[] = [
      { contributions },
      { id: "queue", title: "Queue", contributions },
      { id: "history", title: "History", contributions: galleryOnly },
    ];
    const { result, unmount } = renderViews(
      [
        {
          id: "t",
          name: "T",
          view: {
            type: "table",
            sort: [{ fieldId: "old", direction: "asc" }],
            filter: {
              kind: "group",
              id: "root",
              conjunction: "and",
              children: [],
            },
          },
        },
        { id: "g", name: "G", view: { type: "gallery", groupBy: "old" } },
      ],
      entries,
    );
    act(() => result.current.setViewSource("t", "queue"));
    expect(() => result.current.setViewSource("t", "nope")).toThrow();
    // Moved: the type kept (queue offers table), the old source's rules gone.
    expect(result.current.viewFor("t")).toEqual({ type: "table" });
    act(() => result.current.setViewSource("g", "history"));
    act(() => result.current.setViewSource("t", "history"));
    const rows = flushedRows(unmount);
    expect(
      rows.map((r) => [r.id, r.source, (r.view as { type: string }).type]),
    ).toEqual([
      ["t", "history", "gallery"],
      ["g", "history", "gallery"],
    ]);
  });
});

describe("useViewsConfig — loading is not empty", () => {
  it("reports ready:false while the config document is unknown", () => {
    configPending = true;
    configDoc = { views: [] };
    const { result } = renderHook(() =>
      useViewsConfig<ViewTypeMeta>("k", descriptorMap, singleSource),
    );
    // Zero instances AND not ready: the host must render a loading state, not
    // "No views configured" — the two are indistinguishable from the row list
    // alone, which is exactly the bug this flag exists to prevent.
    expect(result.current.ready).toBe(false);
    expect(result.current.instances).toEqual([]);
  });

  it("reports a failure (not endless loading) when the document cannot load", () => {
    configFailure = new Error("boom");
    try {
      const { result } = renderHook(() =>
        useViewsConfig<ViewTypeMeta>("k", descriptorMap, singleSource),
      );
      expect(result.current.ready).toBe(false);
      expect(result.current.failure?.error).toBe(configFailure);
    } finally {
      configFailure = null;
    }
  });

  it("never commits ready with the rows of the config before (the first known config)", () => {
    configPending = true;
    configDoc = { views: [{ id: "a", name: "A", view: { type: "table" } }] };
    // What each COMMITTED render showed — a render React discards before
    // committing never reaches the screen, so only effects see the truth.
    const committed: { ready: boolean; ids: string[] }[] = [];
    const { rerender } = renderHook(() => {
      const handle = useViewsConfig<ViewTypeMeta>(
        "k",
        descriptorMap,
        singleSource,
      );
      useEffect(() => {
        committed.push({
          ready: handle.ready,
          ids: handle.instances.map((i) => i.instance.id),
        });
      });
      return handle;
    });
    configPending = false;
    rerender();
    expect(committed).toEqual([
      { ready: false, ids: [] },
      { ready: true, ids: ["a"] },
    ]);
  });

  it("reports ready:true for a settled, genuinely empty config", () => {
    const { result } = renderViews([]);
    expect(result.current.ready).toBe(true);
    expect(result.current.instances).toEqual([]);
  });

  it("reports ready:true once rows have arrived", () => {
    const { result } = renderViews([
      { id: "a", name: "A", view: { type: "table" } },
    ]);
    expect(result.current.ready).toBe(true);
    expect(ids(result)).toEqual(["a"]);
  });
});
