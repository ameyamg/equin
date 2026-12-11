import { expect, test } from "bun:test";
import type { DeckDocumentSection } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { DeckDocumentSchema } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  figureProblem,
  QaPayloadSchema,
} from "@plugins/apps/plugins/flashcards/plugins/qa/core";
import { CAPITALS_DECK, PORTUGUESE_DECK } from "./flashcards";

const DECKS = [PORTUGUESE_DECK, CAPITALS_DECK];

function cardsOf(sections: readonly DeckDocumentSection[]): unknown[] {
  return sections.flatMap((s) => [
    ...(s.cards ?? []),
    ...cardsOf(s.sections ?? []),
  ]);
}

for (const deck of DECKS) {
  test(`${deck.name}: the document and every card parse`, () => {
    expect(DeckDocumentSchema.safeParse(deck.document).success).toBe(true);
    const problems = cardsOf(deck.document.sections).flatMap((card) => {
      const parsed = QaPayloadSchema.safeParse(card);
      return parsed.success
        ? []
        : [
            `${JSON.stringify((card as { question: string }).question)}: ${parsed.error.message}`,
          ];
    });
    expect(problems).toEqual([]);
  });

  test(`${deck.name}: no two cards share an identity`, () => {
    const ids = cardsOf(deck.document.sections).map((card) => {
      const p = QaPayloadSchema.parse(card);
      return p.key ?? p.question;
    });
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(dupes).toEqual([]);
  });

  test(`${deck.name}: every figure is an allowed, small figure`, () => {
    for (const card of cardsOf(deck.document.sections)) {
      const figure = QaPayloadSchema.parse(card).figure;
      if (figure === undefined) continue;
      expect({ alt: figure.alt, problem: figureProblem(figure.svg) }).toEqual({
        alt: figure.alt,
        problem: null,
      });
      expect(figure.svg.length).toBeLessThan(20_000);
    }
  });
}

test("every flag question draws its flag above the question", () => {
  const flags = cardsOf(CAPITALS_DECK.document.sections)
    .map((c) => QaPayloadSchema.parse(c))
    .filter((c) => c.key?.startsWith("flag:"));
  expect(flags.length).toBeGreaterThan(30);
  for (const card of flags) expect(card.figure?.side).toBe("question");
});
