import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  compileDeck,
  defineFieldType,
  deckIdKind,
  type CardJson,
  type DeckFields,
} from "../../core";
import { applyOps, type DeckOp } from "./ops";
import { pickAfterWrite, type DeckState } from "./state";

const textType = defineFieldType<string>({
  id: "text",
  label: "Text",
  value: z.string(),
  help: "a string",
  text: (v) => v,
});
const FIELDS: DeckFields = {
  fields: [
    { id: "front", label: "Front", type: "text", role: "face", required: true },
    { id: "back", label: "Back", type: "text", role: "face", required: true },
  ],
  identity: ["front"],
  summary: ["front", "back"],
  chip: ["front"],
  defaultDirection: { show: ["front"], recall: ["back"] },
};
const kind = compileDeck(FIELDS, (id) =>
  id === "text" ? textType : undefined,
);

const empty = (): DeckState => ({
  id: deckIdKind.mint(),
  name: "Deck",
  fields: FIELDS,
  nodes: new Map(),
  cards: new Map(),
  placements: new Map(),
});

/** Apply with every add/edit payload checked and derived as the tool does. */
function run(state: DeckState, ops: DeckOp[]) {
  const payloads = new Map<number, CardJson>();
  const derived = new Map<number, CardJson | null>();
  ops.forEach((op, i) => {
    if (op.op !== "add_card" && op.op !== "edit_card") return;
    const c = kind.checkCard(op.payload);
    if (!c.ok) throw new Error(c.problems.join());
    payloads.set(i, c.payload);
    derived.set(i, null);
  });
  return applyOps(state, kind, ops, payloads, derived);
}

function ok(r: ReturnType<typeof run>) {
  if (!r.ok) throw new Error(r.problem);
  return r;
}

const cardsOf = (s: DeckState, nodeId: string) =>
  [...s.placements.values()]
    .filter((p) => p.nodeId === nodeId)
    .sort((a, b) => (a.rank < b.rank ? -1 : 1))
    .map((p) => s.cards.get(p.cardId)!.payload.front);

describe("applyOps", () => {
  test("one card in two sections is one card, placed in both", () => {
    const r = ok(
      run(empty(), [
        { op: "add_node", ref: "$common", title: "The 40 most common" },
        { op: "add_node", ref: "$colors", title: "Colors" },
        {
          op: "add_card",
          ref: "$loje",
          payload: { front: "loje", back: "red" },
          nodes: ["$common", "$colors"],
        },
      ]),
    );
    expect(r.state.cards.size).toBe(1);
    expect(r.state.placements.size).toBe(2);
    expect(Object.keys(r.refs).sort()).toEqual(["$colors", "$common", "$loje"]);
  });

  test("adding a card the deck holds is refused; placing it is how", () => {
    const first = ok(
      run(empty(), [
        { op: "add_node", title: "Words" },
        { op: "add_node", title: "Colors" },
        {
          op: "add_card",
          payload: { front: "loje", back: "red" },
          nodes: ["Words"],
        },
      ]),
    ).state;
    const dup = run(first, [
      {
        op: "add_card",
        payload: { front: "loje", back: "red" },
        nodes: ["Colors"],
      },
    ]);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.problem).toContain("place_card");
    const placed = ok(
      run(first, [{ op: "place_card", card: "loje", node: "Colors" }]),
    ).state;
    expect(placed.cards.size).toBe(1);
    const colors = [...placed.nodes.values()].find(
      (n) => n.title === "Colors",
    )!;
    expect(cardsOf(placed, colors.id)).toEqual(["loje"]);
  });

  test("order: appended, after, before; move within a section", () => {
    const s = ok(
      run(empty(), [
        { op: "add_node", ref: "$n", title: "N" },
        { op: "add_card", payload: { front: "a", back: "" }, nodes: ["$n"] },
        { op: "add_card", payload: { front: "c", back: "" }, nodes: ["$n"] },
        {
          op: "add_card",
          ref: "$b",
          payload: { front: "b", back: "" },
          nodes: ["$n"],
        },
        { op: "place_card", card: "$b", node: "$n", after: "a" },
        { op: "add_node", title: "Second", before: "$n" },
      ]),
    ).state;
    const n = [...s.nodes.values()].find((x) => x.title === "N")!;
    expect(cardsOf(s, n.id)).toEqual(["a", "b", "c"]);
    const roots = [...s.nodes.values()]
      .sort((a, b) => (a.rank < b.rank ? -1 : 1))
      .map((x) => x.title);
    expect(roots).toEqual(["Second", "N"]);
  });

  test("an edit keeps the card's id; unplacing its last section is refused", () => {
    const s = ok(
      run(empty(), [
        { op: "add_node", title: "N" },
        { op: "add_card", payload: { front: "a", back: "x" }, nodes: ["N"] },
      ]),
    ).state;
    const [id] = [...s.cards.keys()];
    const edited = ok(
      run(s, [
        { op: "edit_card", card: "a", payload: { front: "a2", back: "y" } },
      ]),
    ).state;
    expect(edited.cards.get(id!)?.payload).toEqual({ front: "a2", back: "y" });
    const r = run(s, [{ op: "unplace_card", card: "a", node: "N" }]);
    expect(r.ok).toBe(false);
  });

  test("deleting a section: refused with sub-sections, or orphans unless asked", () => {
    const s = ok(
      run(empty(), [
        { op: "add_node", ref: "$p", title: "P" },
        { op: "add_node", ref: "$c", title: "C", parent: "$p" },
        { op: "add_card", payload: { front: "a", back: "" }, nodes: ["$c"] },
      ]),
    ).state;
    expect(run(s, [{ op: "delete_node", node: "P" }]).ok).toBe(false);
    expect(run(s, [{ op: "delete_node", node: "C" }]).ok).toBe(false);
    const gone = ok(
      run(s, [{ op: "delete_node", node: "C", delete_orphan_cards: true }]),
    ).state;
    expect(gone.cards.size).toBe(0);
    expect(gone.nodes.size).toBe(1);
  });

  test("a section cannot move under itself; a failed op leaves the input untouched", () => {
    const s = ok(
      run(empty(), [
        { op: "add_node", ref: "$p", title: "P" },
        { op: "add_node", title: "C", parent: "$p" },
      ]),
    ).state;
    const r = run(s, [
      { op: "add_node", title: "D" },
      { op: "move_node", node: "P", parent: "C" },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toStartWith("op 1 (move_node)");
    expect(s.nodes.size).toBe(2);
  });
});

describe("pickAfterWrite", () => {
  const deck = () =>
    ok(
      run(empty(), [
        { op: "add_node", ref: "$words", title: "Words" },
        { op: "add_node", ref: "$empty", title: "Empty", parent: "$words" },
        { op: "add_node", ref: "$w1", title: "Words 1", parent: "$words" },
        { op: "add_node", ref: "$lessons", title: "Lessons" },
        {
          op: "add_card",
          payload: { front: "loje", back: "red" },
          nodes: ["$w1"],
        },
      ]),
    );

  test("a deck with nothing picked gets its first section holding cards", () => {
    const r = deck();
    expect(pickAfterWrite([], r.state)).toEqual([r.refs.$w1 as never]);
  });

  test("a deleted pick falls back the same way; a live one is kept", () => {
    const r = deck();
    const lessons = r.refs.$lessons as never;
    expect(pickAfterWrite([lessons], r.state)).toEqual([lessons]);
    const gone = "fcnode-1-gone" as never;
    expect(pickAfterWrite([gone, lessons], r.state)).toEqual([lessons]);
    expect(pickAfterWrite([gone], r.state)).toEqual([r.refs.$w1 as never]);
  });

  test("a deck with no section picks nothing", () => {
    expect(pickAfterWrite([], empty())).toEqual([]);
  });
});
