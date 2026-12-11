import { describe, expect, test } from "bun:test";
import { mailInboxFoldOf } from "./fold";

const row = (over: Partial<Parameters<typeof mailInboxFoldOf>[0]> = {}) => ({
  bundle: "going-out",
  needsYou: false,
  sortState: "sorted" as const,
  pinned: null,
  parcel: null,
  trip: null,
  ...over,
});

describe("mailInboxFoldOf", () => {
  test("a sorted thread folds under its bundle, a bundled label too", () => {
    expect(mailInboxFoldOf(row())).toBe("going-out");
    expect(mailInboxFoldOf(row({ bundle: "l:Label_1" }))).toBe("l:Label_1");
  });

  test("needs you, pinned and unsorted mail keep their own row", () => {
    expect(mailInboxFoldOf(row({ needsYou: true }))).toBeNull();
    expect(mailInboxFoldOf(row({ pinned: true }))).toBeNull();
    expect(mailInboxFoldOf(row({ sortState: "sorting" }))).toBeNull();
    expect(mailInboxFoldOf(row({ sortState: "failed" }))).toBeNull();
  });

  test("a locked thread stays in its bundle: only Pin takes it out", () => {
    // The rule is handed the whole derived row: a lock on it changes nothing.
    const locked = { ...row(), locked: true };
    expect(mailInboxFoldOf(locked)).toBe("going-out");
  });

  test("Direct does not fold; no bundle (sorting off) neither", () => {
    expect(mailInboxFoldOf(row({ bundle: "direct" }))).toBeNull();
    expect(mailInboxFoldOf(row({ bundle: null }))).toBeNull();
  });

  test("a parcel's mail folds under the parcel, not its bundle", () => {
    const parcel = { bundle: "purchases", parcel: "p:m1" };
    expect(mailInboxFoldOf(row(parcel))).toBe("p:m1");
    // Even mail sorted Direct: the parcel is its bundle.
    expect(mailInboxFoldOf(row({ ...parcel, bundle: "direct" }))).toBe("p:m1");
    // Needs you (a pickup) and pinned still keep their own row.
    expect(mailInboxFoldOf(row({ ...parcel, needsYou: true }))).toBeNull();
    expect(mailInboxFoldOf(row({ ...parcel, pinned: true }))).toBeNull();
    // A bundled label is the user's own filing: it wins.
    expect(mailInboxFoldOf(row({ ...parcel, bundle: "l:Label_1" }))).toBe(
      "l:Label_1",
    );
  });

  test("a trip's mail folds under the trip, before a parcel", () => {
    const trip = { bundle: "updates", trip: "t:m1" };
    expect(mailInboxFoldOf(row(trip))).toBe("t:m1");
    expect(mailInboxFoldOf(row({ ...trip, parcel: "p:m2" }))).toBe("t:m1");
    // A person's own mail keeps its own row: it shows inside the trip only.
    expect(mailInboxFoldOf(row({ ...trip, bundle: "direct" }))).toBeNull();
    // Needs you, pinned and unsorted mail keep their own row.
    expect(mailInboxFoldOf(row({ ...trip, needsYou: true }))).toBeNull();
    expect(mailInboxFoldOf(row({ ...trip, pinned: true }))).toBeNull();
    expect(mailInboxFoldOf(row({ ...trip, sortState: "sorting" }))).toBeNull();
    // A bundled label is the user's own filing: it wins.
    expect(mailInboxFoldOf(row({ ...trip, bundle: "l:Label_1" }))).toBe(
      "l:Label_1",
    );
  });
});
