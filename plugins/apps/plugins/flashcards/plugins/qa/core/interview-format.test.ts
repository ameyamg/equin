import { describe, expect, test } from "bun:test";
import { INTERVIEW_FORMAT_ID, interviewToDocument } from "./interview-format";
import { compileDeck } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { GENERIC_FIELD_TYPES } from "@plugins/apps/plugins/flashcards/plugins/field-types/core";
import { QA_DECK } from "./deck";

const qaDeck = compileDeck(QA_DECK, (id) =>
  GENERIC_FIELD_TYPES.find((t) => t.id === id),
);

// A made-up file in the interview-flashcards/v2 shape: two domains, a node
// holding cards of its own and a child, one card with a figure.
const card = (
  id: string,
  domain: string,
  path: string[],
  extra: Record<string, unknown> = {},
) => ({
  id,
  domain,
  path,
  term: id,
  kind: "concept",
  difficulty: 2,
  front: `What is ${id}?`,
  answer: `<b>${id}</b> is a thing`,
  explanation: `Plain words on ${id}.`,
  details: "",
  related: [],
  tags: ["t"],
  ...extra,
});

function file() {
  return {
    format: INTERVIEW_FORMAT_ID,
    generated: "2026-01-01",
    description: "made up",
    domains: [
      {
        id: "math",
        title: "Math",
        cardCount: 3,
        children: [
          {
            title: "Algebra",
            cardCount: 3,
            cardIds: ["math/a"],
            children: [
              {
                title: "Matrices",
                cardCount: 2,
                cardIds: ["math/b", "math/c"],
              },
            ],
          },
        ],
      },
      {
        id: "sys",
        title: "Systems",
        cardCount: 1,
        children: [{ title: "Storage", cardCount: 1, cardIds: ["sys/d"] }],
      },
    ],
    cards: [
      card("sys/d", "sys", ["Storage"], {
        figure: { svg: `<svg><circle r="2"/></svg>`, alt: "a dot" },
      }),
      card("math/a", "math", ["Algebra"]),
      card("math/b", "math", ["Algebra", "Matrices"], {
        answer: ["first", "second"],
      }),
      card("math/c", "math", ["Algebra", "Matrices"]),
    ],
  };
}

describe("interviewToDocument", () => {
  test("the tree, in its order, each node holding the cards it lists", () => {
    const r = interviewToDocument(file());
    if (!r.ok) throw new Error(r.problems.join("\n"));
    const [math, sys] = r.document.sections;
    expect(r.document.sections.map((s) => s.title)).toEqual([
      "Math",
      "Systems",
    ]);
    const algebra = math!.sections![0]!;
    expect(algebra.title).toBe("Algebra");
    expect(algebra.cards).toHaveLength(1);
    expect(
      algebra.sections![0]!.cards!.map((c) => (c as { key: string }).key),
    ).toEqual(["math/b", "math/c"]);
    expect(sys!.sections![0]!.cards).toEqual([
      {
        key: "sys/d",
        question: "What is sys/d?",
        answer: "<b>sys/d</b> is a thing",
        figure: { svg: `<svg><circle r="2"/></svg>`, alt: "a dot" },
        explanation: "Plain words on sys/d.",
        term: "sys/d",
        difficulty: 2,
        tags: ["t"],
      },
    ]);
  });

  test("every card it makes passes the question & answer kind's check", () => {
    const r = interviewToDocument(file());
    if (!r.ok) throw new Error(r.problems.join("\n"));
    const all: unknown[] = [];
    const walk = (s: { cards?: unknown[]; sections?: unknown[] }) => {
      all.push(...(s.cards ?? []));
      for (const c of s.sections ?? []) walk(c as typeof s);
    };
    for (const s of r.document.sections) walk(s);
    expect(all).toHaveLength(4);
    for (const p of all) expect(qaDeck.checkCard(p).ok).toBe(true);
  });

  test("a file cut short is refused, never a smaller deck", () => {
    const f = file();
    f.cards = f.cards.slice(0, 2);
    const r = interviewToDocument(f);
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(
        r.problems.some((p) => p.includes('"math/b", which `cards` lacks')),
      ).toBe(true);
  });

  test("a card left out of the tree, listed twice or at the wrong place is named", () => {
    const f = file();
    f.domains[1]!.children![0]!.cardIds = ["sys/d", "math/a"];
    f.domains[1]!.children![0]!.cardCount = 2;
    f.domains[1]!.cardCount = 2;
    f.cards.push(card("lost", "sys", ["Storage"]));
    const r = interviewToDocument(f);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problems).toContain('card "math/a" is listed twice');
      expect(
        r.problems.some((p) => p.startsWith('card "math/a" says it is in')),
      ).toBe(true);
      expect(r.problems).toContain('card "lost" is in no node of the tree');
    }
  });

  test("a wrong cardCount and another format are refused", () => {
    const f = file();
    f.domains[0]!.cardCount = 30;
    const r = interviewToDocument(f);
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.problems).toContain(
        "math says it holds 30 cards; 3 are listed under it",
      );
    expect(interviewToDocument({ ...file(), format: "other/v1" }).ok).toBe(
      false,
    );
  });
});
