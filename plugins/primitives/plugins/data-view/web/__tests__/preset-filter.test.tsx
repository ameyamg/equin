import { useCallback, useMemo, useState } from "react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VariantValue } from "@plugins/fields/plugins/variant/core";
import type { DataViewId } from "../../core";
import { fakeViewGetter } from "@plugins/primitives/plugins/data-view/plugins/view-core/web/testing";
import { useDataViewModel } from "../internal/use-data-view-model";

// A preset view's own filter is what the view IS, on a surface without
// drafts too, where every edit lands on the saved row: the filter it was
// declared with (view-core's `presetViewFor` — the committed row) is no
// narrowing, a rule added past it is, and resetting goes back to it — never
// to no filter. A view the user made was declared with nothing.
vi.mock(
  "@plugins/primitives/plugins/data-view/plugins/view-core/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useViewModel: () => useFakeCore(),
  }),
);
const noToast = () => {};
vi.mock("@plugins/shell/plugins/notifications/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useToast: () => noToast,
}));

const NEEDS_YOU = {
  kind: "group",
  id: "f-inbox",
  conjunction: "and",
  children: [
    {
      kind: "rule",
      id: "r-inbox",
      fieldId: "tab",
      operatorId: "is",
      value: "needs",
    },
  ],
};
const INBOX: VariantValue = { type: "list", filter: NEEDS_YOU };

let initialViews: Record<string, VariantValue> = {};
/** The committed rows (`presetViewFor`), or `null`: not known yet. */
let committed: Record<string, VariantValue> | null = null;

const NO_VARIANTS = new Map<string, never>();
const NOT_DIRTY = fakeViewGetter(() => false);
const ACTIONS = {
  sources: [],
  setViewSource: () => {},
  variantsFor: fakeViewGetter(() => NO_VARIANTS),
  addView: () => {},
  renameView: () => {},
  setViewIcon: () => {},
  duplicateView: () => {},
  deleteView: () => {},
  reorderView: () => {},
  updateView: () => {},
};

function useFakeCore() {
  // No drafts: a write is the saved row.
  const [views, setViews] = useState(initialViews);
  const viewFor = useCallback(
    (id: string): VariantValue | undefined => views[id],
    [views],
  );
  const updateView = useCallback(
    (id: string, patch: VariantValue) =>
      setViews((prev) => {
        const next = { ...prev[id]!, ...patch } as Record<string, unknown>;
        for (const k of Object.keys(next)) {
          if (next[k] === undefined) delete next[k];
        }
        return { ...prev, [id]: next as VariantValue };
      }),
    [],
  );
  const known = committed;
  const presetViewFor = useMemo(
    () =>
      known === null
        ? null
        : (id: string): VariantValue | undefined => known[id],
    [known],
  );
  return useMemo(
    () => ({
      ready: true,
      failure: null,
      instances: [],
      activeId: "inbox",
      setActiveView: () => {},
      viewFor,
      savedViewFor: viewFor,
      presetViewFor,
      dirtyFor: NOT_DIRTY,
      drafts: null,
      updateView,
      actions: ACTIONS,
    }),
    [viewFor, presetViewFor, updateView],
  );
}

function renderModel() {
  return renderHook(() => {
    const model = useDataViewModel(
      "test.preset-filter" as DataViewId,
      [],
      undefined,
    );
    if (!model.ready) throw new Error("fake core is always ready");
    return model;
  });
}

function withRule(filter: typeof NEEDS_YOU) {
  return {
    ...filter,
    children: [
      ...filter.children,
      {
        kind: "rule",
        id: "r-added",
        fieldId: "title",
        operatorId: "contains",
        value: "zzz",
      },
    ],
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  initialViews = {
    inbox: INBOX,
    mine: { type: "list" },
  };
  committed = { inbox: INBOX };
});

describe("a preset view's filter, without drafts", () => {
  it("is no narrowing as declared, and one once a rule is added", () => {
    const { result } = renderModel();
    expect(result.current.filterAsPresetFor("inbox")).toBe(true);

    act(() =>
      result.current.setFilter(
        "inbox",
        withRule(NEEDS_YOU) as Parameters<typeof result.current.setFilter>[1],
      ),
    );
    expect(result.current.filterAsPresetFor("inbox")).toBe(false);
  });

  it("resets to the declared filter, not to none", () => {
    const { result } = renderModel();
    act(() =>
      result.current.setFilter(
        "inbox",
        withRule(NEEDS_YOU) as Parameters<typeof result.current.setFilter>[1],
      ),
    );
    act(() => result.current.resetFilter("inbox"));
    expect(result.current.stateFor("inbox").filter).toEqual(NEEDS_YOU);
    expect(result.current.filterAsPresetFor("inbox")).toBe(true);
  });

  it("a cleared preset filter is a change from the preset", () => {
    const { result } = renderModel();
    act(() => result.current.setFilter("inbox", null));
    expect(result.current.filterAsPresetFor("inbox")).toBe(false);
  });

  it("is not known while the committed rows are not", () => {
    committed = null;
    const { result } = renderModel();
    expect(result.current.filterAsPresetFor("inbox")).toBeNull();
    expect(() => result.current.resetFilter("inbox")).toThrow(
      /preset is known/,
    );
  });
});

describe("a view the user made", () => {
  it("narrows with any filter, and resets to none", () => {
    const { result } = renderModel();
    expect(result.current.filterAsPresetFor("mine")).toBe(true);
    act(() =>
      result.current.setFilter(
        "mine",
        NEEDS_YOU as Parameters<typeof result.current.setFilter>[1],
      ),
    );
    expect(result.current.filterAsPresetFor("mine")).toBe(false);
    act(() => result.current.resetFilter("mine"));
    expect(result.current.stateFor("mine").filter).toBeNull();
    expect(result.current.filterAsPresetFor("mine")).toBe(true);
  });
});
