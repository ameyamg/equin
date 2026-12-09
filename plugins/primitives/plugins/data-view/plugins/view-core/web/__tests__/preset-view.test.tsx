import { symbol } from "@plugins/ui/plugins/icons/core";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SealContributions } from "@plugins/framework/plugins/web-sdk/core";
import type { ConfigDescriptor } from "@plugins/config_v2/core";
import type { VariantValue } from "@plugins/fields/plugins/variant/core";
import { useViewModel } from "../internal/use-view-model";
import type { ViewSourceEntry, ViewTypeMeta } from "../../core";

// What a view was DECLARED as (`presetViewFor`): on a surface without drafts
// every edit lands on the saved row, so only the committed document (the
// repo's rows, no user layer) can still say it.
const INBOX = { type: "map", filter: { tag: "needs" } } as VariantValue;
const state = vi.hoisted(() => ({
  configDoc: { views: [] as unknown[] },
  committed: {
    status: "ready",
    data: { views: [] as unknown[] },
    refetch: async () => {},
  } as {
    status: string;
    data?: { views: unknown[] };
    refetch: () => Promise<void>;
  },
}));
vi.mock("@plugins/config_v2/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useConfigResult: () => ({
    status: "ready",
    data: state.configDoc,
    refetch: async () => {},
  }),
  useSetConfig: () => () => {},
  useCommittedConfigResult: () => state.committed,
}));

const viewIcon = symbol("view-list");
const contributions = [
  { type: "map", title: "Map", icon: viewIcon },
] as unknown as SealContributions<ViewTypeMeta>[];
const entries: ViewSourceEntry<ViewTypeMeta>[] = [
  { contributions },
  { id: "other", contributions },
];
const descriptorMap = {
  get: () => ({}) as ConfigDescriptor,
} as unknown as Map<string, ConfigDescriptor>;

let keySeq = 0;
function render() {
  return renderHook(() =>
    useViewModel<ViewTypeMeta>(
      `preset-view-${++keySeq}`,
      descriptorMap,
      entries,
      undefined,
    ),
  );
}

beforeEach(() => {
  state.configDoc = {
    views: [
      { id: "inbox", name: "Inbox", view: INBOX },
      { id: "mine", name: "Mine", view: { type: "map" } },
    ],
  };
  state.committed = {
    status: "ready",
    data: { views: [{ id: "inbox", name: "Inbox", view: INBOX }] },
    refetch: async () => {},
  };
});

describe("useViewModel — presetViewFor", () => {
  it("is the committed row's view, whatever the user wrote over the row", () => {
    const { result } = render();
    act(() =>
      result.current.updateView("inbox", { filter: { tag: "x" } } as never, {
        merge: true,
      }),
    );
    expect(result.current.viewFor("inbox")).toMatchObject({
      filter: { tag: "x" },
    });
    expect(result.current.presetViewFor?.("inbox")).toBe(INBOX);
  });

  it("is nothing for a view the repo does not ship", () => {
    const { result } = render();
    expect(result.current.presetViewFor).not.toBeNull();
    expect(result.current.presetViewFor?.("mine")).toBeUndefined();
  });

  it("is nothing once the view moved to another source", () => {
    const { result } = render();
    act(() => result.current.actions.setViewSource("inbox", "other"));
    expect(result.current.presetViewFor?.("inbox")).toBeUndefined();
  });

  it("is not known while the committed document is not", () => {
    state.committed = { status: "loading", refetch: async () => {} };
    const { result } = render();
    expect(result.current.presetViewFor).toBeNull();
  });
});
