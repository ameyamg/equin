import { describe, expect, test } from "bun:test";
import { applySnapshotDelta, diffSnapshot, type KeyedMembers } from "./delta";

const keyed: KeyedMembers = {
  cards: ["id"],
  placements: ["cardId", "nodeId"],
};

const deck = (cards: { id: string; text: string }[], name = "Deck") => ({
  name,
  fields: { a: 1 },
  cards,
  placements: cards.map((c) => ({ cardId: c.id, nodeId: "n1", rank: "a" })),
});

const cards = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `c${String(i).padStart(4, "0")}`,
    text: `card ${i}`,
  }));

function roundTrip(prev: unknown, next: unknown) {
  const delta = diffSnapshot(prev, next, keyed);
  if (delta === null) throw new Error("no delta");
  expect(applySnapshotDelta(prev, delta)).toEqual(
    next as Record<string, unknown>,
  );
  return delta;
}

describe("diffSnapshot / applySnapshotDelta", () => {
  test("a changed record is stored alone, whole", () => {
    const prev = deck(cards(1000));
    const next = deck(
      prev.cards.map((c, i) => (i === 500 ? { ...c, text: "edited" } : c)),
    );
    const delta = roundTrip(prev, next);
    expect(delta).toEqual({
      rows: {
        cards: { key: ["id"], upsert: [{ id: "c0500", text: "edited" }] },
      },
    });
    expect(JSON.stringify(delta).length).toBeLessThan(100);
  });

  test("added, removed and reordered records, and replaced members", () => {
    const prev = deck(cards(5));
    const next = {
      ...deck([...cards(5).slice(1), { id: "new", text: "n" }], "Renamed"),
    };
    roundTrip(prev, next);
    const reordered = deck([...cards(5)].reverse());
    const delta = roundTrip(prev, reordered);
    expect(delta.rows?.cards?.order).toHaveLength(5);
  });

  test("nothing changed is an empty delta", () => {
    expect(diffSnapshot(deck(cards(3)), deck(cards(3)), keyed)).toEqual({});
  });

  test("a member removed or added", () => {
    const prev = { a: 1, b: [1, 2] };
    roundTrip(prev, { a: 1 });
    roundTrip(prev, { a: 1, b: [1, 2], c: "x" });
  });

  test("a keyed member that is not a list on one side is set whole", () => {
    const delta = roundTrip({ cards: null }, { cards: [{ id: "a" }] });
    expect(delta.set).toEqual({ cards: [{ id: "a" }] });
  });

  test("a non-object snapshot has no delta", () => {
    expect(diffSnapshot([1], [2], keyed)).toBeNull();
  });

  test("duplicate keys throw", () => {
    expect(() =>
      diffSnapshot({ cards: [] }, { cards: [{ id: "a" }, { id: "a" }] }, keyed),
    ).toThrow(/two records keyed a/);
  });

  test("a delta applied to the wrong base throws", () => {
    const delta = diffSnapshot(deck(cards(3)), deck(cards(2)), keyed);
    if (delta === null) throw new Error("no delta");
    expect(() => applySnapshotDelta(deck([]), delta)).toThrow(/removes record/);
  });

  test("a chain of deltas rebuilds every version", () => {
    let prev: unknown = deck(cards(50));
    let state = prev;
    for (let step = 0; step < 20; step++) {
      const base = state as ReturnType<typeof deck>;
      const next = deck(
        base.cards
          .filter((_, i) => i !== step)
          .map((c, i) =>
            i % 7 === step % 7 ? { ...c, text: `${c.text}!` } : c,
          )
          .concat([{ id: `s${step}`, text: "added" }]),
      );
      const delta = diffSnapshot(prev, next, keyed);
      if (delta === null) throw new Error("no delta");
      state = applySnapshotDelta(state, delta);
      expect(state).toEqual(next);
      prev = next;
    }
  });
});
