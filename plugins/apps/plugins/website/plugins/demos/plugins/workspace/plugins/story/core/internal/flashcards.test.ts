import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compileDeck,
  DeckDocumentSchema,
  type DeckDocumentSection,
  type DeckFields,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { GENERIC_FIELD_TYPES } from "@plugins/apps/plugins/flashcards/plugins/field-types/core";
import { QA_DECK } from "@plugins/apps/plugins/flashcards/plugins/qa/core";
import {
  CONTINENTS,
  PORTUGUESE_DECK,
  WORLD_FLAG_FILES,
  WORLD_FLAGS_DECK,
  worldFlagsDeck,
  type WorldFlagCard,
} from "./flashcards";

/** The demo's `data/flashcards/` folder, where World flags' flags are. */
const DATA = join(import.meta.dir, "../../../../data/flashcards");
const FLAGS = worldFlagsDeck((file) => readFileSync(join(DATA, file), "utf8"));

const DECKS: {
  name: string;
  fields: DeckFields;
  sections: readonly DeckDocumentSection[];
}[] = [
  {
    name: PORTUGUESE_DECK.name,
    fields: QA_DECK,
    sections: PORTUGUESE_DECK.document.sections,
  },
  {
    name: FLAGS.name,
    fields: WORLD_FLAGS_DECK,
    sections: FLAGS.document.sections,
  },
];

function cardsOf(sections: readonly DeckDocumentSection[]): unknown[] {
  return sections.flatMap((s) => [
    ...(s.cards ?? []),
    ...cardsOf(s.sections ?? []),
  ]);
}

for (const deck of DECKS) {
  const model = compileDeck(deck.fields, (id) =>
    GENERIC_FIELD_TYPES.find((t) => t.id === id),
  );

  test(`${deck.name}: the document and every card parse`, () => {
    expect(
      DeckDocumentSchema.safeParse({ sections: deck.sections }).success,
    ).toBe(true);
    const problems = cardsOf(deck.sections).flatMap((card) => {
      const checked = model.checkCard(card);
      return checked.ok
        ? []
        : [
            `${JSON.stringify(card).slice(0, 80)}: ${checked.problems.join("; ")}`,
          ];
    });
    expect(problems).toEqual([]);
  });

  test(`${deck.name}: no two cards share an identity`, () => {
    const ids = cardsOf(deck.sections).map((card) => {
      const checked = model.checkCard(card);
      if (!checked.ok) throw new Error(checked.problems.join("; "));
      return model.identity(checked.payload);
    });
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(dupes).toEqual([]);
  });
}

test("World flags: one section per continent, a real flag on every country (the image type's size cap is checked by the parse test above)", () => {
  expect(FLAGS.document.sections.map((s) => s.title)).toEqual([...CONTINENTS]);
  const cards = cardsOf(FLAGS.document.sections) as WorldFlagCard[];
  expect(cards.length).toBe(WORLD_FLAG_FILES.length);
  for (const card of cards) {
    expect(card.flag.svg.startsWith("<svg")).toBe(true);
  }
  const spain = cards.find((c) => c.country === "Spain");
  expect(spain?.flag.svg).toContain('id="flag-icons-es"');
});
