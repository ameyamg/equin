import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  compileDeck,
  defineFieldType,
  deckIdKind,
  type DeckDocument,
  type DeckFields,
} from "../../core";
import type { DeckState } from "./state";
import {
  flattenDocument,
  payloadsToDerive,
  syncToDocument,
  type FlatDocument,
} from "./sync";

const textType = defineFieldType<string>({
  id: "text",
  label: "Text",
  value: z.string(),
  help: "a string",
  text: (v) => v,
});
const FIELDS: DeckFields = {
  fields: [
    { id: "key", label: "Key", type: "text", role: "meta", required: true },
    { id: "front", label: "Front", type: "text", role: "face", required: true },
    { id: "back", label: "Back", type: "text", role: "face", required: true },
  ],
  identity: ["key"],
  summary: ["front"],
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

const card = (key: string, back = `${key} back`) => ({
  key,
  front: `${key}?`,
  back,
});

function flat(doc: DeckDocument): FlatDocument {
  const r = flattenDocument(doc, kind);
  if (!r.ok) throw new Error(r.problems.join("\n"));
  return r.doc;
}

function sync(before: DeckState, doc: DeckDocument, removeCards = 0) {
  const f = flat(doc);
  const derived = new Map(
    [...payloadsToDerive(before, f, kind).keys()].map(
      (k) => [k, null] as const,
    ),
  );
  const r = syncToDocument(before, f, kind, derived, { removeCards });
  if (!r.ok) throw new Error(r.problem);
  return r;
}

/** The refusal syncing `doc` into `before` answers with `removeCards`. */
function refusal(before: DeckState, doc: DeckDocument, removeCards: number) {
  const f = flat(doc);
  const derived = new Map(
    [...payloadsToDerive(before, f, kind).keys()].map(
      (k) => [k, null] as const,
    ),
  );
  const r = syncToDocument(before, f, kind, derived, { removeCards });
  if (r.ok) throw new Error("expected a refusal");
  return r.problem;
}

const doc1: DeckDocument = {
  sections: [
    {
      title: "Math",
      sections: [
        { title: "Linear algebra", cards: [card("svd"), card("rank")] },
        { title: "Calculus", cards: [card("chain"), card("svd")] },
      ],
    },
    { title: "Systems", cards: [card("cap")] },
  ],
};

describe("flattenDocument", () => {
  test("a card in two sections is one card, placed twice", () => {
    const f = flat(doc1);
    expect(f.sections.map((s) => s.title)).toEqual([
      "Math",
      "Linear algebra",
      "Calculus",
      "Systems",
    ]);
    expect([...f.cards.keys()]).toEqual(["svd", "rank", "chain", "cap"]);
    expect([...f.placements.values()].flat().length).toBe(5);
  });

  test("a title holding the old path separator names its own section", () => {
    const f = flat({
      sections: [
        { title: "a\u001fb", cards: [card("x")] },
        { title: "a", sections: [{ title: "b", cards: [card("y")] }] },
      ],
    });
    expect(f.sections).toHaveLength(3);
    expect(new Set(f.sections.map((s) => s.path)).size).toBe(3);
    expect([...f.placements.values()].flat().sort()).toEqual(["x", "y"]);
  });

  test("refuses twin siblings, a card with two payloads and a bad payload, naming each", () => {
    const r = flattenDocument(
      {
        sections: [
          { title: "A", cards: [card("x"), { key: "y" }] },
          { title: "A" },
          { title: "B", cards: [card("x", "other")] },
        ],
      },
      kind,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problems.some((p) => p.includes('two sections "A"'))).toBe(true);
      expect(r.problems.some((p) => p.startsWith("A, card 2"))).toBe(true);
      expect(r.problems.some((p) => p.includes('"x" is met again'))).toBe(true);
    }
  });
});

describe("syncToDocument", () => {
  test("a first import builds the tree, cards and placements in order", () => {
    const { state, kept } = sync(empty(), doc1);
    expect(kept).toBe(0);
    expect(state.nodes.size).toBe(4);
    expect(state.cards.size).toBe(4);
    expect(state.placements.size).toBe(5);
    const math = [...state.nodes.values()].find((n) => n.title === "Math")!;
    const kids = [...state.nodes.values()]
      .filter((n) => n.parentId === math.id)
      .sort((a, b) => (a.rank < b.rank ? -1 : 1))
      .map((n) => n.title);
    expect(kids).toEqual(["Linear algebra", "Calculus"]);
  });

  test("importing the same document again changes nothing", () => {
    const first = sync(empty(), doc1).state;
    const again = sync(first, doc1);
    expect(again.kept).toBe(4);
    expect(again.state).toEqual(first);
  });

  test("an updated document keeps ids of unchanged sections and cards, edits in place, removes the rest", () => {
    const first = sync(empty(), doc1).state;
    const idOf = (key: string) =>
      [...first.cards.values()].find((c) => c.payload["key"] === key)!.id;
    const { state, kept } = sync(
      first,
      {
        sections: [
        {
          title: "Math",
          sections: [
            {
              title: "Linear algebra",
              cards: [card("rank"), card("svd", "new back")],
            },
          ],
        },
          { title: "Systems", cards: [card("cap"), card("raft")] },
        ],
      },
      1,
    );
    expect(kept).toBe(3);
    expect(state.cards.has(idOf("svd"))).toBe(true);
    expect(state.cards.get(idOf("svd"))!.payload["back"]).toBe("new back");
    expect(state.cards.has(idOf("chain"))).toBe(false);
    expect(state.cards.has(idOf("rank"))).toBe(true);
    expect([...state.nodes.values()].some((n) => n.title === "Calculus")).toBe(
      false,
    );
    for (const n of state.nodes.values())
      if (first.nodes.has(n.id))
        expect(first.nodes.get(n.id)!.title).toBe(n.title);
    expect(state.cards.size).toBe(4);
  });

  test("a changed payload needs its derived data", () => {
    const first = sync(empty(), doc1).state;
    const f = flat({
      sections: [{ title: "Systems", cards: [card("cap", "edited")] }],
    });
    expect([...payloadsToDerive(first, f, kind).keys()]).toEqual(["cap"]);
    expect(
      syncToDocument(first, f, kind, new Map(), { removeCards: 3 }).ok,
    ).toBe(false);
  });

  test("a payload read back with its keys in another order (jsonb's) is unchanged", () => {
    const first = sync(empty(), doc1).state;
    const reordered: DeckState = {
      ...first,
      cards: new Map(
        [...first.cards].map(([id, c]) => [
          id,
          {
            ...c,
            payload: Object.fromEntries(Object.entries(c.payload).reverse()),
          },
        ]),
      ),
    };
    expect(payloadsToDerive(reordered, flat(doc1), kind).size).toBe(0);
  });
});

describe("removing cards is stated, never implied", () => {
  test("an empty document is refused on a deck with cards, naming the count", () => {
    const first = sync(empty(), doc1).state;
    const problem = refusal(first, { sections: [] }, 0);
    expect(problem).toContain("removes 4 of the deck's 4 cards");
    expect(problem).toContain("removeCards: 4");
    expect(problem).toContain("svd?");
  });

  test("a removal is refused unless removeCards is its exact count", () => {
    const first = sync(empty(), doc1).state;
    const smaller: DeckDocument = {
      sections: [{ title: "Systems", cards: [card("cap")] }],
    };
    expect(refusal(first, smaller, 2)).toContain("(`removeCards` said 2)");
    expect(sync(first, smaller, 3).state.cards.size).toBe(1);
    expect(refusal(first, doc1, 1)).toContain("removes no card");
  });

  test("an empty document empties the deck only when told the count", () => {
    const first = sync(empty(), doc1).state;
    expect(sync(first, { sections: [] }, 4).state.cards.size).toBe(0);
  });
});
