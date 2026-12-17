/**
 * An open fold row's leaving members (`useFoldMembers`): a member that left
 * the group is drawn folding away — until the list draws it again elsewhere,
 * in any later commit (report-1797369717-ocsq8d: two copies of one row were
 * two focus stops of one key).
 */
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { DataViewRowEntry } from "@plugins/primitives/plugins/data-view/web";
import {
  listedEntries,
  type DataViewSection,
  type ListedEntries,
} from "@plugins/primitives/plugins/data-view/core";
import { useFoldMembers } from "../components/fold-members";

type Entry = DataViewRowEntry<unknown>;
const entry = (key: string) => ({ key, row: { id: key } }) as unknown as Entry;
const keys = (drawn: readonly Entry[]) => drawn.map((e) => e.key);
/** The list drawing `drawn` as rows elsewhere. */
const listedOf = (...drawn: string[]): ListedEntries =>
  listedEntries([
    {
      key: null,
      count: { kind: "exact", n: drawn.length },
      entries: drawn.map(entry),
    } as DataViewSection<unknown>,
  ]);
const NONE = listedOf();

function mount() {
  return renderHook(
    (p: { members: Entry[]; listed: ListedEntries }) =>
      useFoldMembers(p.members, {
        open: true,
        query: "q",
        listed: p.listed,
      }),
    {
      initialProps: {
        members: [entry("a"), entry("b"), entry("c")],
        listed: NONE,
      },
    },
  );
}

describe("useFoldMembers", () => {
  it("a member leaving folds away in its place", () => {
    const { result, rerender } = mount();
    rerender({ members: [entry("a"), entry("c")], listed: NONE });
    expect(keys(result.current.drawn)).toEqual(["a", "b", "c"]);
    expect(result.current.leaving("b")).toBe(true);
  });

  it("a leaver drawn elsewhere a commit later stops drawing here", () => {
    const { result, rerender } = mount();
    const members = [entry("a"), entry("c")];
    rerender({ members, listed: NONE });
    expect(keys(result.current.drawn)).toEqual(["a", "b", "c"]);
    // The members unchanged: only where else the list draws rows moved.
    rerender({ members, listed: listedOf("b") });
    expect(keys(result.current.drawn)).toEqual(["a", "c"]);
    expect(result.current.leaving("b")).toBe(false);
  });

  it("a leaver drawn elsewhere hands its place to the leaver after it", () => {
    const { result, rerender } = mount();
    // b leaves, then c leaves while b still folds (anchored after b).
    rerender({ members: [entry("a"), entry("c")], listed: NONE });
    const members = [entry("a")];
    rerender({ members, listed: NONE });
    expect(keys(result.current.drawn)).toEqual(["a", "b", "c"]);
    rerender({ members, listed: listedOf("b") });
    expect(keys(result.current.drawn)).toEqual(["a", "c"]);
    expect(result.current.leaving("c")).toBe(true);
  });

  it("a leaver whose attached row is drawn elsewhere stops drawing that row", () => {
    const parent = {
      ...entry("b"),
      children: [entry("b1"), entry("b2")],
    } as Entry;
    const { result, rerender } = renderHook(
      (p: { members: Entry[]; listed: ListedEntries }) =>
        useFoldMembers(p.members, { open: true, query: "q", listed: p.listed }),
      { initialProps: { members: [entry("a"), parent], listed: NONE } },
    );
    rerender({ members: [entry("a")], listed: NONE });
    expect(keys(result.current.drawn)).toEqual(["a", "b"]);
    rerender({ members: [entry("a")], listed: listedOf("b1") });
    const held = result.current.drawn.find((e) => e.key === "b")!;
    expect(held.children!.map((c) => c.key)).toEqual(["b2"]);
  });
});
