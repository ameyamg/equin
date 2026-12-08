/**
 * `useProgressFor` reads the phase from the row when the row carries its
 * exposed slice (`$columns`) — no read of its own — and by id otherwise,
 * including a row whose list does not fold the exposure (its `$columns`
 * carry other slices only: a slice is on a row exactly when its list folds
 * it).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const state = vi.hoisted(() => ({
  reads: [] as { key: string; id: unknown }[],
}));

vi.mock("@plugins/network/plugins/live/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // Every point read is recorded; a non-null id answers one found row.
  useLive: (collection: { key: string }, query: { id: string | null }) => {
    state.reads.push({ key: collection.key, id: query.id });
    return query.id === null
      ? { status: "loading", refetch: () => Promise.resolve() }
      : {
          status: "ready",
          found: true,
          row: { conversationId: query.id, phase: "design" },
          refetch: () => Promise.resolve(),
        };
  },
}));

import { useProgressFor } from "../internal/use-progress";
import { conversationProgressColumns } from "../../core";

const SLICE = conversationProgressColumns.name;

afterEach(() => {
  state.reads.length = 0;
});

describe("useProgressFor", () => {
  it("reads a row carrying the slice from the row, subscribing nothing", () => {
    const { result } = renderHook(() =>
      useProgressFor({
        id: "c1",
        $columns: { [SLICE]: { phase: "implementation", classified: true } },
      }),
    );
    expect(result.current).toMatchObject({
      status: "ready",
      data: "implementation",
    });
    expect(state.reads).not.toContainEqual(
      expect.objectContaining({ id: "c1" }),
    );
    expect(state.reads.every((r) => r.id === null)).toBe(true);
  });

  it("reads 'none classified yet' from the row's presence, not the default", () => {
    const { result } = renderHook(() =>
      useProgressFor({
        id: "c1",
        $columns: { [SLICE]: { phase: "research", classified: false } },
      }),
    );
    expect(result.current).toMatchObject({ status: "ready", data: null });
  });

  it("reads a conversation held outside a list by its id", () => {
    const { result } = renderHook(() => useProgressFor({ id: "c2" }));
    expect(state.reads).toContainEqual({
      key: "conversation-progress",
      id: "c2",
    });
    expect(result.current).toMatchObject({ status: "ready", data: "design" });
  });

  it("reads a row whose list does not fold the exposure by its id", () => {
    const { result } = renderHook(() =>
      useProgressFor({ id: "c3", $columns: { other_slice: {} } }),
    );
    expect(state.reads).toContainEqual({
      key: "conversation-progress",
      id: "c3",
    });
    expect(result.current).toMatchObject({ status: "ready", data: "design" });
  });
});
