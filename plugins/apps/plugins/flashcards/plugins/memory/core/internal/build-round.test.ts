import { describe, expect, test } from "bun:test";
import {
  cardIdKind,
  nodeIdKind,
  type CardId,
  type NodeId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { buildRound, deckOrder, seededShuffle } from "./build-round";
import { roundIdKind } from "./id-kinds";
import { sectionProgress } from "./progress";
import type { Memory } from "./scheduler";

const card = (_n: string): CardId => cardIdKind.mint();
const node = (_n: string): NodeId => nodeIdKind.mint();
const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-11T10:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * DAY);
const last = roundIdKind.mint();
const older = roundIdKind.mint();

// words ─┬─ colours: red, blue
//        └─ animals: cat, red (red sits in both)
// lessons ── l1: s1, s2
const words = node("w");
const colours = node("co");
const animals = node("an");
const lessons = node("le");
const l1 = node("l1");
const nodes = [
  { id: words, parentId: null, rank: "a" },
  { id: lessons, parentId: null, rank: "b" },
  { id: animals, parentId: words, rank: "b" },
  { id: colours, parentId: words, rank: "a" },
  { id: l1, parentId: lessons, rank: "a" },
];
const red = card("red");
const blue = card("blue");
const cat = card("cat");
const s1 = card("s1");
const s2 = card("s2");
const placements = [
  { cardId: blue, nodeId: colours, rank: "b" },
  { cardId: red, nodeId: colours, rank: "a" },
  { cardId: cat, nodeId: animals, rank: "a" },
  { cardId: red, nodeId: animals, rank: "b" },
  { cardId: s1, nodeId: l1, rank: "a" },
  { cardId: s2, nodeId: l1, rank: "b" },
];

const resting = (overrides: Partial<Memory>): Memory => ({
  step: 1,
  restUntil: ago(-1),
  lastAnswer: "right",
  lastAnsweredAt: ago(0),
  lastMissedRoundId: null,
  ...overrides,
});

describe("deckOrder", () => {
  test("depth first by rank, picked sections and what is under them, each card once", () => {
    expect(deckOrder(nodes, placements, new Set([words, lessons]))).toEqual([
      red,
      blue,
      cat,
      s1,
      s2,
    ]);
    expect(deckOrder(nodes, placements, new Set([animals]))).toEqual([
      cat,
      red,
    ]);
    expect(deckOrder(nodes, placements, new Set([animals, l1]))).toEqual([
      cat,
      red,
      s1,
      s2,
    ]);
    expect(deckOrder(nodes, placements, new Set())).toEqual([]);
  });
});

describe("buildRound", () => {
  const cards = [red, blue, cat, s1, s2];
  const memory = new Map<CardId, Memory>([
    // Ready, 1 day late on a 1-day rest: ratio 1.
    [red, resting({ restUntil: ago(1), lastAnsweredAt: ago(2) })],
    // Ready, 3 days late on a 21-day rest: ratio 1/7.
    [blue, resting({ step: 4, restUntil: ago(3), lastAnsweredAt: ago(24) })],
    // Resting, missed in the last round.
    [cat, resting({ step: 0, lastMissedRoundId: last })],
    // Missed, never answered right since: most urgent.
    [s1, resting({ step: 0, restUntil: null, lastMissedRoundId: older })],
  ]);
  const base = { cards, memory, lastRoundId: last, now, size: 10, seed: 7 };

  test("New: the last round's misses, then never answered", () => {
    expect(buildRound({ ...base, mode: "new" })).toEqual([cat, s2]);
    expect(buildRound({ ...base, mode: "new", lastRoundId: null })).toEqual([
      s2,
    ]);
  });

  test("Rehearse: the last round's misses, then ready cards, most overdue for their rest first", () => {
    expect(buildRound({ ...base, mode: "rehearse" })).toEqual([
      cat,
      s1,
      red,
      blue,
    ]);
    expect(
      buildRound({ ...base, mode: "rehearse", lastRoundId: null }),
    ).toEqual([s1, red, blue]);
  });

  test("Mix: last round's misses, then ready, then new", () => {
    expect(buildRound({ ...base, mode: "mix" })).toEqual([
      cat,
      s1,
      red,
      blue,
      s2,
    ]);
    expect(buildRound({ ...base, mode: "mix", lastRoundId: null })).toEqual([
      s1,
      red,
      blue,
      s2,
    ]);
  });

  test("New draws its cards at random from every picked section, the same for the same seed", () => {
    const fresh = { ...base, mode: "new" as const, memory: new Map(), size: 3 };
    expect(buildRound(fresh)).toEqual(seededShuffle(cards, 7).slice(0, 3));
    expect(buildRound(fresh)).toEqual(buildRound(fresh));
    // Over many seeds, the first card drawn is not always the deck's first,
    // and every card is drawn first some time.
    const firsts = new Set(
      Array.from(
        { length: 200 },
        (_, seed) => buildRound({ ...fresh, seed })[0],
      ),
    );
    expect(firsts).toEqual(new Set(cards));
  });

  test("seededShuffle: a permutation, fixed by its seed", () => {
    const xs = Array.from({ length: 50 }, (_, i) => i);
    const a = seededShuffle(xs, 42);
    expect([...a].sort((p, q) => p - q)).toEqual(xs);
    expect(seededShuffle(xs, 42)).toEqual(a);
    expect(seededShuffle(xs, 43)).not.toEqual(a);
    expect(xs).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });

  test("the count bounds every mode; nothing to ask is empty", () => {
    expect(buildRound({ ...base, mode: "mix", size: 2 })).toEqual([cat, s1]);
    expect(
      buildRound({ ...base, mode: "new", memory: new Map(), size: 3 }),
    ).toHaveLength(3);
    expect(
      buildRound({ ...base, mode: "rehearse", memory: new Map() }),
    ).toEqual([]);
  });
});

describe("sectionProgress", () => {
  test("a section counts the distinct cards in and under it known (step ≥ 1)", () => {
    const { sections, deck } = sectionProgress(
      nodes,
      placements,
      new Set([red, s1]),
    );
    expect(sections.get(colours)).toEqual({ known: 1, total: 2 });
    expect(sections.get(animals)).toEqual({ known: 1, total: 2 });
    expect(sections.get(words)).toEqual({ known: 1, total: 3 });
    expect(sections.get(lessons)).toEqual({ known: 1, total: 2 });
    expect(deck).toEqual({ known: 2, total: 5 });
  });
});
