/**
 * An open fold row's leaving members (`useFoldMembers`): a member that left
 * the group is drawn folding away — until the list draws it again elsewhere,
 * in any later commit (report-1797369717-ocsq8d: two copies of one row were
 * two focus stops of one key).
 */
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { DataViewRowEntry } from "@plugins/primitives/plugins/data-view/web";
import { useFoldMembers } from "../components/fold-members";

type Entry = DataViewRowEntry<unknown>;
const entry = (key: string) => ({ key, row: { id: key } }) as unknown as Entry;
const keys = (drawn: readonly Entry[]) => drawn.map((e) => e.key);
const NONE: ReadonlySet<string> = new Set();

function mount() {
  return renderHook(
    (p: { members: Entry[]; listedElsewhere: ReadonlySet<string> }) =>
      useFoldMembers(p.members, {
        open: true,
        query: "q",
        listedElsewhere: p.listedElsewhere,
      }),
    {
      initialProps: {
        members: [entry("a"), entry("b"), entry("c")],
        listedElsewhere: NONE,
      },
    },
  );
}

describe("useFoldMembers", () => {
  it("a member leaving folds away in its place", () => {
    const { result, rerender } = mount();
    rerender({ members: [entry("a"), entry("c")], listedElsewhere: NONE });
    expect(keys(result.current.drawn)).toEqual(["a", "b", "c"]);
    expect(result.current.leaving("b")).toBe(true);
  });

  it("a leaver drawn elsewhere a commit later stops drawing here", () => {
    const { result, rerender } = mount();
    const members = [entry("a"), entry("c")];
    rerender({ members, listedElsewhere: NONE });
    expect(keys(result.current.drawn)).toEqual(["a", "b", "c"]);
    // The members unchanged: only where else the list draws rows moved.
    rerender({ members, listedElsewhere: new Set(["b"]) });
    expect(keys(result.current.drawn)).toEqual(["a", "c"]);
    expect(result.current.leaving("b")).toBe(false);
  });

  it("a leaver drawn elsewhere hands its place to the leaver after it", () => {
    const { result, rerender } = mount();
    // b leaves, then c leaves while b still folds (anchored after b).
    rerender({ members: [entry("a"), entry("c")], listedElsewhere: NONE });
    const members = [entry("a")];
    rerender({ members, listedElsewhere: NONE });
    expect(keys(result.current.drawn)).toEqual(["a", "b", "c"]);
    rerender({ members, listedElsewhere: new Set(["b"]) });
    expect(keys(result.current.drawn)).toEqual(["a", "c"]);
    expect(result.current.leaving("c")).toBe(true);
  });
});
