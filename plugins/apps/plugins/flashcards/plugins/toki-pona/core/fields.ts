import { z } from "zod";
import {
  defineFieldType,
  type DeckFields,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { PROPER_NAME_RE, sitelenPonaText } from "./sitelen-pona";
import { isWordCard } from "./vocabulary";

/**
 * Toki Pona text: words of latin letters separated by single spaces — one
 * word, a phrase or a sentence. A capitalised word is a proper name (drawn in
 * a cartouche; its letters are Toki Pona's fourteen). Commas and a closing `.`, `!`, `?` or `:` are kept.
 */
const TOKI_RE = /^[A-Za-z]+(,? [A-Za-z]+)*[.!?:]?$/;

const normalize = (s: string) => s.trim().replace(/\s+/g, " ");

export const TokiTextSchema = z
  .string()
  .transform(normalize)
  .pipe(
    z
      .string()
      .min(1)
      .max(300)
      .regex(
        TOKI_RE,
        "toki pona text: latin words separated by spaces (a sentence may end with . ! ? :)",
      )
      .refine(
        (t) =>
          t
            .split(" ")
            .every(
              (w) =>
                w === w.toLowerCase() ||
                PROPER_NAME_RE.test(w.replace(/[.!?:]$/, "").replace(/,$/, "")),
            ),
        "lowercase words; only a proper name starts with a capital, and holds only Toki Pona's letters (a e i o u j k l m n p s t w)",
      ),
  );

/** What a word card's thread suggests asking. */
const WORD_SUGGESTIONS = [
  "Use it in a sentence",
  "Other meanings?",
  "How is the glyph drawn?",
  "Easy to confuse with?",
];

/** What a phrase or sentence card's thread suggests asking. */
const SENTENCE_SUGGESTIONS = [
  "Break it down",
  "Why this word order?",
  "Say it another way",
  "Make it a question",
];

/** Toki Pona text in latin letters: a word, a phrase or a sentence. */
export const tokiPonaTextType = defineFieldType<string>({
  id: "toki-pona-text",
  label: "Toki Pona text",
  value: TokiTextSchema,
  help: "a word, phrase or sentence in latin letters (lowercase; a capitalised word is a proper name, of Toki Pona letters only; a sentence may end with . ! ? :), e.g. `wile`, `loje laso`, `mi moku e kili.`",
  text: (v) => v,
  // One card per text in a deck (its closing mark and commas aside; a proper
  // name's capital counts).
  identityText: (v) => v.replace(/[.!?:]$/, "").replace(/,/g, ""),
  askSuggestions: (v) =>
    isWordCard(v) ? WORD_SUGGESTIONS : SENTENCE_SUGGESTIONS,
});

/** sitelen pona: the source text in glyphs, drawn by the font when the card is drawn. */
export const sitelenPonaType = defineFieldType<string>({
  id: "sitelen-pona",
  label: "sitelen pona",
  value: TokiTextSchema,
  help: "drawn from its source (Toki Pona text) in sitelen pona glyphs.",
  text: (v) => sitelenPonaText(v),
  computed: { when: "render" },
});

/** sitelen sitelen: the picture the renderer makes from the source text when the card is written. */
export const sitelenSitelenType = defineFieldType<string>({
  id: "sitelen-sitelen",
  label: "sitelen sitelen",
  value: z.string().min(1),
  help: "rendered from its source (Toki Pona text) as a sitelen sitelen picture when the card is written; a word the renderer does not know refuses the card.",
  text: () => "(a sitelen sitelen picture)",
  computed: { when: "write" },
});

/** The Toki Pona deck's field ids — its faces' ids, kept from the card kind it was. */
export const TOKI_FIELDS = {
  english: "english",
  sitelenPona: "sitelen-pona",
  sitelenSitelen: "sitelen-sitelen",
  word: "word",
} as const;

/** The id of the "10 more" sentences generator (machine/). */
export const TOKI_PONA_SENTENCES = "toki-pona-sentences";

/** A Toki Pona deck: a word, phrase or sentence, its English, and both ways of writing it. */
export const TOKI_PONA_DECK: DeckFields = {
  fields: [
    {
      id: TOKI_FIELDS.english,
      label: "English",
      type: "text-list",
      role: "face",
      required: true,
    },
    {
      id: TOKI_FIELDS.sitelenPona,
      label: "sitelen pona",
      type: sitelenPonaType.id,
      role: "face",
      source: TOKI_FIELDS.word,
    },
    {
      id: TOKI_FIELDS.sitelenSitelen,
      label: "sitelen sitelen",
      type: sitelenSitelenType.id,
      role: "face",
      source: TOKI_FIELDS.word,
    },
    {
      id: TOKI_FIELDS.word,
      label: "word",
      type: tokiPonaTextType.id,
      role: "face",
      required: true,
    },
  ],
  identity: [TOKI_FIELDS.word],
  summary: [TOKI_FIELDS.word, TOKI_FIELDS.english],
  chip: [TOKI_FIELDS.sitelenPona, TOKI_FIELDS.word],
  defaultDirection: {
    show: [TOKI_FIELDS.sitelenPona, TOKI_FIELDS.word],
    recall: [TOKI_FIELDS.english],
  },
  ask: {
    name: TOKI_FIELDS.word,
    line: TOKI_FIELDS.english,
    glyph: TOKI_FIELDS.sitelenPona,
    suggestions: TOKI_FIELDS.word,
    lines: {
      what: "a Toki Pona word, phrase or sentence (`text`, latin letters, lowercase but proper names) and its English (`gloss`)",
      type: tokiPonaTextType.id,
    },
    guidance:
      "The user is learning Toki Pona. Show Toki Pona as lines (never inside a paragraph, except a single word in *italics*), each with its English. Keep to the official ~120 words, and prefer simple words a learner meets first.",
  },
  generate: { by: TOKI_PONA_SENTENCES, what: "sentences" },
  example: TOKI_FIELDS.sitelenPona,
};

/** A Toki Pona card as its generator reads and writes it. */
export const TokiCardSchema = z.object({
  word: TokiTextSchema,
  english: z.array(z.string()),
});
export type TokiCard = z.infer<typeof TokiCardSchema>;
